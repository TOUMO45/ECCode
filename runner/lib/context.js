'use strict';
// Context clearing. Every turn sends the whole conversation again, so an old
// tool result (a file read ten steps ago, a test run's output) is paid for at
// every later turn. Measured on a pipeline run (PROTOCOL A28): a slice's
// conversation grew from 8K to 24-53K tokens, and three quarters of what piled
// up was old tool results.
//
// compact() keeps the conversation's history under a budget: when the messages
// after the task grow past `budgetChars`, first the model's old reasoning is
// dropped (a provider that takes reasoning back is sent all of it again at
// every turn: 54K-63K characters a slice in the first lean run, more than
// everything else in its history), then the oldest tool results are cut to
// their first lines and a note, oldest first, until the history is back under
// `targetChars`. The task (the first message), the model's own words and calls,
// and the most recent `keepRecent` messages (with their reasoning) are never
// touched. What is cleared stays cleared, so the prefix of the conversation is
// stable between clearings (a provider's prompt cache keeps working).
//
// Only results are cleared, never the model's own calls: a weak model imitates
// what it sees itself having written, and a call with "[cleared]" in a file's
// text would teach it to write that into files.

const KEEP_HEAD = 300;
const MIN_CLEARABLE = 800;

// Results already cut (kept apart from the blocks themselves, which go to the provider as they are).
const done = new WeakSet();

const note = (n, why) => (why === 'again'
  ? `\n[... ${n} more characters cleared: you read this again later, and that newer copy is below ...]`
  : `\n[... ${n} more characters of this old result were cleared to save context. The files are on disk: read the part you need again (sed -n 'A,Bp' <file>, grep -n) or run the command again ...]`);

function blockChars(b) {
  if (!b || typeof b !== 'object') return 0;
  if (b.type === 'text' || b.type === 'reasoning') return String(b.text || '').length;
  if (b.type === 'tool_use') return JSON.stringify(b.input || {}).length + String(b.name || '').length;
  if (b.type === 'tool_result') return typeof b.content === 'string' ? b.content.length : JSON.stringify(b.content || '').length;
  return 0;
}

function messageChars(m) {
  if (typeof m.content === 'string') return m.content.length;
  return Array.isArray(m.content) ? m.content.reduce((n, b) => n + blockChars(b), 0) : 0;
}

/** Characters of the conversation after its first message (the task). */
function historyChars(messages) {
  let n = 0;
  for (let i = 1; i < messages.length; i++) n += messageChars(messages[i]);
  return n;
}

/**
 * What a tool call read, when it is a plain read of files: the paths, else null.
 * (cat, head, tail, sed -n, the editor's view.) Used to tell a file's content, which the
 * model works from, from a command's output, which it rarely needs again.
 */
function readsOf(call) {
  if (!call) return null;
  const input = call.input || {};
  if (call.name !== 'bash') return input.command === 'view' && typeof input.path === 'string' ? [input.path] : null;
  const cmd = String(input.command || '');
  if (/\b(curl|node|npm|npx|python3?|pytest|git (commit|merge|add)|rm|mv|cp|mkdir|sqlite3)\b/.test(cmd) || />\s*[\w./-]/.test(cmd.replace(/2>&1|2>\/dev\/null|>\/dev\/null/g, ''))) return null;
  const files = [...cmd.matchAll(/(?:^|[\s;&|(])(?:cat|head(?: -n? ?\d+)?|tail(?: -n? ?\d+)?|sed -n \S+)\s+((?:[\w./-]+\s*)+)/g)]
    .flatMap((m) => m[1].trim().split(/\s+/)).filter((f) => /\.\w+$/.test(f));
  return files.length ? [...new Set(files.map((f) => f.replace(/^\.\//, '')))] : null;
}

/**
 * Clears, in place, when the history is over budget, in the order of what costs least to lose:
 *   1. old reasoning;
 *   2. an old read of files that have all been read again since (the newer copy is there);
 *   3. old outputs of commands (a test run, a request, a listing), oldest first;
 *   4. old reads of files, oldest first, only while the history is still over the budget itself.
 * A file the model is working on is the last thing to go: in a run that cut results oldest first
 * whatever they were, 60% of a slice's reads were of files it had read already (one file 18
 * times), each a whole turn (PROTOCOL A35).
 * Returns {cleared, reasoning, before, after} (characters of history; cleared = results cut,
 * reasoning = reasoning blocks dropped).
 */
function compact(messages, { budgetChars = 0, targetChars = null, keepRecent = 6 } = {}) {
  const before = historyChars(messages);
  if (!(budgetChars > 0) || before <= budgetChars) return { cleared: 0, reasoning: 0, before, after: before };
  const target = targetChars === null ? Math.floor(budgetChars * 0.6) : targetChars;
  let size = before;
  let cleared = 0;
  let reasoning = 0;
  const end = messages.length - keepRecent;
  // 1. Old reasoning: the cheapest thing to lose (the calls it led to are still there).
  for (let i = 1; i < end; i++) {
    const m = messages[i];
    if (m.role !== 'assistant' || !Array.isArray(m.content)) continue;
    const kept = m.content.filter((b) => b.type !== 'reasoning');
    if (kept.length === m.content.length || !kept.length) continue;
    for (const b of m.content) if (b.type === 'reasoning') { size -= blockChars(b); reasoning += 1; }
    m.content = kept;
  }
  // Every tool result with the call it answers, in order.
  const calls = new Map();
  for (const m of messages) if (m.role === 'assistant' && Array.isArray(m.content)) for (const b of m.content) if (b.type === 'tool_use') calls.set(b.id, b);
  const results = [];
  messages.forEach((m, i) => {
    if (m.role !== 'user' || !Array.isArray(m.content)) return;
    for (const b of m.content) if (b.type === 'tool_result') results.push({ b, i, files: readsOf(calls.get(b.tool_use_id)) });
  });
  const cut = (r, why) => {
    const { b } = r;
    if (r.i >= end || typeof b.content !== 'string' || done.has(b) || b.content.length < MIN_CLEARABLE) return;
    const full = b.content.length;
    b.content = b.content.slice(0, KEEP_HEAD) + note(full - KEEP_HEAD, why);
    done.add(b);
    size -= full - b.content.length;
    cleared += 1;
  };
  // 2. Reads made again since: for each file, the position of its latest read.
  const latest = new Map();
  results.forEach((r, k) => { for (const f of r.files || []) latest.set(f, k); });
  results.forEach((r, k) => { if (size > target && r.files && r.files.every((f) => latest.get(f) > k)) cut(r, 'again'); });
  // 3. Command outputs, oldest first.
  for (const r of results) if (size > target && !r.files) cut(r);
  // 4. The only copy of a file's content, oldest first, and only while the history is still over
  // the budget itself (not down to the target): a file cut here is read again, a whole turn each
  // time. In run c1 a third of all the builders' tool calls were reads of a file already read in
  // the same step (186 of 561, PROTOCOL A39).
  for (const r of results) if (size > budgetChars && r.files) cut(r);
  return { cleared, reasoning, before, after: size };
}

// The fixed window (PROTOCOL A48). With --context-window n, every turn keeps only the last n tool
// results whole and, in all but the last n replies of the model, the text of its file writes: older
// results are cut to their first lines, an old write's text is replaced by a note, whatever the size
// of the history. On run g1's conversations, with its actions held fixed, n = 3 sends 46% fewer input
// tokens than the budget alone; old writes were a third of every prompt and old results 42%
// (the endpoint does not bill reasoning sent back). The cost of a file read again is not in that
// figure: a live run decides. A write of the note itself is refused by the editor (lib/tools.js).
const WRITTEN_MARK = '[eccode: earlier write';
const maskedBlocks = new WeakSet();
function mask(messages, { window = 3 } = {}) {
  let results = 0;
  let writes = 0;
  const all = [];
  for (const m of messages) if (m.role === 'user' && Array.isArray(m.content)) for (const b of m.content) if (b.type === 'tool_result') all.push(b);
  for (const b of all.slice(0, Math.max(0, all.length - window))) {
    if (maskedBlocks.has(b) || done.has(b) || typeof b.content !== 'string' || b.content.length < MIN_CLEARABLE) continue;
    b.content = b.content.slice(0, KEEP_HEAD) + note(b.content.length - KEEP_HEAD);
    maskedBlocks.add(b);
    results += 1;
  }
  const replies = messages.filter((m) => m.role === 'assistant' && Array.isArray(m.content));
  for (const m of replies.slice(0, Math.max(0, replies.length - window))) {
    for (const b of m.content) {
      if (b.type !== 'tool_use' || maskedBlocks.has(b)) continue;
      maskedBlocks.add(b);
      const i = b.input || {};
      let changed = false;
      if (b.name === 'str_replace_based_edit_tool') {
        for (const k of ['file_text', 'new_str', 'old_str', 'insert_text']) {
          if (typeof i[k] === 'string' && i[k].length > 400) { i[k] = `${WRITTEN_MARK}: ${i[k].length} characters, now on disk in ${i.path}]`; changed = true; }
        }
      } else if (b.name === 'bash' && typeof i.command === 'string' && i.command.length > 800) {
        i.command = `${i.command.slice(0, 200)}\n# [eccode: the rest of this old command (${i.command.length - 200} characters) was cleared; what it wrote is on disk]`;
        changed = true;
      }
      if (changed) writes += 1;
    }
  }
  return { results, writes };
}

module.exports = { mask, WRITTEN_MARK, compact, historyChars, messageChars, readsOf, KEEP_HEAD, MIN_CLEARABLE };
