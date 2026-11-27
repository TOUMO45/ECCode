'use strict';
// SENIOR: what ECCode adds to a model, enforced by the harness rather than
// asked of the model. Written from the FREE project study
// (results/proj-free.study.md), where every failed hidden test was something
// the task stated that the model's own tests never checked: a field name
// changed from the task's, a limit or a date checked for shape only, an
// earlier feature broken by a later change, and a service never started the
// way a user starts it. Each mechanism targets one of those:
//
// 1. The working method (system text): copy the task's names exactly, test
//    the edges it names, run the app the way the task says, re-check earlier
//    features. Prompt-only; a weak model may ignore it, so:
// 2. The done gate: when the model says DONE, the harness runs, itself,
//    (a) the project's own tests and (b) the acceptance tests of an
//    independent QA engineer: a fresh conversation with the same model that
//    reads only the task text (every task so far) and tests the running app
//    from outside. Tests written from the task, not from the code, are not
//    blind where the code is (AgentCoder, arXiv 2312.13010).
// 3. Regression: the QA tests of every earlier item are kept outside the
//    working tree (.git/eccode/qa, where the builder does not edit them) and
//    re-run at every later gate.
// 4. The fix loop: failures go back to the builder as a message; at most
//    maxRounds times, then DONE is accepted and the gate is reported unresolved.
//
// Nothing here sees the hidden checks: the QA engineer gets the same task
// text the builder got, and nothing else from the benchmark.

const fs = require('fs');
const path = require('path');

const SYSTEM = (root) => [
  `You are a senior full-stack engineer working in the repository at ${root}. You can run shell commands with the bash tool and view and edit files with the str_replace_based_edit_tool tool. No one is available to answer questions: make reasonable assumptions, note them, and continue.`,
  '',
  'How you work:',
  '1. Read the task and the repository first. Write the task down as a checklist of requirements, copying every name, route, field, text, status code and limit exactly as the task writes it.',
  '2. Build in small steps, and run each step.',
  '3. Test like a user: start the app the way the task says it runs, and exercise every requirement for real (HTTP requests for APIs; a real browser for pages: playwright is installed, require(\'playwright\')).',
  '4. Test the edges the task implies: values just outside every limit, wrong types, missing fields, impossible dates, access without login, access to another user\'s data.',
  '5. Keep what already worked working: run the existing tests and re-check earlier features after your change.',
  '6. Never say something works unless you ran it. Keep your own checking proportionate: a few targeted checks per requirement, not exhaustive exploration.',
  '',
  'When everything on your checklist is done and checked, reply DONE with a short summary. ECCode then runs its own checks, including acceptance tests by an independent tester who reads only the task; if they find a problem you will be told.',
].join('\n');

const QA_SYSTEM = (root) => [
  `You are an independent QA engineer testing the product in the repository at ${root}. You can run shell commands with the bash tool and view and edit files with the str_replace_based_edit_tool tool. No one is available to answer questions.`,
  '',
  'You test the product from outside, as its users and API clients would. Do not read its source code: read only package.json, readme files and scripts, to learn how it starts.',
  '',
  'Write automated acceptance tests for the NEW task in the directory .eccode-qa/ as Node test files (node:test and node:assert, CommonJS, names ending in .test.js). Start the app only through one shared helper, .eccode-qa/app.js, which exports async startApp() returning { url, stop }: it starts the app exactly as the specification says it runs, on a free port with fresh data, waits until it answers, and stop() ends it. If .eccode-qa/app.js already exists (written for earlier tasks), use it, and change it only if the way the app starts has changed. Each test file calls startApp() in a before() hook and stop() in an after() hook, so it can run on its own at any later time. Use fetch for APIs; for pages use playwright: const { chromium } = require(\'playwright\'). Earlier tasks already have their own tests: do not test them again.',
  '',
  'Test only what the specification states. Name each test with the words of the requirement it checks, quoted from the specification. Use its exact names, routes, fields, texts, selectors and status codes, and the edges it implies: values just outside each limit, wrong types, missing fields, impossible dates, access without login or to another user\'s data. Never assert anything the specification does not state (page titles, markup, wording, styling, ordering it does not give): such a test fails correct work. At most 10 tests.',
  '',
  'Write the test file within your first few tool calls, then run it and refine it: a test file that exists is worth more than a perfect one that was never written.',
  '',
  'Run them with: node --test .eccode-qa/*.test.js',
  'A failing test is a finding: do not change the product. Make sure each failing test checks something the specification really says, and fix your test when it does not. When done, reply DONE with the failing tests and, for each, the requirement it checks.',
].join('\n');

// The referee: one call, no tools, after the tester. A test that asserts
// what the specification does not state would fail correct work now and at
// every later item: it is skipped from then on.
const REFEREE_SYSTEM = [
  'You review acceptance tests against a product specification. For each test, decide whether every assertion it makes is stated by the specification (an exact name, route, field, text, selector, status code, limit, or behaviour the specification gives), or is a reasonable reading of it.',
  'Reply with one line per test that asserts something the specification does not state, in exactly this form:',
  'INVALID: <the test name exactly as written in the code> -- <the assertion and why the specification does not state it>',
  'Then a last line: END. If every test is valid, reply only END.',
].join('\n');

const REFEREE_TASK = (spec, files) => [
  'The specification (every task so far, oldest first; the last one is NEW):',
  '',
  spec,
  '',
  'The acceptance tests written for the NEW task:',
  '',
  ...files.map(({ name, text }) => `=== ${name} ===\n${text}`),
].join('\n');

const QA_PART = 'the acceptance tests written from the task by the independent tester (this task and every earlier one)';

// Triage: a failing tester test blocks DONE only when the failure shows the product
// not doing what the specification states. In the pilot and in round 2 most failing
// tests of a weak tester were broken tests (their own setup, strict selectors), and
// the builder chased problems that did not exist.
const TRIAGE_SYSTEM = [
  'You decide, for each failing acceptance test below, whether its failure shows a DEFECT in the product (the product does not do something the specification states) or a problem in the TEST itself (it asserts something the specification does not state, or its own setup, selectors, timing or data are wrong).',
  'Read the test code and its failure output. Judge from them and the specification only.',
  'Reply with one line per failing test, using its name exactly as listed:',
  'DEFECT: <name> -- <what the product does wrong, citing the specification>',
  'TEST: <name> -- <what is wrong with the test>',
  'Then a last line: END.',
].join('\n');

const TRIAGE_TASK = (spec, evidence) => [
  'The specification (every task so far, oldest first; the last one is NEW):',
  '',
  spec,
  '',
  'The failing tests, with each test file and its output:',
  '',
  ...evidence.map((e) => [
    `### ${e.item}`,
    `Failing: ${e.names.length ? e.names.map((n) => `${e.item}: ${n}`).join(' | ') : `${e.item}: a test file failed to run`}`,
    ...e.files.map((f) => `=== ${f.name} ===\n${f.text}`),
    '--- output (end) ---',
    e.output,
  ].join('\n')),
].join('\n');

/** Failing tests the triage judged to be test problems: [{item, name}]. */
function testProblems(text) {
  return String(text || '').split('\n').map((l) => /^\s*TEST:\s*(.+?)(?:\s+--\s+|\s*$)/.exec(l)).filter(Boolean).map((m) => {
    const full = m[1].trim();
    const i = full.indexOf(': ');
    return i > 0 ? { item: full.slice(0, i), name: full.slice(i + 2) } : null;
  }).filter(Boolean);
}

/** Test names the referee judged invalid, from its reply. */
function invalidTests(text) {
  return String(text || '').split('\n').map((l) => /^\s*INVALID:\s*(.+?)\s+--\s+/.exec(l)).filter(Boolean).map((m) => {
    let name = m[1].trim();
    // A name given as the call that declares it: test('...') or it("...").
    const call = /^(?:test|it)\s*\(\s*(['"`])([\s\S]*)\1\s*\)?$/.exec(name);
    if (call) return call[2];
    // A name in quotes: the quotes are not part of it.
    const quoted = /^(['"`])([\s\S]*)\1$/.exec(name);
    return quoted ? quoted[2] : name;
  });
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const QA_TASK = (spec, characterize = false, known = '') => [
  'The product specification: every task given to the developers so far, oldest first. The last one is NEW.',
  '',
  spec,
  ...(known ? ['', known] : []),
  ...(characterize ? [
    '',
    'This product existed before the first task above, and nothing tests what it already does. Before testing the NEW task, explore the running app from outside (follow the links from its home page, try the routes its readme names) and write up to 6 tests in .eccode-qa/existing.test.js that pin what it visibly does now: page headings, links, forms, API responses. They protect existing behaviour from later changes.',
  ] : []),
].join('\n');

/**
 * What a tester need not find out again, said by code at the start of its task: the shared
 * launcher written by an earlier tester (its text, so it is not read again), the earlier
 * test files (so they are not written again), and that playwright and its browser work, when
 * the harness has just seen them work. In run c1 the tester was 22% of all tokens (253 calls,
 * 3.98M): at every one of its 11 gates it read the launcher, the readme and the scripts again
 * and went looking for playwright (PROTOCOL A39).
 */
function qaKnown({ launcher = null, earlier = [], playwright = false }) {
  const out = [];
  if (launcher) out.push('The shared helper .eccode-qa/app.js already exists, is in place and works with the app as it runs now. Do not read it again and do not find out again how the app starts. It is:', '```js', launcher.trim(), '```');
  if (earlier.length) out.push(`Earlier tasks are already tested by these files, which the harness keeps and runs again by itself: ${earlier.join(', ')}. Do not write or run them again.`);
  if (playwright) out.push('playwright and its browser are installed and were checked just now: const { chromium } = require(\'playwright\') works in a test file as it is. Do not look for it, install it or check it.');
  if (out.length) out.unshift('What is already known (checked by the harness a moment ago):');
  return out.join('\n');
}

// The tester's characterization tests pin what the product already did, which no
// task states: the referee does not judge them.
const CHARACTERIZATION = /^existing.*\.test\.js$/;

// The tester's shared launcher (.eccode-qa/app.js), kept apart from any item's tests.
const SHARED = '_shared';

function stateDir(root) {
  return path.join(root, '.git', 'eccode');
}

/** Adds this item's task to the specification the QA engineer reads (once per item). */
function recordSpec(root, itemId, task) {
  const dir = stateDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'spec.md');
  const id = itemId || 'task';
  const head = `## Task ${id}`;
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (!before.includes(`${head}\n`)) fs.appendFileSync(file, `${before ? '\n' : ''}${head}\n\n${task.trim()}\n`);
  return fs.readFileSync(file, 'utf8');
}

function qaFiles(root) {
  const dir = path.join(stateDir(root), 'qa');
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const item of fs.readdirSync(dir).sort()) {
    const d = path.join(dir, item);
    if (item === SHARED || !fs.statSync(d).isDirectory()) continue;
    for (const f of fs.readdirSync(d).sort()) if (f.endsWith('.test.js')) out.push(path.relative(root, path.join(d, f)));
  }
  return out;
}

/** Whether the repository holds an app already (more than a few starter files). */
function hasExistingCode(root) {
  try {
    const { execFileSync } = require('child_process');
    const files = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter((f) => /\.(js|ts|mjs|cjs|py|pug|html|ejs|hbs|vue|jsx|tsx|sql)$/.test(f) && !/^(scripts|test|tests)\//.test(f));
    return files.length >= 5;
  } catch {
    return false;
  }
}

/** The project's own test command, when it has one (npm's placeholder does not count). */
function ownTestCommand(root) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const t = pkg.scripts && pkg.scripts.test;
    if (t && !/no test specified/.test(t)) return 'npm test';
  } catch { /* no package.json */ }
  return null;
}

/** Failed test names (node --test TAP lines), for a short report. */
function failedTests(output) {
  return String(output).split('\n').filter((l) => /^\s*not ok \d+ - /.test(l)).map((l) => l.trim().replace(/^not ok \d+ - /, '')).filter((n) => !/\.test\.js$/.test(n));
}

function tail(text, n = 2500) {
  const s = String(text || '');
  return s.length > n ? `...${s.slice(-n)}` : s;
}

/**
 * The done gate. Returns onDone(text, round) for the loop: null when DONE is
 * accepted, or {message, usage, costUsd} when it is not (usage and cost are
 * the QA engineer's, which the loop adds to the run's own).
 */
function makeGate({ root, itemId, spec, shell, runQa, judge = null, log = () => {}, maxRounds = 2, testTimeoutMs = 600000 }) {
  let qaDone = false;
  let rounds = 0;
  const report = { rounds: 0, qaTests: 0, qaFailed: [], ownTests: null, resolved: null, qaStop: null, refereeSkipped: [], quarantined: [] };
  const warnings = [];
  const itemDir = () => String(itemId || 'task').replace(/[^A-Za-z0-9._-]+/g, '_');

  async function checks() {
    const parts = [];
    const own = ownTestCommand(root);
    if (own) {
      const r = await shell.run(`env -u NODE_TEST_CONTEXT ${own}`, { timeoutMs: testTimeoutMs });
      report.ownTests = r.exitCode === 0 ? 'pass' : 'fail';
      if (r.exitCode !== 0) parts.push({ what: `the project's own tests (${own})`, output: r.output, failed: failedTests(r.output) });
    }
    const files = qaFiles(root);
    report.qaTests = files.length;
    report.quarantined = [];
    const shared = path.join(stateDir(root), 'qa', SHARED, 'app.js');
    // Each item's tests run from where the tester wrote them (.eccode-qa/ at the
    // repository root), so their relative paths hold; one item at a time.
    const kept = path.join(stateDir(root), 'qa');
    const work = path.join(root, '.eccode-qa');
    const failed = [];
    const outputs = [];
    const evidence = [];
    let anyFailed = false;
    warnings.length = 0;
    for (const item of fs.existsSync(kept) ? fs.readdirSync(kept).sort() : []) {
      if (item === SHARED) continue;
      const from = path.join(kept, item);
      let tests = fs.readdirSync(from).filter((f) => f.endsWith('.test.js'));
      if (!tests.length) continue;
      fs.rmSync(work, { recursive: true, force: true });
      fs.cpSync(from, work, { recursive: true });
      // A test file that does not parse (a tester cut off in the middle of an edit) says nothing
      // about the product and the builder cannot repair it: it is not run, reported, not blocking.
      const unparsable = [];
      for (const f of tests) {
        const c = await shell.run(`node --check ${JSON.stringify(`.eccode-qa/${f}`)}`, { timeoutMs: 30000 });
        if (c.exitCode !== 0 && /SyntaxError/.test(c.output || '')) unparsable.push({ file: f, output: tail(c.output, 400) });
      }
      if (unparsable.length) {
        report.unparsable = [...new Set([...(report.unparsable || []), ...unparsable.map((u) => `${item}/${u.file}`)])];
        warnings.push(`[${item}] ${unparsable.map((u) => u.file).join(', ')}: the tester's test file has a syntax error and was not run. Nothing is known from it; check that feature yourself.\n${unparsable[0].output}`);
        tests = tests.filter((f) => !unparsable.some((u) => u.file === f));
        if (!tests.length) { report.quarantined.push(item); fs.rmSync(work, { recursive: true, force: true }); continue; }
      }
      // Every item's tests start the app through today's launcher.
      if (fs.existsSync(shared)) fs.copyFileSync(shared, path.join(work, 'app.js'));
      // NODE_TEST_CONTEXT, inherited from a parent test runner, would turn this run's report into a subtest stream.
      let skip = [];
      try { skip = JSON.parse(fs.readFileSync(path.join(from, 'skip.json'), 'utf8')); } catch { /* none */ }
      const skipArg = skip.length ? ` --test-skip-pattern=${JSON.stringify(`^(${skip.map(escapeRegExp).join('|')})$`)}` : '';
      const r = await shell.run(`env -u NODE_TEST_CONTEXT node --test --test-concurrency=1${skipArg} ${tests.map((f) => JSON.stringify(`.eccode-qa/${f}`)).join(' ')}`, { timeoutMs: testTimeoutMs });
      fs.rmSync(work, { recursive: true, force: true });
      if (r.exitCode !== 0) {
        // No test passing at all (or none running) means a broken test file far more
        // often than a product with nothing working: in the pilot a weak tester's own
        // setup code broke after later changes and the gate sent the builder after
        // problems that did not exist. Such a file is reported, not blocking.
        const passed = Number((/^# pass (\d+)/m.exec(r.output) || [])[1] || 0);
        const ran = Number((/^# tests (\d+)/m.exec(r.output) || [])[1] || 0);
        const crashed = ran === 0; // the file failed before any test ran
        const allFailedEarlier = item !== itemDir() && ran >= 3 && passed === 0;
        if (crashed || allFailedEarlier) {
          report.quarantined.push(item);
          warnings.push(`[${item}] none of its tests passed: either the tests are broken (most likely) or that whole feature is. Check that feature yourself.\n${tail(r.output, 800)}`);
          continue;
        }
        anyFailed = true;
        const names = failedTests(r.output);
        failed.push(...(names.length ? names : [`${item}: a test file failed to run`]).map((n) => `${item}: ${n}`));
        outputs.push(`[${item}]\n${tail(r.output, 1500)}`);
        evidence.push({ item, names, output: tail(r.output, 3000), files: tests.map((f) => ({ name: f, text: fs.readFileSync(path.join(from, f), 'utf8').slice(0, 20000) })) });
      }
    }
    report.qaFailed = failed;
    if (anyFailed) parts.push({ what: QA_PART, output: outputs.join('\n'), failed, evidence });
    return parts;
  }

  async function qa() {
    const work = path.join(root, '.eccode-qa');
    fs.rmSync(work, { recursive: true, force: true });
    const shared = path.join(stateDir(root), 'qa', SHARED, 'app.js');
    if (fs.existsSync(shared)) { fs.mkdirSync(work, { recursive: true }); fs.copyFileSync(shared, path.join(work, 'app.js')); }
    // The first tester of a chain that starts on existing code also characterizes it.
    const firstTester = !fs.existsSync(path.join(stateDir(root), 'qa'));
    // Whether playwright and its browser work here: seen once per shell, by running them.
    if (shell.playwrightWorks === undefined) {
      const pw = await shell.run('node -e "require(\'playwright\').chromium.launch().then((b) => b.close()).then(() => console.log(\'pw-ok\'))"', { timeoutMs: 60000 });
      shell.playwrightWorks = pw.exitCode === 0 && /pw-ok/.test(pw.output);
    }
    const known = qaKnown({
      launcher: fs.existsSync(shared) ? fs.readFileSync(shared, 'utf8').slice(0, 6000) : null,
      earlier: qaFiles(root).map((f) => path.basename(path.dirname(f)) + '/' + path.basename(f)),
      playwright: shell.playwrightWorks,
    });
    let r = await runQa({ system: QA_SYSTEM(root), task: QA_TASK(spec, firstTester && hasExistingCode(root), known) });
    // A tester that wrote no test leaves nothing to check: once, it is asked again, plainly.
    // (Round 2: GLM as tester ran out of time exploring, twice; the gate then passed on nothing.)
    const wrote = () => fs.existsSync(work) && fs.readdirSync(work).some((f) => f.endsWith('.test.js'));
    report.qaRetried = false;
    if (!wrote()) {
      report.qaRetried = true;
      const again = await runQa({ system: QA_SYSTEM(root), task: `${QA_TASK(spec, false, known)}\n\nYour previous attempt wrote no test file. Write .eccode-qa/new.test.js now, in your first tool call: at most 5 tests of the NEW task's main requirements. Then run it once and reply DONE.` });
      if (again.usage) r = { ...r, usage: Object.fromEntries(['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'].map((k) => [k, ((r.usage || {})[k] || 0) + ((again.usage || {})[k] || 0)])), costUsd: (r.costUsd || 0) + (again.costUsd || 0), stop: again.stop };
    }
    report.qaStop = r.stop;
    if (fs.existsSync(path.join(work, 'app.js'))) { fs.mkdirSync(path.dirname(shared), { recursive: true }); fs.copyFileSync(path.join(work, 'app.js'), shared); }
    // The tests leave the working tree: the builder fixes the product, not the tests.
    const dest = path.join(stateDir(root), 'qa', itemDir());
    fs.rmSync(dest, { recursive: true, force: true });
    if (fs.existsSync(work)) {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.cpSync(work, dest, { recursive: true, filter: (f) => !f.split(path.sep).includes('node_modules') });
      fs.rmSync(work, { recursive: true, force: true });
    }
    const out = { usage: r.usage ? { ...r.usage } : null, costUsd: r.costUsd || 0 };
    if (judge && fs.existsSync(dest)) {
      const files = fs.readdirSync(dest).filter((f) => f.endsWith('.test.js') && !CHARACTERIZATION.test(f)).map((name) => ({ name, text: fs.readFileSync(path.join(dest, name), 'utf8').slice(0, 40000) }));
      if (files.length) {
        const j = await judge({ system: REFEREE_SYSTEM, prompt: REFEREE_TASK(spec, files) });
        const skip = invalidTests(j.text);
        report.refereeSkipped = skip;
        if (skip.length) fs.writeFileSync(path.join(dest, 'skip.json'), JSON.stringify(skip, null, 2) + '\n');
        log({ type: 'referee', skipped: skip });
        if (j.usage) for (const [k, v] of Object.entries(j.usage)) if (typeof v === 'number') out.usage = { ...(out.usage || {}), [k]: ((out.usage || {})[k] || 0) + v };
        out.costUsd += j.costUsd || 0;
      }
    }
    return out;
  }

  return async function onDone() {
    let usage = null;
    let costUsd = 0;
    if (!qaDone) {
      qaDone = true;
      const r = await qa();
      usage = r.usage;
      costUsd = r.costUsd || 0;
    }
    let parts = await checks();
    const qaPart = parts.find((p) => p.what === QA_PART);
    if (judge && qaPart && qaPart.evidence.length) {
      const j = await judge({ system: TRIAGE_SYSTEM, prompt: TRIAGE_TASK(spec, qaPart.evidence) });
      if (j.usage) for (const [k, v] of Object.entries(j.usage)) if (typeof v === 'number') usage = { ...(usage || {}), [k]: ((usage || {})[k] || 0) + v };
      costUsd += j.costUsd || 0;
      const problems = testProblems(j.text);
      report.triagedAsTestProblems = [...(report.triagedAsTestProblems || []), ...problems.map((p) => `${p.item}: ${p.name}`)];
      // A test problem is skipped from now on, in its item's skip list.
      for (const p of problems) {
        if (p.name === 'a test file failed to run') continue;
        const f = path.join(stateDir(root), 'qa', p.item, 'skip.json');
        if (!fs.existsSync(path.dirname(f))) continue;
        let skip = [];
        try { skip = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* none yet */ }
        if (!skip.includes(p.name)) skip.push(p.name);
        fs.writeFileSync(f, JSON.stringify(skip, null, 2) + '\n');
      }
      const dropped = new Set(problems.map((p) => `${p.item}: ${p.item}: ${p.name}`).concat(problems.map((p) => `${p.item}: ${p.name}`)));
      qaPart.failed = qaPart.failed.filter((n) => !dropped.has(n));
      log({ type: 'triage', testProblems: problems.map((p) => `${p.item}: ${p.name}`), stillFailing: qaPart.failed });
      if (!qaPart.failed.length) parts = parts.filter((p) => p !== qaPart);
    }
    log({ type: 'gate', round: rounds + 1, failures: parts.map((p) => ({ what: p.what, failed: p.failed })), qaTests: report.qaTests });
    if (!parts.length) {
      report.resolved = true;
      report.rounds = rounds;
      return { message: null, usage, costUsd, report };
    }
    if (rounds >= maxRounds) {
      report.resolved = false;
      report.rounds = rounds;
      return { message: null, usage, costUsd, report };
    }
    rounds += 1;
    report.rounds = rounds;
    const message = [
      'Not done yet. ECCode ran its done-check and found problems:',
      '',
      ...parts.map((p) => [
        `## ${p.what}`,
        p.failed.length ? `Failing: ${p.failed.slice(0, 30).map((n) => `\n- ${n}`).join('')}` : '',
        'Output (end):',
        '```',
        tail(p.output),
        '```',
      ].filter(Boolean).join('\n')),
      '',
      ...(warnings.length ? ['', '## Not blocking (probably broken tests)', ...warnings] : []),
      '',
      'Fix the product so it does what the task says (the tester\'s tests are kept outside the repository and re-run as they are). Start the app and check each fix yourself. If you are sure a failing test asks for something the task does not say, explain which and why in your reply. Then reply DONE.',
    ].join('\n');
    return { message, usage, costUsd, report };
  };
}

module.exports = { qaKnown, SYSTEM, QA_SYSTEM, QA_TASK, hasExistingCode, REFEREE_SYSTEM, TRIAGE_SYSTEM, invalidTests, testProblems, makeGate, recordSpec, qaFiles, failedTests, ownTestCommand, stateDir };
