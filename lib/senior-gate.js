'use strict';
// SENIOR's done gate as a Claude Code Stop hook: the same mechanism the
// runner enforces (runner/lib/senior.js, PROTOCOL A13-A19), where a hook can
// run commands but cannot call a model. The deterministic part runs here: the
// project's own tests and the kept acceptance tests (skip lists, a shared
// launcher, broken files set aside). The parts that need judgement are done by
// subagents the hook asks for: `senior-tester` writes acceptance tests from the
// task text alone into .eccode-qa/, `senior-referee` triages failing tests into
// .eccode-qa/verdicts.json. The hook takes both in at the next stop.
//
// Opt-in per project: .eccode/senior/enabled (written by /eccode:senior), or
// ECCODE_SENIOR=on. In Claude Code the separation between builder and tester
// is by instruction (the subagents' own context and prompts); in ECCode's
// runner it is enforced (the builder never sees the tester's conversation).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const MAX_BLOCKS = 4; // per task: then the stop is allowed, and the summary says what is unresolved
const SHARED = '_shared';
const CHARACTERIZATION = /^existing.*\.test\.js$/;

function dir(root, ...p) {
  return path.join(root, '.eccode', 'senior', ...p);
}

function isEnabled(root, env = process.env) {
  if (env.ECCODE_SENIOR === 'off') return false;
  return env.ECCODE_SENIOR === 'on' || fs.existsSync(dir(root, 'enabled'));
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}

/** The last request the user typed, from a Claude Code transcript (JSONL). */
function lastUserRequest(transcriptPath) {
  let lines;
  try {
    lines = fs.readFileSync(transcriptPath, 'utf8').split('\n').filter(Boolean);
  } catch {
    return null;
  }
  for (let i = lines.length - 1; i >= 0; i--) {
    let e;
    try { e = JSON.parse(lines[i]); } catch { continue; }
    if (e.type !== 'user' || !e.message || e.isMeta) continue;
    const c = e.message.content;
    const text = typeof c === 'string' ? c : Array.isArray(c) && c.every((b) => b.type === 'text') ? c.map((b) => b.text).join('\n') : null;
    if (text && text.trim() && !/^<(command|local-command|system-reminder)/.test(text.trim())) return text.trim();
  }
  return null;
}

function taskId(text) {
  return `task-${crypto.createHash('sha256').update(text).digest('hex').slice(0, 10)}`;
}

/** Whether the working tree has changes beyond ECCode's own files. */
function hasChanges(root) {
  const r = spawnSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) return true; // not a git repository: assume work was done
  return r.stdout.split('\n').filter(Boolean).some((l) => !/^.. \.eccode(-qa)?\//.test(l) && !/^.. \.eccode-qa$/.test(l));
}

function ownTestCommand(root) {
  const pkg = readJson(path.join(root, 'package.json'), null);
  const t = pkg && pkg.scripts && pkg.scripts.test;
  return t && !/no test specified/.test(t) ? 'npm test' : null;
}

function failedTests(output) {
  return String(output).split('\n').filter((l) => /^\s*not ok \d+ - /.test(l)).map((l) => l.trim().replace(/^not ok \d+ - /, '')).filter((n) => !/\.test\.js$/.test(n));
}

function count(output, k) {
  return Number((new RegExp(`^# ${k} (\\d+)`, 'm').exec(output) || [])[1] || 0);
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A command string runs in a shell (the project's own test command); an argv array runs without one. */
function run(command, root, timeoutMs) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // a parent test runner's context would change the report format
  const opts = { cwd: root, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, env };
  const r = Array.isArray(command) ? spawnSync(command[0], command.slice(1), { ...opts, shell: false }) : spawnSync(command, { ...opts, shell: true });
  return { code: r.status, output: `${r.stdout || ''}${r.stderr || ''}` };
}

/**
 * Takes in what the subagents left in .eccode-qa/: the tester's tests (kept for
 * the task, the launcher shared), the referee's verdicts (test problems join
 * the skip lists). Returns what was taken in.
 */
function ingest(root, task) {
  const work = path.join(root, '.eccode-qa');
  const out = { tests: 0, verdicts: 0 };
  if (!fs.existsSync(work) || fs.existsSync(path.join(work, '.from-gate'))) {
    fs.rmSync(work, { recursive: true, force: true });
    return out;
  }
  const verdicts = readJson(path.join(work, 'verdicts.json'), null);
  if (Array.isArray(verdicts)) {
    for (const v of verdicts) {
      const m = /^([^:]+): (.+)$/.exec(String(v.test || ''));
      if (!m || String(v.verdict).toUpperCase() !== 'TEST') continue;
      const f = dir(root, 'qa', m[1], 'skip.json');
      if (!fs.existsSync(path.dirname(f))) continue;
      const skip = readJson(f, []);
      if (!skip.includes(m[2])) skip.push(m[2]);
      writeJson(f, skip);
      out.verdicts += 1;
    }
    writeJson(dir(root, 'verdicts', `${task}-${Date.now()}.json`), verdicts);
    fs.rmSync(path.join(work, 'verdicts.json'));
  }
  const tests = fs.readdirSync(work).filter((f) => f.endsWith('.test.js'));
  if (tests.length) {
    const dest = dir(root, 'qa', task);
    fs.mkdirSync(dest, { recursive: true });
    fs.cpSync(work, dest, { recursive: true, filter: (f) => !f.split(path.sep).includes('node_modules') });
    out.tests = tests.length;
  }
  if (fs.existsSync(path.join(work, 'app.js'))) {
    fs.mkdirSync(dir(root, 'qa', SHARED), { recursive: true });
    fs.copyFileSync(path.join(work, 'app.js'), dir(root, 'qa', SHARED, 'app.js'));
  }
  fs.rmSync(work, { recursive: true, force: true });
  return out;
}

/** Runs the project's tests and every task's kept acceptance tests. */
function runChecks(root, task, { timeoutMs = 600000 } = {}) {
  const result = { own: null, failing: [], quarantined: [], outputs: [] };
  const own = ownTestCommand(root);
  if (own) {
    const r = run(own, root, timeoutMs);
    result.own = r.code === 0 ? 'pass' : 'fail';
    if (r.code !== 0) {
      result.failing.push(...(failedTests(r.output).length ? failedTests(r.output) : ['the project\'s own tests']).map((n) => `own: ${n}`));
      result.outputs.push(`[npm test]\n${r.output.slice(-1500)}`);
    }
  }
  const kept = dir(root, 'qa');
  const work = path.join(root, '.eccode-qa');
  const shared = path.join(kept, SHARED, 'app.js');
  for (const item of fs.existsSync(kept) ? fs.readdirSync(kept).sort() : []) {
    if (item === SHARED) continue;
    const from = path.join(kept, item);
    const tests = fs.readdirSync(from).filter((f) => f.endsWith('.test.js'));
    if (!tests.length) continue;
    fs.rmSync(work, { recursive: true, force: true });
    fs.cpSync(from, work, { recursive: true });
    fs.writeFileSync(path.join(work, '.from-gate'), '');
    if (fs.existsSync(shared)) fs.copyFileSync(shared, path.join(work, 'app.js'));
    const skip = readJson(path.join(from, 'skip.json'), []);
    // No shell (A53): a test's file name or a skipped test's name reached a shell through
    // JSON.stringify, which does not quote backticks or $( ).
    const skipArg = skip.length ? [`--test-skip-pattern=^(${skip.map(escapeRegExp).join('|')})$`] : [];
    const r = run([process.execPath, '--test', '--test-concurrency=1', ...skipArg, ...tests.map((f) => `.eccode-qa/${f}`)], root, timeoutMs);
    fs.rmSync(work, { recursive: true, force: true });
    if (r.code === 0) continue;
    const ran = count(r.output, 'tests');
    const passed = count(r.output, 'pass');
    // A file that crashes before any test runs, or an earlier task's file of three or
    // more tests where none passes, is far more often a broken test than a broken
    // product (the runner's pilot): reported, not blocking.
    if (ran === 0 || (item !== task && ran >= 3 && passed === 0)) {
      result.quarantined.push(item);
      continue;
    }
    result.failing.push(...failedTests(r.output).map((n) => `${item}: ${n}`));
    result.outputs.push(`[${item}]\n${r.output.slice(-1500)}`);
  }
  return result;
}

/** The latest DEFECT verdicts, by test. */
function defects(root) {
  const d = dir(root, 'verdicts');
  const out = new Map();
  for (const f of fs.existsSync(d) ? fs.readdirSync(d).sort() : []) {
    for (const v of readJson(path.join(d, f), [])) {
      if (String(v.verdict).toUpperCase() === 'DEFECT') out.set(v.test, v.reason || '');
      else out.delete(v.test);
    }
  }
  return out;
}

/**
 * The decision at a stop: {block: false} or {block: true, reason}. The reason
 * is what Claude reads next.
 */
function decide({ root, transcriptPath, env = process.env, timeoutMs }) {
  if (!isEnabled(root, env)) return { block: false, skipped: 'disabled' };
  const request = lastUserRequest(transcriptPath);
  if (!request) return { block: false, skipped: 'no request' };
  const task = taskId(request);
  const state = readJson(dir(root, 'state.json'), { tasks: {} });
  const t = state.tasks[task] || (state.tasks[task] = { blocks: 0, tested: false, started: new Date().toISOString() });
  const specFile = dir(root, 'spec.md');
  const spec = fs.existsSync(specFile) ? fs.readFileSync(specFile, 'utf8') : '';
  if (!spec.includes(`## ${task}\n`)) {
    fs.mkdirSync(path.dirname(specFile), { recursive: true });
    fs.appendFileSync(specFile, `${spec ? '\n' : ''}## ${task}\n\n${request}\n`);
  }
  const taken = ingest(root, task);
  if (taken.tests) t.tested = true;
  const save = () => writeJson(dir(root, 'state.json'), state);

  if (!hasChanges(root) && !taken.tests) {
    save();
    return { block: false, skipped: 'no changes' };
  }
  if (t.blocks >= MAX_BLOCKS) {
    save();
    return { block: false, unresolved: true };
  }
  const block = (reason) => {
    t.blocks += 1;
    save();
    return { block: true, reason };
  };
  if (!t.tested) {
    return block([
      'ECCode senior done check: no acceptance tests exist yet for this task.',
      `Use the Task tool to run the \`senior-tester\` agent. Give it only the specification file ${path.relative(root, specFile)} (task ${task} is the new one) and the repository path; do not tell it how you built the feature.`,
      'It writes its tests into .eccode-qa/. Do not edit them. Then finish again: the check takes the tests in and runs them.',
    ].join('\n'));
  }
  const r = runChecks(root, task, { timeoutMs });
  const quarantine = r.quarantined.length ? `\nSet aside (probably broken tests, check these features yourself): ${r.quarantined.join(', ')}` : '';
  if (!r.failing.length) {
    save();
    return { block: false, passed: true, quarantined: r.quarantined };
  }
  const known = defects(root);
  const untriaged = r.failing.filter((n) => !known.has(n) && !n.startsWith('own: '));
  if (untriaged.length) {
    return block([
      `ECCode senior done check: ${r.failing.length} test(s) fail.`,
      ...r.failing.map((n) => `- ${n}`),
      quarantine,
      '',
      `Before changing code, use the Task tool to run the \`senior-referee\` agent on these failures with the specification ${path.relative(root, specFile)}. It reads the kept tests in .eccode/senior/qa/ and writes .eccode-qa/verdicts.json: DEFECT (the product does not do what the specification states) or TEST (the test is wrong). Then fix every DEFECT and finish again.`,
      '',
      'Output (end):',
      ...r.outputs.map((o) => o.slice(-1200)),
    ].join('\n'));
  }
  return block([
    'ECCode senior done check: these failures are product defects (triaged against the specification). Fix them, run the app and check each fix, then finish again:',
    ...r.failing.map((n) => `- ${n}${known.get(n) ? ` (${known.get(n)})` : ''}`),
    quarantine,
  ].join('\n'));
}

module.exports = { decide, ingest, runChecks, lastUserRequest, taskId, isEnabled, hasChanges, MAX_BLOCKS, CHARACTERIZATION };
