'use strict';
// The two tools every configuration gets: a shell and a file editor, executed
// here for the model (they are Anthropic-defined, client-executed tools: the
// model knows their input shapes; this file performs them). The full output of
// every call goes to the transcript; the model gets at most OUTPUT_LIMIT
// characters, the head and the tail.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const sandbox = require('./sandbox');

const OUTPUT_LIMIT = 30000;

function clip(text, limit = OUTPUT_LIMIT) {
  if (text.length <= limit) return { text, clipped: false };
  const head = Math.floor(limit * 0.4);
  const tail = limit - head;
  return { text: `${text.slice(0, head)}\n\n[... ${text.length - limit} characters omitted ...]\n\n${text.slice(-tail)}`, clipped: true };
}

class ToolError extends Error {}

/**
 * A shell for one run. Each command runs in a fresh `bash -c` (so a command
 * that waits on input or leaves a quote open cannot wedge the session), with
 * stdin closed. The working directory and the files in /tmp carry over from
 * one command to the next, as in an interactive shell; exported variables and
 * background processes do not.
 */
class Shell {
  constructor({ root, env = process.env, isolate = true, extraRo = [], exclude = [], timeoutMs = 300000, network = true }) {
    if (!network && !isolate) throw new ToolError('the network can only be switched off inside the isolated shell');
    this.network = network;
    this.root = fs.realpathSync(root);
    this.cwd = this.root;
    this.isolate = isolate;
    this.timeoutMs = timeoutMs;
    this.extraRo = extraRo;
    this.exclude = exclude;
    this.home = isolate ? '/tmp/home' : fs.mkdtempSync(path.join(os.tmpdir(), 'harness-home-'));
    // The isolated shell's /tmp: one directory for the shell's whole life, so a file written
    // there by one command is there for the next (a database made by one command and opened by
    // the next: models lost many turns to an empty /tmp at every command, PROTOCOL A32).
    this.tmp = isolate ? fs.mkdtempSync(path.join(os.tmpdir(), 'harness-tmp-')) : null;
    // The harness's helpers for the model, in the shell's /tmp (lib/helpers.js).
    if (this.tmp) {
      const h = require('./helpers');
      fs.writeFileSync(path.join(this.tmp, 'with-app'), h.WITH_APP, { mode: 0o755 });
      fs.writeFileSync(path.join(this.tmp, 'smoke-run'), h.SMOKE_RUN, { mode: 0o755 });
      fs.writeFileSync(path.join(this.tmp, 'smoke-kit.js'), h.SMOKE_KIT);
      fs.writeFileSync(path.join(this.tmp, 'check'), h.CHECK, { mode: 0o755 });
      fs.copyFileSync(path.join(__dirname, 'checkrun.js'), path.join(this.tmp, 'check-run.js'));
    }
    this.env = sandbox.agentEnv(env, { home: this.home });
    // Where each command records its final directory: inside .git when there is
    // one, so the file can never show up in the change being graded.
    const stateDir = fs.existsSync(path.join(this.root, '.git')) ? path.join(this.root, '.git') : this.root;
    this.stateFile = path.join(stateDir, `.harness-cwd-${crypto.randomBytes(4).toString('hex')}`);
  }

  argv(script) {
    if (!this.isolate) return ['bash', ['--noprofile', '--norc', '-c', script]];
    const pre = `mkdir -p ${this.home}; `;
    return ['bwrap', [...sandbox.bwrapArgs({ root: this.root, cwd: this.cwd, env: this.env, extraRo: this.extraRo, exclude: this.exclude, network: this.network, tmp: this.tmp }), 'bash', '--noprofile', '--norc', '-c', pre + script]];
  }

  /** Run one command; resolves {output, exitCode, timedOut, ms}. Never rejects for the command's own failure. */
  run(command, { timeoutMs = this.timeoutMs } = {}) {
    const state = this.stateFile;
    // A pipe's earlier stages are reported when the last one hides their failure (A53: the builder
    // piped most check runs through tail, so the exit code said 0); 141 is a closed pipe (head).
    const script = `cd ${JSON.stringify(this.cwd)} 2>/dev/null || cd ${JSON.stringify(this.root)}\n{\n${command}\n} </dev/null 2>&1\n__harness_pipe="\${PIPESTATUS[*]}"; __harness_status=\${__harness_pipe##* }\n{ pwd; echo "$__harness_pipe"; } > ${JSON.stringify(state)} 2>/dev/null\nexit $__harness_status\n`;
    const [bin, args] = this.argv(script);
    const started = Date.now();
    return new Promise((resolve) => {
      const child = spawn(bin, args, { cwd: this.root, env: this.env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
      const chunks = [];
      let size = 0;
      const keep = (b) => {
        // Keep at most 4 MB of a command's output in memory; the rest is dropped and said so.
        if (size < 4 * 1024 * 1024) chunks.push(b);
        size += b.length;
      };
      child.stdout.on('data', keep);
      child.stderr.on('data', keep);
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
      }, timeoutMs);
      child.on('close', (code, signal) => {
        clearTimeout(timer);
        try { process.kill(-child.pid, 'SIGKILL'); } catch { /* the group already exited */ }
        let output = Buffer.concat(chunks).toString('utf8');
        if (size > 4 * 1024 * 1024) output += `\n[output truncated: ${size} bytes in total]`;
        try {
          const [next, pipe] = fs.readFileSync(state, 'utf8').split('\n');
          fs.rmSync(state, { force: true });
          if (next && sandbox.under(next, this.root)) this.cwd = next;
          const codes = String(pipe || '').trim().split(/\s+/).filter(Boolean);
          if (!timedOut && pipeHidesFailure(command, codes)) output += `\n[a command in the pipe failed: exit codes ${codes.join(' ')}]`;
        } catch { /* the command exited before recording its directory */ }
        if (timedOut) output += `\n[command timed out after ${Math.round(timeoutMs / 1000)}s and was killed]`;
        resolve({ output, exitCode: timedOut ? null : code, signal, timedOut, ms: Date.now() - started });
      });
      child.on('error', (err) => {
        clearTimeout(timer);
        resolve({ output: `could not start the shell: ${err.message}`, exitCode: null, timedOut: false, ms: Date.now() - started, startError: true });
      });
    });
  }

  restart() {
    this.cwd = this.root;
  }
}

/**
 * Whether the last pipe of a command hid a failing stage behind a last stage that exited 0
 * (A53). Not for 141 (a closed pipe: head) or a search whose exit 1 means "no match".
 */
function pipeHidesFailure(command, codes) {
  if (codes.length < 2 || codes[codes.length - 1] !== '0') return false;
  const last = String(command).trim().split('\n').pop();
  const stages = last.split(/\|(?!\|)/);
  return codes.slice(0, -1).some((c, i) => {
    if (c === '0' || c === '141') return false;
    const stage = (stages[i] || '').replace(/^.*(&&|;)/, '').trim();
    return !(c === '1' && /^(grep|egrep|fgrep|rg|pgrep|git grep|diff|cmp|test|\[)\b/.test(stage));
  });
}

/** Resolve a model-supplied path inside root; throws ToolError when it escapes (.., absolute, links). */
function confine(root, p) {
  if (typeof p !== 'string' || !p) throw new ToolError('path must be a non-empty string');
  const target = path.resolve(root, p);
  // The nearest existing ancestor, resolved through links, must stay inside root.
  let probe = target;
  while (!fs.existsSync(probe)) probe = path.dirname(probe);
  const real = path.join(fs.realpathSync(probe), path.relative(probe, target));
  if (!sandbox.under(real, root)) throw new ToolError(`${p} is outside the repository (${root})`);
  // A link whose target does not exist passes the check above and would be followed by a write (A53).
  let st = null;
  try { st = fs.lstatSync(real); } catch { /* not there */ }
  if (st && st.isSymbolicLink()) {
    const to = path.resolve(path.dirname(real), fs.readlinkSync(real));
    if (!sandbox.under(to, root)) throw new ToolError(`${p} is a link to outside the repository (${root})`);
    return confine(root, to);
  }
  return real;
}

function numbered(text, start = 1) {
  return text.split('\n').map((l, i) => `${String(i + start).padStart(6)}\t${l}`).join('\n');
}

function listDir(dir, root, depth = 2) {
  const out = [];
  const walk = (d, level) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === '__pycache__') continue;
      const f = path.join(d, e.name);
      out.push(path.relative(root, f) + (e.isDirectory() ? '/' : ''));
      if (e.isDirectory() && level < depth) walk(f, level + 1);
    }
  };
  walk(dir, 1);
  return out.join('\n');
}

/** The text editor tool (text_editor_20250728): view, create, str_replace, insert. */
function editor(root, input) {
  if (!input || typeof input !== 'object') throw new ToolError('input must be an object');
  // A write of the note that stands in for an old write's text (lib/context.js mask) is refused: the
  // model copied what it saw of its own earlier call, not the file's content.
  for (const k of ['file_text', 'new_str', 'insert_text']) {
    if (typeof input[k] === 'string' && input[k].includes(require('./context').WRITTEN_MARK)) throw new ToolError(`${k} holds the note "${require('./context').WRITTEN_MARK} ..." that stands for an earlier write, not real content. Nothing was changed. Read the file (cat) and write the real text.`);
  }
  const { command } = input;
  const file = confine(root, input.path);
  switch (command) {
    case 'view': {
      if (!fs.existsSync(file)) throw new ToolError(`${input.path} does not exist`);
      if (fs.statSync(file).isDirectory()) return `Files and directories up to 2 levels deep in ${file}:\n${listDir(file, root)}`;
      const text = fs.readFileSync(file, 'utf8');
      if (Array.isArray(input.view_range)) {
        const [a, b] = input.view_range;
        if (!Number.isInteger(a) || !Number.isInteger(b)) throw new ToolError('view_range must be [start, end] integers (end -1 = to the end)');
        const lines = text.split('\n');
        const end = b === -1 ? lines.length : b;
        if (a < 1 || a > lines.length || end < a) throw new ToolError(`view_range ${JSON.stringify(input.view_range)} is outside the file's ${lines.length} lines`);
        return numbered(lines.slice(a - 1, end).join('\n'), a);
      }
      return numbered(text);
    }
    case 'create': {
      if (typeof input.file_text !== 'string') throw new ToolError('create needs file_text (a string)');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, input.file_text);
      return `File created: ${file}`;
    }
    case 'str_replace': {
      if (typeof input.old_str !== 'string') throw new ToolError('str_replace needs old_str (a string)');
      if (!fs.existsSync(file)) throw new ToolError(`${input.path} does not exist`);
      const text = fs.readFileSync(file, 'utf8');
      const count = input.old_str ? text.split(input.old_str).length - 1 : 0;
      if (count === 0) throw new ToolError(`old_str was not found in ${input.path}; nothing was changed`);
      if (count > 1) throw new ToolError(`old_str occurs ${count} times in ${input.path}; give more context so it occurs once`);
      const next = text.replace(input.old_str, () => (typeof input.new_str === 'string' ? input.new_str : ''));
      fs.writeFileSync(file, next);
      // Where the edit was made (A53: indexOf(new_str) found the first match anywhere, line 1 for an empty one).
      const at = text.indexOf(input.old_str);
      const line = next.slice(0, Math.max(0, at)).split('\n').length;
      const lines = next.split('\n');
      return `The file ${file} has been edited. Lines ${Math.max(1, line - 3)}-${Math.min(lines.length, line + 6)} now read:\n${numbered(lines.slice(Math.max(0, line - 4), line + 6).join('\n'), Math.max(1, line - 3))}`;
    }
    case 'insert': {
      if (!Number.isInteger(input.insert_line)) throw new ToolError('insert needs insert_line (an integer, 0 = the start of the file)');
      const text = typeof input.insert_text === 'string' ? input.insert_text : typeof input.new_str === 'string' ? input.new_str : null;
      if (text === null) throw new ToolError('insert needs insert_text (a string)');
      if (!fs.existsSync(file)) throw new ToolError(`${input.path} does not exist`);
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      if (input.insert_line < 0 || input.insert_line > lines.length) throw new ToolError(`insert_line ${input.insert_line} is outside the file's ${lines.length} lines`);
      lines.splice(input.insert_line, 0, ...text.split('\n'));
      fs.writeFileSync(file, lines.join('\n'));
      return `Inserted ${text.split('\n').length} line(s) after line ${input.insert_line} of ${file}.`;
    }
    default:
      throw new ToolError(`unknown command ${JSON.stringify(command)}: use view, create, str_replace or insert`);
  }
}

/**
 * The executor the loop calls for one tool_use block. Returns
 * {content, isError, full, meta}: content goes to the model (clipped), full to
 * the transcript.
 */
function executor({ root, shell }) {
  const realRoot = fs.realpathSync(root);
  return async function execute(name, input) {
    try {
      if (name === 'bash') {
        if (input && input.restart === true) {
          shell.restart();
          return { content: 'The shell was restarted.', isError: false, full: 'restart' };
        }
        if (!input || typeof input.command !== 'string' || !input.command.trim()) throw new ToolError('a bash call needs {"command": "<shell command>"} or {"restart": true}');
        const r = await shell.run(input.command);
        const body = r.output.length ? r.output : '(no output)';
        const full = r.exitCode && r.exitCode !== 0 ? `${body}\n[exit code ${r.exitCode}]` : body;
        const c = clip(full);
        return { content: c.text, isError: Boolean(r.startError), full, meta: { exitCode: r.exitCode, timedOut: r.timedOut, ms: r.ms, clipped: c.clipped } };
      }
      if (name === 'str_replace_based_edit_tool') {
        const out = editor(realRoot, input);
        const c = clip(out);
        return { content: c.text, isError: false, full: out, meta: { clipped: c.clipped } };
      }
      throw new ToolError(`there is no tool named ${JSON.stringify(name)}; the tools are bash and str_replace_based_edit_tool`);
    } catch (err) {
      if (!(err instanceof ToolError) && !(err && err.code)) throw err;
      const msg = err instanceof ToolError ? err.message : `${err.code}: ${err.message}`;
      return { content: `Error: ${msg}`, isError: true, full: msg, meta: { malformed: err instanceof ToolError } };
    }
  };
}

module.exports = { Shell, editor, executor, confine, clip, ToolError, OUTPUT_LIMIT, pipeHidesFailure };
