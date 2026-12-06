'use strict';
// PIPELINE (lib/pipeline.js): checked planning steps, then one step per slice.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const pipeline = require('../lib/pipeline');
const fake = require('../lib/adapters/fake');
const sandbox = require('../lib/sandbox');

const HARNESS = path.resolve(__dirname, '..', 'bin', 'harness.js');

const SPEC = [
  '# Spec', '## Goal', 'A calculator module.',
  '## Acceptance criteria', '- AC1: add(a, b) returns the sum', '- AC2: sub(a, b) returns the difference',
  '## Non-goals', '- a user interface', '## Assumptions', '- numbers are finite',
].join('\n') + '\n';
const DESIGN = [
  '# Design', '## Stack', 'Node, CommonJS', '## How it runs', 'require("./calc")', '## Data model', 'none',
  '## Routes and pages', '- calc.add: sum (AC1)', '- calc.sub: difference (AC2)', '## Files', '- calc.js: the module',
].join('\n') + '\n';
const PLAN = JSON.stringify({ slices: [{ id: 'S1', title: 'add', criteria: ['AC1'], files: ['calc.js'] }, { id: 'S2', title: 'sub', criteria: ['AC2'], files: ['calc.js'] }] });

test('the spec check: sections, criteria in the form "- AC1: ...", no id twice', () => {
  assert.deepStrictEqual(pipeline.checkSpec(SPEC), []);
  assert.deepStrictEqual(pipeline.criteriaOf(SPEC).map((a) => a.id), ['AC1', 'AC2']);
  assert.match(pipeline.checkSpec('# Spec\n## Goal\nx\n').join(' '), /Acceptance criteria.*missing/);
  assert.match(pipeline.checkSpec(SPEC.replace('AC2:', 'AC1:')).join(' '), /AC1 appears twice/);
});

test('the design check: every criterion served by a route or page', () => {
  const ac = pipeline.criteriaOf(SPEC);
  assert.deepStrictEqual(pipeline.checkDesign(DESIGN, ac), []);
  assert.match(pipeline.checkDesign(DESIGN.replace('(AC2)', ''), ac).join(' '), /not served .*AC2/);
});

test('the plan check: valid JSON, every criterion exactly once, small slices', () => {
  const ac = pipeline.criteriaOf(SPEC);
  assert.deepStrictEqual(pipeline.checkPlan(PLAN, ac).problems, []);
  assert.match(pipeline.checkPlan('{', ac).problems.join(' '), /not valid JSON/);
  assert.match(pipeline.checkPlan(JSON.stringify({ slices: [{ id: 'S1', title: 'a', criteria: ['AC1'] }] }), ac).problems.join(' '), /no slice builds AC2/);
  assert.match(pipeline.checkPlan(JSON.stringify({ slices: [{ id: 'S1', title: 'a', criteria: ['AC1', 'AC2'] }, { id: 'S2', title: 'b', criteria: ['AC2'] }] }), ac).problems.join(' '), /more than one slice builds AC2/);
});

test('the whole path: spec, design, plan (one fix), then one gated step per slice with the earlier slices named', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-')));
  const dir = path.join(root, '.eccode', 'plan');
  const calls = [];
  let planWrites = 0;
  const runStep = async ({ task, label, gate }) => {
    calls.push({ label, task, gate: !!gate });
    if (label === 'spec') fs.writeFileSync(path.join(dir, 'spec.md'), SPEC);
    if (label === 'design') fs.writeFileSync(path.join(dir, 'design.md'), DESIGN);
    if (label.startsWith('plan')) fs.writeFileSync(path.join(dir, 'plan.json'), planWrites++ === 0 ? JSON.stringify({ slices: [{ id: 'S1', title: 'add', criteria: ['AC1'] }] }) : PLAN);
    if (label === 'review') fs.writeFileSync(path.join(dir, 'review.json'), JSON.stringify({ findings: [
      { id: 'R1', severity: 'high', category: 'bug', file: 'calc.js', line: 1, failing_case: 'sub(1, 2) returns 3', fix: 'subtract' },
      { id: 'R2', severity: 'low', category: 'quality', file: 'calc.js', failing_case: 'no JSDoc', fix: 'add it' },
    ] }));
    if (label === 'compare') fs.writeFileSync(path.join(dir, 'alternatives.md'), '## Compared with\n- mathjs\n## Gaps\n- no multiply\n## Suggested enhancements\n- multiply (high value, S)\n');
    return { stop: 'done', gate: gate ? { resolved: true, qaTests: 1 } : null };
  };
  const gates = [];
  const p = await pipeline.runPipeline({ root, brief: 'Build a calculator: add and sub.', runStep, makeSliceGate: (s) => { gates.push(s); return () => null; } });
  assert.strictEqual(p.stop, 'done');
  assert.deepStrictEqual(calls.map((c) => c.label), ['spec', 'design', 'plan', 'plan-fix1', 'slice-S1', 'slice-S2', 'verify', 'review', 'fix', 'compare']);
  assert.match(calls[3].task, /no slice builds AC2/, 'the fix step is told what failed');
  assert.match(calls[0].task, /Build a calculator/);
  assert.match(calls[4].task, /slice 1 of 2 now: S1 "add"/);
  assert.match(calls[5].task, /Already built: S1 "add"/);
  assert.ok(calls[4].gate && calls[5].gate, 'each slice ends at the gate');
  assert.deepStrictEqual(gates.map((g) => g.id), ['S1', 'S2', 'V-whole', 'V-review-fixes']);
  assert.match(gates[1].text, /AC2: sub\(a, b\) returns the difference/, 'the tester gets the slice\'s criteria in the spec\'s words');
  assert.match(gates[2].text, /whole product.*AC1.*AC2/, 'the whole product is tested before it is called done');
  // The review's serious findings are fixed under a gate that tests their failing cases; the low one is reported open.
  assert.match(calls[8].task, /R1 \[high, bug\] calc.js:1: sub\(1, 2\) returns 3/);
  assert.doesNotMatch(calls[8].task, /R2/);
  assert.match(gates[3].text, /R1: after the fix, sub\(1, 2\) returns 3 no longer happens/);
  assert.deepStrictEqual(p.verify.review, { ok: true, findings: 2, serious: 1, reason: null });
  const report = fs.readFileSync(path.join(dir, 'build-report.md'), 'utf8');
  for (const want of [/## Acceptance criteria/, /AC1 \(S1\): add\(a, b\) returns the sum — acceptance tests pass/, /## Whole-product verification/, /R1 \[high, bug\].*fix step: acceptance tests pass/, /R2 \[low, quality\].*open \(low\)/, /## Assumptions\n- numbers are finite/, /multiply \(high value, S\)/]) assert.match(report, want);
});

test('the review check: findings need a failing case, a severity and a fix; at most ten', () => {
  assert.deepStrictEqual(pipeline.checkReview('{"findings": []}'), { findings: [], problems: [] });
  assert.match(pipeline.checkReview('{"findings": [{"id": "R1", "severity": "urgent"}]}').problems.join(' '), /severity/);
  assert.match(pipeline.checkReview('nope').problems.join(' '), /not valid JSON/);
});

test('a planning step that cannot pass its check stops the item before any code is written', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-')));
  const labels = [];
  const p = await pipeline.runPipeline({ root, brief: 'b', runStep: async ({ label }) => { labels.push(label); return { stop: 'done' }; }, maxFixes: 1 });
  assert.strictEqual(p.stop, 'plan_failed');
  assert.match(p.reason, /spec: still failing/);
  assert.deepStrictEqual(labels, ['spec', 'spec-fix1']);
});

test('the harness runs PIPELINE end to end with a scripted model: one result line, the steps in it', { skip: !sandbox.bwrapWorks() }, () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-h-')));
  spawnSync('git', ['init', '-q'], { cwd: root });
  fs.writeFileSync(path.join(root, 'PROMPT.md'), 'Build a calculator module calc.js: add and sub.');
  const write = (f, text) => fake.bash(`mkdir -p .eccode/plan && cat > ${f} <<'EOF'\n${text}\nEOF`);
  const plan1 = JSON.stringify({ slices: [{ id: 'S1', title: 'add and sub', criteria: ['AC1', 'AC2'], files: ['calc.js'] }] });
  const test1 = "const test = require('node:test'); const assert = require('node:assert'); const c = require('../calc'); test('AC1 add sums', () => assert.strictEqual(c.add(2, 3), 5)); test('AC2 sub subtracts', () => assert.strictEqual(c.sub(5, 3), 2));";
  const script = path.join(root, '..', `${path.basename(root)}-script.json`);
  fs.writeFileSync(script, JSON.stringify([
    write('.eccode/plan/spec.md', SPEC), fake.say('DONE'),
    write('.eccode/plan/design.md', DESIGN), fake.say('DONE'),
    write('.eccode/plan/plan.json', plan1), fake.say('DONE'),
    // The slice: built, then the gate's tester writes its tests, the referee finds them valid.
    fake.bash("printf 'exports.add = (a, b) => a + b;\\nexports.sub = (a, b) => a - b;\\n' > calc.js"), fake.say('DONE'),
    fake.bash(`mkdir -p .eccode-qa && cat > .eccode-qa/calc.test.js <<'EOF'\n${test1}\nEOF`), fake.say('DONE'),
    fake.say('END'),
    // Verify the whole product: the builder checks, the tester writes a journey test, the referee finds it valid.
    fake.say('DONE: started it, tried AC1 and AC2, nothing to fix.'),
    fake.bash(`mkdir -p .eccode-qa && cat > .eccode-qa/journey.test.js <<'EOF'\n${test1.replace(/AC1 add sums/, 'journey add then sub').replace(/AC2 sub subtracts/, 'journey sub')}\nEOF`), fake.say('DONE'),
    fake.say('END'),
    // The review finds nothing; the comparison is written.
    write('.eccode/plan/review.json', '{"findings": []}'), fake.say('DONE'),
    write('.eccode/plan/alternatives.md', '## Compared with\n- mathjs\n## Gaps\n- no multiply\n## Suggested enhancements\n- multiply'), fake.say('DONE'),
  ]));
  const tx = fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-tx-'));
  const r = spawnSync(process.execPath, [HARNESS, '--fake', script, '--config', 'pipeline', '--transcript-dir', tx], { cwd: root, encoding: 'utf8', timeout: 120000 });
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  const line = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.strictEqual(line.harness.stop, 'done');
  assert.strictEqual(line.harness.pipeline.stop, 'done');
  assert.deepStrictEqual(line.harness.pipeline.steps.map((s) => s.label), ['spec', 'design', 'plan', 'slice-S1', 'verify', 'review', 'compare']);
  assert.strictEqual(line.harness.pipeline.verify.whole.gate.resolved, true);
  assert.match(fs.readFileSync(path.join(root, '.eccode', 'plan', 'build-report.md'), 'utf8'), /## Code review\n- no findings/);
  assert.deepStrictEqual(line.harness.pipeline.slices.map((s) => [s.id, s.stop, s.gate && s.gate.resolved]), [['S1', 'done', true]]);
  assert.strictEqual(line.harness.pipeline.criteria, 2);
  assert.strictEqual(line.harness.toolCalls, 6, "the builder steps' tool calls add up (the tester's are its own)");
  assert.match(fs.readFileSync(path.join(root, 'calc.js'), 'utf8'), /a \+ b/);
});

test('waves: the skeleton alone, then up to N slices at once, "after" respected', () => {
  const S = (id, after) => ({ id, title: id, criteria: [], after });
  assert.deepStrictEqual(pipeline.waves([S('S1'), S('S2'), S('S3'), S('S4'), S('S5', ['S2']), S('S6')], 3).map((w) => w.map((x) => x.id)), [['S1'], ['S2', 'S3', 'S4'], ['S5', 'S6']]);
  assert.deepStrictEqual(pipeline.waves([S('S1'), S('S2'), S('S3')], 1).map((w) => w.map((x) => x.id)), [['S1'], ['S2'], ['S3']]);
  // A slice never shares a wave with one that touches the same file.
  const F = (id, files, after) => ({ id, title: id, criteria: [], files, after });
  assert.deepStrictEqual(pipeline.waves([F('S1', ['app.js']), F('S2', ['db.js', 'products.js']), F('S3', ['products.js']), F('S4', ['auth.js']), F('S5', ['profile.js'], ['S4'])], 3).map((w) => w.map((x) => x.id)), [['S1'], ['S2', 'S4'], ['S3', 'S5']]);
});

test('the plan check: "after" names only earlier slices', () => {
  const ac = [{ id: 'AC1' }, { id: 'AC2' }];
  const bad = JSON.stringify({ slices: [{ id: 'S1', title: 'a', criteria: ['AC1'], after: ['S2'] }, { id: 'S2', title: 'b', criteria: ['AC2'], after: 'S1' }] });
  const problems = pipeline.checkPlan(bad, ac).problems.join(' | ');
  assert.match(problems, /S1 is after S2, which is not an earlier slice/);
  assert.match(problems, /S2: "after" must be an array/);
  assert.deepStrictEqual(pipeline.checkPlan(JSON.stringify({ slices: [{ id: 'S1', title: 'a', criteria: ['AC1'] }, { id: 'S2', title: 'b', criteria: ['AC2'], after: ['S1'] }] }), ac).problems, []);
  assert.match(pipeline.PLAN_TASK, /"after" lists the earlier slices a slice builds on/);
});

test('parallel engineers in their own copies, merged by the lead (a conflict resolved), one integration under the gate, the item left uncommitted', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-par-')));
  const g = (...a) => spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: root, encoding: 'utf8' });
  g('init', '-q');
  fs.writeFileSync(path.join(root, 'shared.txt'), 'routes:\n');
  g('add', '-A');
  g('commit', '-q', '-m', 'item: start');
  const start = g('rev-parse', 'HEAD').stdout.trim();
  const dir = path.join(root, '.eccode', 'plan');
  const spec4 = SPEC.replace('- AC2: sub(a, b) returns the difference', '- AC2: sub\n- AC3: mul\n- AC4: div');
  const design4 = DESIGN.replace('- calc.sub: difference (AC2)', '- sub (AC2)\n- mul (AC3)\n- div (AC4)');
  const plan4 = JSON.stringify({ slices: [{ id: 'S1', title: 'skeleton', criteria: ['AC1'] }, { id: 'S2', title: 'sub', criteria: ['AC2'] }, { id: 'S3', title: 'mul', criteria: ['AC3'] }, { id: 'S4', title: 'div', criteria: ['AC4'] }] });
  const roots = {};
  const tasks = {};
  let running = 0;
  let maxRunning = 0;
  const runStep = async ({ root: r = root, label, task, gate }) => {
    roots[label] = r;
    tasks[label] = task;
    running += 1;
    maxRunning = Math.max(maxRunning, running);
    await new Promise((res) => setTimeout(res, 30));
    if (label === 'spec') fs.writeFileSync(path.join(dir, 'spec.md'), spec4);
    if (label === 'design') fs.writeFileSync(path.join(dir, 'design.md'), design4);
    if (label === 'plan') fs.writeFileSync(path.join(dir, 'plan.json'), plan4);
    if (label === 'slice-S1') fs.writeFileSync(path.join(r, 'app.js'), 'skeleton\n');
    if (label === 'slice-S2') fs.writeFileSync(path.join(r, 'sub.js'), 'sub\n');
    // S3 and S4 both add a route on the same line of the shared file: a merge conflict.
    if (label === 'slice-S3') fs.writeFileSync(path.join(r, 'shared.txt'), 'routes:\nmul\n');
    if (label === 'slice-S4') fs.writeFileSync(path.join(r, 'shared.txt'), 'routes:\ndiv\n');
    if (label.startsWith('merge-')) {
      // The lead keeps both sides, as the merge task asks.
      fs.writeFileSync(path.join(r, 'shared.txt'), 'routes:\nmul\ndiv\n');
      spawnSync('git', ['add', '-A'], { cwd: r });
      spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--no-edit'], { cwd: r });
    }
    if (label === 'review') fs.writeFileSync(path.join(dir, 'review.json'), '{"findings": []}');
    if (label === 'compare') fs.writeFileSync(path.join(dir, 'alternatives.md'), '## Suggested enhancements\n- none\n');
    if (label.startsWith('slice-S') && label !== 'slice-S1') assert.match(task, /Other engineers are building other slices of this wave/);
    if (label.startsWith('integrate-')) assert.match(task, /make them one body/);
    running -= 1;
    return { stop: 'done', gate: gate ? { resolved: true, qaTests: 1 } : null };
  };
  const gates = [];
  const p = await pipeline.runPipeline({ root, brief: 'calc', runStep, makeSliceGate: (s) => { gates.push(s.id); return () => null; }, parallel: true, maxParallel: 3 });
  assert.strictEqual(p.stop, 'done');
  const labels = p.steps.map((s) => s.label);
  assert.deepStrictEqual(labels.slice(0, 4), ['spec', 'design', 'plan', 'slice-S1']);
  assert.deepStrictEqual(labels.slice(4, 7).sort(), ['slice-S2', 'slice-S3', 'slice-S4']);
  assert.ok(!labels.some((l) => l.startsWith('merge-')), 'two engineers adding a line each to one file: merged with both lines kept, without a model (A39)');
  assert.ok(labels.includes('integrate-W2'));
  assert.match(tasks['integrate-W2'], /S3 changed: shared\.txt/);
  assert.match(tasks['integrate-W2'], /Changed by more than one of them[^\n]*: shared\.txt\./);
  assert.match(tasks['integrate-W2'], /Merged automatically, line by line, both sides kept: shared\.txt\./);
  assert.ok(maxRunning >= 3, 'the three engineers worked at the same time');
  for (const l of ['slice-S2', 'slice-S3', 'slice-S4']) assert.notStrictEqual(roots[l], root, `${l} worked in its own copy`);
  assert.strictEqual(roots['slice-S1'], root);
  assert.deepStrictEqual(gates, ['S1', 'W2', 'V-whole'], 'one gate for the skeleton, one for the integrated wave, one for the whole product');
  assert.strictEqual(fs.readFileSync(path.join(root, 'shared.txt'), 'utf8'), 'routes:\nmul\ndiv\n');
  assert.ok(fs.existsSync(path.join(root, 'sub.js')) && fs.existsSync(path.join(root, 'app.js')));
  assert.strictEqual(g('rev-parse', 'HEAD').stdout.trim(), start, 'the item ends on its starting commit');
  assert.match(g('status', '--porcelain').stdout, /sub\.js/, 'with its whole change uncommitted, for whoever measures it');
  assert.ok(!fs.existsSync(`${root}-eccode-S2`), 'the copies are removed');
});

test('a plan that still fails its checks is replaced by one made by code from the spec: the build goes on', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-fb-')));
  const dir = path.join(root, '.eccode', 'plan');
  const labels = [];
  const tasks = {};
  const runStep = async ({ label, task }) => {
    labels.push(label);
    tasks[label] = task;
    if (label === 'spec') fs.writeFileSync(path.join(dir, 'spec.md'), SPEC);
    if (label === 'design') fs.writeFileSync(path.join(dir, 'design.md'), DESIGN);
    // Every attempt puts both criteria in one slice named wrongly.
    if (label.startsWith('plan')) fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify({ slices: [{ id: 'S1', title: 'all', criteria: ['AC1+AC2'] }] }));
    if (label === 'review') fs.writeFileSync(path.join(dir, 'review.json'), '{"findings": []}');
    if (label === 'compare') fs.writeFileSync(path.join(dir, 'alternatives.md'), '## Suggested enhancements\n- none\n');
    return { stop: 'done' };
  };
  const p = await pipeline.runPipeline({ root, brief: 'calc', runStep });
  assert.strictEqual(p.stop, 'done');
  assert.match(tasks.plan, /The spec has 2 criteria, so the plan needs at least 1 slices/);
  assert.deepStrictEqual(labels.slice(0, 6), ['spec', 'design', 'plan', 'plan-fix1', 'plan-fix2', 'slice-S1']);
  assert.ok(p.steps.some((x) => x.label === 'plan-fallback'));
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8')).slices.map((x) => x.criteria), [['AC1', 'AC2']]);
});

test('a run stopped in a parallel wave resumes there: finished steps are not run again, a stopped engineer keeps its copy, each engineer has its own port', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-resume-')));
  const g = (...a) => spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: root, encoding: 'utf8' });
  g('init', '-q');
  fs.writeFileSync(path.join(root, 'shared.txt'), 'routes:\n');
  g('add', '-A');
  g('commit', '-q', '-m', 'item: start');
  const start = g('rev-parse', 'HEAD').stdout.trim();
  const dir = path.join(root, '.eccode', 'plan');
  const spec4 = SPEC.replace('- AC2: sub(a, b) returns the difference', '- AC2: sub\n- AC3: mul\n- AC4: div');
  const design4 = DESIGN.replace('- calc.sub: difference (AC2)', '- sub (AC2)\n- mul (AC3)\n- div (AC4)');
  const plan4 = JSON.stringify({ slices: [{ id: 'S1', title: 'skeleton', criteria: ['AC1'] }, { id: 'S2', title: 'sub', criteria: ['AC2'] }, { id: 'S3', title: 'mul', criteria: ['AC3'] }, { id: 'S4', title: 'div', criteria: ['AC4'] }] });
  const work = ({ root: r = root, label }) => {
    if (label === 'spec') fs.writeFileSync(path.join(dir, 'spec.md'), spec4);
    if (label === 'design') fs.writeFileSync(path.join(dir, 'design.md'), design4);
    if (label === 'plan') fs.writeFileSync(path.join(dir, 'plan.json'), plan4);
    if (label === 'slice-S1') fs.writeFileSync(path.join(r, 'app.js'), 'skeleton\n');
    if (label === 'slice-S2') fs.writeFileSync(path.join(r, 'sub.js'), 'sub\n');
    if (label === 'slice-S3') fs.writeFileSync(path.join(r, 'shared.txt'), 'routes:\nmul\n');
    if (label === 'slice-S4') fs.writeFileSync(path.join(r, 'shared.txt'), 'routes:\ndiv\n');
    if (label.startsWith('merge-')) {
      fs.writeFileSync(path.join(r, 'shared.txt'), 'routes:\nmul\ndiv\n');
      spawnSync('git', ['add', '-A'], { cwd: r });
      spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--no-edit'], { cwd: r });
    }
    if (label === 'review') fs.writeFileSync(path.join(dir, 'review.json'), '{"findings": []}');
    if (label === 'compare') fs.writeFileSync(path.join(dir, 'alternatives.md'), '## Suggested enhancements\n- none\n');
  };
  // First run: S2 finishes; S4 has started (a partial file in its copy) when the machine stops during S3.
  const first = [];
  const tasks = {};
  const stopped = pipeline.runPipeline({
    root, brief: 'calc', parallel: true, maxParallel: 3, makeSliceGate: () => () => null,
    runStep: async (a) => {
      first.push(a.label);
      tasks[a.label] = a.task;
      if (a.label === 'slice-S4') { fs.writeFileSync(path.join(a.root, 'partial.txt'), 'half\n'); return new Promise(() => {}); }
      if (a.label === 'slice-S3') { await new Promise((res) => setTimeout(res, 50)); throw new Error('the machine restarted'); }
      work(a);
      return { stop: 'done', gate: a.gate ? { resolved: true, qaTests: 1 } : null };
    },
  });
  await assert.rejects(stopped, /restarted/);
  assert.match(tasks['slice-S2'], /use port 4100/);
  assert.match(tasks['slice-S3'], /use port 4110/);
  assert.match(tasks['slice-S4'], /use port 4120/);
  const saved = JSON.parse(fs.readFileSync(pipeline.stateFile(root), 'utf8'));
  assert.deepStrictEqual(saved.planDone, ['spec', 'design', 'plan']);
  assert.deepStrictEqual(Object.keys(saved.wave.built), ['S2']);

  // Second run on the same brief: it continues.
  const second = [];
  let sawPartial = false;
  const p = await pipeline.runPipeline({
    root, brief: 'calc', parallel: true, maxParallel: 3, makeSliceGate: () => () => null,
    runStep: async (a) => {
      second.push(a.label);
      if (a.label === 'slice-S4') sawPartial = fs.existsSync(path.join(a.root, 'partial.txt'));
      work(a);
      return { stop: 'done', gate: a.gate ? { resolved: true, qaTests: 1 } : null };
    },
  });
  assert.strictEqual(p.stop, 'done');
  assert.strictEqual(p.resumes, 1);
  for (const l of ['spec', 'design', 'plan', 'slice-S1', 'slice-S2']) assert.ok(!second.includes(l), `${l} is not run again`);
  assert.deepStrictEqual(second.filter((l) => l.startsWith('slice-')).sort(), ['slice-S3', 'slice-S4']);
  assert.ok(!second.includes('merge-S4') && second.includes('integrate-W2') && second.includes('verify'));
  assert.ok(sawPartial, 'the stopped engineer kept its work so far');
  assert.deepStrictEqual(p.slices.map((x) => x.id).sort(), ['S1', 'S2', 'S3', 'S4']);
  assert.strictEqual(fs.readFileSync(path.join(root, 'shared.txt'), 'utf8'), 'routes:\nmul\ndiv\n');
  assert.ok(fs.existsSync(path.join(root, 'sub.js')), 'the slice finished before the stop is merged');
  assert.strictEqual(g('rev-parse', 'HEAD').stdout.trim(), start, 'the item still ends on its starting commit');

  // A third start after the end runs nothing.
  const third = [];
  const again = await pipeline.runPipeline({ root, brief: 'calc', parallel: true, runStep: async (a) => { third.push(a.label); return { stop: 'done' }; } });
  assert.deepStrictEqual(third, []);
  assert.strictEqual(again.stop, 'done');
});

test('a run stopped by a spent budget in the review resumes at the review; a different brief starts afresh', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-resume2-')));
  spawnSync('git', ['init', '-q'], { cwd: root });
  const dir = path.join(root, '.eccode', 'plan');
  const work = ({ label }) => {
    if (label === 'spec') fs.writeFileSync(path.join(dir, 'spec.md'), SPEC);
    if (label === 'design') fs.writeFileSync(path.join(dir, 'design.md'), DESIGN);
    if (label === 'plan') fs.writeFileSync(path.join(dir, 'plan.json'), PLAN);
    if (label === 'review') fs.writeFileSync(path.join(dir, 'review.json'), JSON.stringify({ findings: [{ id: 'F1', severity: 'high', category: 'security', file: 'calc.js', failing_case: 'add("1", 2) returns "12"', fix: 'check the types' }] }));
    if (label === 'compare') fs.writeFileSync(path.join(dir, 'alternatives.md'), '## Suggested enhancements\n- none\n');
  };
  const first = await pipeline.runPipeline({ root, brief: 'calc', runStep: async (a) => (a.label === 'review' ? { stop: 'ceiling' } : (work(a), { stop: 'done' })) });
  assert.strictEqual(first.stop, 'ceiling', 'the spent budget stops the run at the review');
  const labels = [];
  const p = await pipeline.runPipeline({ root, brief: 'calc', runStep: async (a) => { labels.push(a.label); work(a); return { stop: 'done' }; } });
  assert.strictEqual(p.stop, 'done');
  assert.deepStrictEqual(labels, ['review', 'fix', 'compare']);
  const other = [];
  await pipeline.runPipeline({ root, brief: 'a different product', runStep: async (a) => { other.push(a.label); return { stop: 'done' }; }, maxFixes: 0 });
  assert.strictEqual(other[0], 'spec', 'another brief does not reuse the checkpoint');
});

test('a slice task carries the design, the slice\'s own criteria and a file map, not the brief or the whole spec', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-lean-')));
  spawnSync('git', ['init', '-q'], { cwd: root });
  fs.writeFileSync(path.join(root, 'calc.js'), 'exports.add = (a, b) => a + b;\n');
  fs.mkdirSync(path.join(root, 'node_modules', 'x'), { recursive: true });
  fs.writeFileSync(path.join(root, 'node_modules', 'x', 'index.js'), '');
  fs.writeFileSync(path.join(root, '.gitignore'), 'node_modules\n');
  const dir = path.join(root, '.eccode', 'plan');
  const tasks = {};
  const BRIEF = 'A UNIQUE BRIEF SENTENCE about a calculator with add and sub.';
  const runStep = async ({ label, task }) => {
    tasks[label] = task;
    if (label === 'spec') fs.writeFileSync(path.join(dir, 'spec.md'), SPEC);
    if (label === 'design') fs.writeFileSync(path.join(dir, 'design.md'), DESIGN);
    if (label === 'plan') fs.writeFileSync(path.join(dir, 'plan.json'), PLAN);
    if (label === 'review') fs.writeFileSync(path.join(dir, 'review.json'), '{"findings": []}');
    if (label === 'compare') fs.writeFileSync(path.join(dir, 'alternatives.md'), '## Suggested enhancements\n- none\n');
    return { stop: 'done' };
  };
  await pipeline.runPipeline({ root, brief: BRIEF, runStep });
  const t = tasks['slice-S2'];
  assert.match(t, /- AC2: sub\(a, b\) returns the difference/, 'its own criterion in the spec\'s words');
  assert.doesNotMatch(t, /AC1: /, 'not the other slices\' criteria');
  assert.doesNotMatch(t, /A UNIQUE BRIEF SENTENCE/, 'not the brief');
  assert.match(t, /## How it runs|## Stack/, 'the design');
  assert.match(t, /Files in the repository now \(lines\):\n {2}\.gitignore \(\d+\)\n {2}calc\.js \(2\)/);
  const map = /Files in the repository now \(lines\):\n([\s\S]*?)\n\n?Build slice/.exec(t)[1];
  assert.doesNotMatch(map, /node_modules|\.eccode|PROMPT/, 'no installed packages or plan files in the map');
  assert.match(fs.readFileSync(path.join(dir, 'brief.md'), 'utf8'), /A UNIQUE BRIEF SENTENCE/, 'the brief is kept on disk');
  assert.ok(t.length < tasks.spec.length + DESIGN.length + 900, 'a small task');
});

test('the running token count of an item adds every conversation running now to the finished ones', () => {
  const ledger = require('../lib/ledger');
  const running = new Map([['slice-S6', 300], ['slice-S8', 500]]);
  assert.strictEqual(ledger.runningTotal(1000, running), 1800);
  running.delete('slice-S6');
  assert.strictEqual(ledger.runningTotal(1300, running), 1800);
  assert.strictEqual(ledger.runningTotal(0, new Map()), 0);
});

test('the plan limits never ask for the impossible: more criteria than 12 slices of 6 hold means more slices (A36)', () => {
  const ac = Array.from({ length: 73 }, (_, i) => ({ id: `AC${i + 1}`, text: 't' }));
  assert.strictEqual(pipeline.maxSlicesFor(72), 12);
  assert.strictEqual(pipeline.maxSlicesFor(73), 13);
  assert.strictEqual(pipeline.maxSlicesFor(5), 12);
  assert.match(pipeline.planTask(73), /at most 6 criteria per slice and at most 13 slices/);
  assert.match(pipeline.planTask(40), /at most 12 slices/);
  const plan = (n) => JSON.stringify({ slices: Array.from({ length: n }, (_, i) => ({ id: `S${i + 1}`, title: 't', criteria: ac.slice(Math.floor(i * 73 / n), Math.floor((i + 1) * 73 / n)).map((a) => a.id), after: i ? [`S${i}`] : [] })) });
  assert.deepStrictEqual(pipeline.checkPlan(plan(13), ac).problems, []);
  assert.match(pipeline.checkPlan(plan(14), ac).problems.join(' '), /14 slices: at most 13/);
  assert.match(pipeline.checkPlan(plan(12), ac).problems.join(' '), /criteria: at most 6/);
  const fb = pipeline.fallbackPlan(ac);
  assert.deepStrictEqual(pipeline.checkPlan(JSON.stringify(fb), ac).problems, []);
});

test('a resumed run keeps a plan its own step wrote that now passes; a plan from another brief is written again (A36)', async () => {
  const mk = () => { const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-'))); return { root, dir: path.join(root, '.eccode', 'plan') }; };
  const { root, dir } = mk();
  const calls = [];
  let stopAtPlanFix = true;
  const runStep = async ({ label }) => {
    calls.push(label);
    if (label === 'spec') fs.writeFileSync(path.join(dir, 'spec.md'), SPEC);
    if (label === 'design') fs.writeFileSync(path.join(dir, 'design.md'), DESIGN);
    if (label === 'plan') fs.writeFileSync(path.join(dir, 'plan.json'), PLAN);
    if (label === 'plan-fix1' && stopAtPlanFix) return { stop: 'cancelled' };
    return { stop: 'done', gate: null };
  };
  // First run: the plan is good but the run is stopped right after the plan step (simulated by a state edit).
  const first = await pipeline.runPipeline({ root, brief: 'calc', runStep, makeSliceGate: () => () => null });
  assert.strictEqual(first.stop, 'done');
  const sf = pipeline.stateFile(root);
  const st = JSON.parse(fs.readFileSync(sf, 'utf8'));
  fs.writeFileSync(sf, JSON.stringify({ ...st, planDone: ['spec', 'design'], steps: st.steps.filter((x) => ['spec', 'design', 'plan'].includes(x.label)), slices: [], done: [], wavesDone: 0, wave: null, verifyDone: [], verify: null }));
  calls.length = 0;
  const logs = [];
  await pipeline.runPipeline({ root, brief: 'calc', runStep, makeSliceGate: () => () => null, log: (e) => logs.push(e) });
  assert.ok(!calls.includes('plan') && !calls.includes('plan-fix1'), `the plan is not written again: ${calls.join(',')}`);
  assert.ok(logs.some((e) => e.type === 'plan_check' && e.step === 'plan' && e.kept), 'the kept plan is logged');
  // Another brief in the same workspace: nothing is kept.
  calls.length = 0;
  await pipeline.runPipeline({ root, brief: 'another brief', runStep, makeSliceGate: () => () => null });
  assert.deepStrictEqual(calls.slice(0, 3), ['spec', 'design', 'plan']);
});

test('a conflict that cannot be merged by keeping both sides still goes to the lead; unionMerge leaves the tree as it was (A39)', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-union-')));
  const g = (...a) => spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: root, encoding: 'utf8' });
  g('init', '-q');
  fs.writeFileSync(path.join(root, 'conf.js'), 'const port = 1;\nmodule.exports = port;\n');
  fs.writeFileSync(path.join(root, 'style.css'), 'body { margin: 0 }\n');
  g('add', '-A'); g('commit', '-q', '-m', 'base');
  const main = g('rev-parse', '--abbrev-ref', 'HEAD').stdout.trim();
  // Two branches change the same line of a JavaScript file (both kept would declare it twice)
  // and both append a rule to the stylesheet (both kept is right).
  g('checkout', '-q', '-b', 'a');
  fs.writeFileSync(path.join(root, 'conf.js'), 'const port = 2;\nmodule.exports = port;\n');
  fs.appendFileSync(path.join(root, 'style.css'), '.a { color: red }\n');
  g('commit', '-q', '-am', 'a');
  g('checkout', '-q', main);
  g('checkout', '-q', '-b', 'b');
  fs.appendFileSync(path.join(root, 'style.css'), '.b { color: blue }\n');
  g('commit', '-q', '-am', 'b css');
  g('checkout', '-q', '-b', 'c');
  fs.writeFileSync(path.join(root, 'conf.js'), 'const port = 3;\nmodule.exports = port;\n');
  g('commit', '-q', '-am', 'c js');
  // On b (css only): merging a conflicts in style.css alone; both rules are kept.
  g('checkout', '-q', 'b');
  assert.notStrictEqual(g('merge', '-q', '--no-edit', 'a').status, 0);
  g('merge', '--abort');
  assert.deepStrictEqual(pipeline.unionMerge(root, 'a', ['style.css']), ['style.css']);
  const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
  assert.ok(css.includes('.a { color: red }') && css.includes('.b { color: blue }') && !/<<<<|>>>>/.test(css), css);
  assert.strictEqual(g('status', '--porcelain').stdout, '');
  assert.ok(!fs.existsSync(path.join(root, '.git', 'info', 'attributes')) || !/merge=union/.test(fs.readFileSync(path.join(root, '.git', 'info', 'attributes'), 'utf8')), 'the attribute is not left behind');
  // On c (js changed too): the JavaScript would not parse with both lines, so nothing is merged.
  g('checkout', '-q', 'c');
  const head = g('rev-parse', 'HEAD').stdout.trim();
  assert.strictEqual(pipeline.unionMerge(root, 'a', ['conf.js', 'style.css']), null);
  assert.strictEqual(g('rev-parse', 'HEAD').stdout.trim(), head);
  assert.strictEqual(g('status', '--porcelain').stdout, '', 'the tree is as it was before the merge');
  assert.strictEqual(pipeline.unionMerge(root, 'a', ['package-lock.json']), null, 'never for a lockfile');
});

test('the review writes as it goes, and a review cut by its budget still counts for what it wrote (A39)', async () => {
  assert.match(pipeline.REVIEW_TASK, /First call: write \.eccode\/plan\/review\.json with \{"findings": \[\]\}/);
  assert.match(pipeline.REVIEW_TASK, /write it into the report at once/);
  assert.match(pipeline.reviewTask('  a.js (10)'), /Files in the repository \(lines\):\n  a\.js \(10\)/);
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-review-')));
  const dir = path.join(root, '.eccode', 'plan');
  const calls = [];
  const runStep = async ({ label, gate }) => {
    calls.push(label);
    if (label === 'spec') fs.writeFileSync(path.join(dir, 'spec.md'), SPEC);
    if (label === 'design') fs.writeFileSync(path.join(dir, 'design.md'), DESIGN);
    if (label === 'plan') fs.writeFileSync(path.join(dir, 'plan.json'), PLAN);
    if (label === 'review') {
      // One finding written down, then the budget of tool calls ran out.
      fs.writeFileSync(path.join(dir, 'review.json'), JSON.stringify({ findings: [{ id: 'R1', severity: 'high', category: 'bug', file: 'calc.js', line: 1, failing_case: 'sub(1, 2) returns 3', fix: 'subtract' }] }));
      return { stop: 'budget_calls' };
    }
    if (label === 'compare') fs.writeFileSync(path.join(dir, 'alternatives.md'), '## Suggested enhancements\n- none\n');
    return { stop: 'done', gate: gate ? { resolved: true, qaTests: 1 } : null };
  };
  const p = await pipeline.runPipeline({ root, brief: 'calc', runStep, makeSliceGate: () => () => null });
  assert.strictEqual(p.verify.review.ok, true);
  assert.strictEqual(p.verify.review.findings, 1);
  assert.ok(calls.includes('fix'), 'the finding it wrote down is fixed');
});

test('a slice is told how to read: long files not whole, the stylesheet appended to, no re-read after an edit (A39)', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-map-')));
  spawnSync('git', ['init', '-q'], { cwd: root });
  fs.writeFileSync(path.join(root, 'small.js'), 'a\n'.repeat(20));
  fs.writeFileSync(path.join(root, 'style.css'), 'a {}\n'.repeat(900));
  const map = pipeline.repoMap(root);
  assert.match(map, /small\.js \(21\)/);
  assert.match(map, /style\.css \(901: long, do not read it whole\)/);
  const t = pipeline.SLICE_TASK({ design: 'D', slice: { id: 'S2', title: 't', criteria: ['AC1'], files: [] }, index: 1, total: 2, done: [], files: map });
  assert.match(t, /a file of up to 300 lines whole, in one command \(cat\)/);
  assert.match(t, /appending at its end without reading it/);
  assert.match(t, /do not read the file again to check it/);
  assert.match(pipeline.SYSTEM('/r'), /\/tmp\/with-app '<start command>' '<check commands>'/);
});

test('slices only: with no gates and no Verify stage the pipeline is spec, design, plan and the slices, then the report (A40)', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-slices-')));
  const dir = path.join(root, '.eccode', 'plan');
  const calls = [];
  const runStep = async ({ label, gate }) => {
    calls.push({ label, gate: !!gate });
    if (label === 'spec') fs.writeFileSync(path.join(dir, 'spec.md'), SPEC);
    if (label === 'design') fs.writeFileSync(path.join(dir, 'design.md'), DESIGN);
    if (label === 'plan') fs.writeFileSync(path.join(dir, 'plan.json'), PLAN);
    return { stop: 'done', gate: null };
  };
  const p = await pipeline.runPipeline({ root, brief: 'calc', runStep, makeSliceGate: null, verifySteps: false });
  assert.strictEqual(p.stop, 'done');
  assert.deepStrictEqual(calls.map((c) => c.label), ['spec', 'design', 'plan', 'slice-S1', 'slice-S2']);
  assert.ok(calls.every((c) => !c.gate));
  assert.match(fs.readFileSync(path.join(dir, 'build-report.md'), 'utf8'), /## Whole-product verification\n- not run/);
  // A second start runs nothing more.
  calls.length = 0;
  await pipeline.runPipeline({ root, brief: 'calc', runStep, makeSliceGate: null, verifySteps: false });
  assert.deepStrictEqual(calls, []);
});

test('smoke gates: every slice is told to write its browser check and is built under the harness\'s own gate (A42)', async () => {
  const smoke = require('../lib/smoke');
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-smoke-')));
  const dir = path.join(root, '.eccode', 'plan');
  const calls = [];
  const runStep = async ({ label, gate, task }) => {
    calls.push({ label, gate, task });
    if (label === 'spec') fs.writeFileSync(path.join(dir, 'spec.md'), SPEC);
    if (label === 'design') fs.writeFileSync(path.join(dir, 'design.md'), DESIGN);
    if (label === 'plan') fs.writeFileSync(path.join(dir, 'plan.json'), PLAN);
    return { stop: 'done', gate: null };
  };
  const p = await pipeline.runPipeline({ root, brief: 'calc', runStep, verifySteps: false, sliceNote: smoke.SMOKE_NOTE, gateEachSlice: true, makeSliceGate: ({ id }) => smoke.makeSmokeGate({ id, slice: !/^(W\d+|V-)/.test(id) }) });
  assert.strictEqual(p.stop, 'done');
  const s2 = calls.find((c) => c.label === 'slice-S2');
  assert.match(s2.task, /Browser check\..*\.eccode\/smoke\/S2\.js/s);
  assert.match(s2.task, /TWICE/);
  assert.strictEqual(s2.gate.needsShell, true, 'the harness gives this gate the step\'s own directory and shell');
  assert.ok(!/Browser check/.test(calls.find((c) => c.label === 'plan').task));
});

test('the harness with --gates smoke: a slice that changed a page is sent back for its browser check, then the harness runs it', { skip: !sandbox.bwrapWorks() }, () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-hs-')));
  spawnSync('git', ['init', '-q'], { cwd: root });
  fs.writeFileSync(path.join(root, 'PROMPT.md'), 'Build a calculator page.');
  const write = (f, text) => fake.bash(`mkdir -p $(dirname ${f}) && cat > ${f} <<'EOF'\n${text}\nEOF`);
  const plan1 = JSON.stringify({ slices: [{ id: 'S1', title: 'add and sub', criteria: ['AC1', 'AC2'], files: ['public/index.html'] }] });
  const script = path.join(root, '..', `${path.basename(root)}-script.json`);
  fs.writeFileSync(script, JSON.stringify([
    write('.eccode/plan/spec.md', SPEC), fake.say('DONE'),
    write('.eccode/plan/design.md', DESIGN), fake.say('DONE'),
    write('.eccode/plan/plan.json', plan1), fake.say('DONE'),
    write('public/index.html', '<button>add</button>'), fake.say('DONE'),
    // Refused: no browser check. It writes one (here a stand-in that needs no browser) and says DONE again.
    write('.eccode/smoke/S1.js', "// start: node -e \"require('http').createServer((q, s) => s.end('ok')).listen(process.env.PORT)\"\nif (!process.env.URL) process.exit(1);\nconsole.log('ok');"), fake.say('DONE'),
  ]));
  const tx = fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-tx-'));
  const r = spawnSync(process.execPath, [HARNESS, '--fake', script, '--config', 'pipeline', '--gates', 'smoke', '--verify', 'none', '--parallel', '1', '--transcript-dir', tx], { cwd: root, encoding: 'utf8', timeout: 120000 });
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  const line = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.strictEqual(line.harness.stop, 'done');
  const s1 = line.harness.pipeline.slices.find((s) => s.id === 'S1');
  assert.strictEqual(s1.gate.kind, 'smoke');
  assert.strictEqual(s1.gate.rounds, 1, 'refused once, for the missing check');
  assert.deepStrictEqual(s1.gate.ran, ['S1']);
  assert.deepStrictEqual(s1.gate.failed, []);
});

test('harness: --gates kit gives the slice the kit note, and --context-window reaches the loop', () => {
  const smoke = require('../lib/smoke');
  const note = smoke.KIT_NOTE('S4');
  assert.match(note, /\.eccode\/smoke\/S4\.js/);
  assert.match(note, /\/tmp\/smoke-kit\.js/);
  assert.match(note, /\/tmp\/smoke-run \.eccode\/smoke\/S4\.js/);
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'bin', 'harness.js'), 'utf8');
  assert.match(src, /contextWindow: Number\(o\['context-window'\] \|\| 0\)/);
  assert.match(src, /o\.gates === 'kit' \? smoke\.KIT_NOTE/);
});

test('--batch on appends the batching note to a step\'s system text; off leaves it unchanged (PROTOCOL A50)', () => {
  const p = require('../lib/pipeline');
  const sys = p.SYSTEM('/w');
  assert.strictEqual(p.withBatch(sys, undefined), sys);
  assert.strictEqual(p.withBatch(sys, 'off'), sys);
  assert.strictEqual(p.withBatch(sys, 'on'), `${sys}\n${p.BATCH_NOTE}`);
  assert.match(p.BATCH_NOTE, /several tool calls/);
  assert.doesNotMatch(p.BATCH_NOTE, /\.[a-z]+-[a-z]+|product|order/i); // names nothing of the benchmark
});

test('A53: a plan step cut off after writing a valid file keeps it; a spent item fuse stops the run and the slice is built again on resume', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-a53-')));
  const dir = path.join(root, '.eccode', 'plan');
  const calls = [];
  let fuse = true;
  const runStep = async ({ label }) => {
    calls.push(label);
    if (label === 'spec') fs.writeFileSync(path.join(dir, 'spec.md'), SPEC);
    if (label === 'design') fs.writeFileSync(path.join(dir, 'design.md'), DESIGN);
    if (label === 'plan') { fs.writeFileSync(path.join(dir, 'plan.json'), PLAN); return { stop: 'truncated' }; }
    if (label === 'slice-S2' && fuse) return { stop: 'fuse_time' };
    return { stop: 'done', gate: null };
  };
  const p = await pipeline.runPipeline({ root, brief: 'calc', runStep, makeSliceGate: null, verifySteps: false });
  assert.strictEqual(p.stop, 'fuse_time');
  assert.deepStrictEqual(calls, ['spec', 'design', 'plan', 'slice-S1', 'slice-S2'], 'the plan it wrote is kept, not replaced or fixed');
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8')), JSON.parse(PLAN));
  calls.length = 0;
  fuse = false;
  const q = await pipeline.runPipeline({ root, brief: 'calc', runStep, makeSliceGate: null, verifySteps: false });
  assert.strictEqual(q.stop, 'done');
  assert.deepStrictEqual(calls, ['slice-S2'], 'only the slice the fuse stopped is built again');
});

test('A53: the report reads a browser-check gate as such and names a step that did not end with DONE', () => {
  const plan = { slices: [{ id: 'S1', title: 'a', criteria: ['AC1'] }, { id: 'S2', title: 'b', criteria: ['AC2'] }] };
  const slices = [{ id: 'S1', stop: 'done', gate: { kind: 'smoke', resolved: true, ran: ['S1'], failed: [] } }, { id: 'S2', stop: 'quit', gate: { kind: 'smoke', resolved: false, ran: ['S1', 'S2'], failed: ['S2'] } }];
  const r = pipeline.report({ spec: SPEC, ac: [{ id: 'AC1', text: 'add' }, { id: 'AC2', text: 'sub' }], plan, slices, verify: {}, findings: [], alternatives: '' });
  assert.match(r, /AC1 \(S1\): add — browser checks pass \(S1\)/);
  assert.match(r, /AC2 \(S2\): sub — browser checks still failing: S2 \(step ended: quit\)/);
  assert.doesNotMatch(r, /undefined/);
});

test('A53 frozen: a check step before each slice, once; a fresh fix step only when the slice\'s gate is left failing', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-frozen-')));
  const dir = path.join(root, '.eccode', 'plan');
  const calls = [];
  const runStep = async ({ label, gate, fix }) => {
    calls.push(fix ? `${label}(${fix})` : label);
    if (label === 'spec') fs.writeFileSync(path.join(dir, 'spec.md'), SPEC);
    if (label === 'design') fs.writeFileSync(path.join(dir, 'design.md'), DESIGN);
    if (label === 'plan') fs.writeFileSync(path.join(dir, 'plan.json'), PLAN);
    if (label === 'slice-S2') return { stop: 'done', finalText: 'DONE. CHECK DISPUTE: it wants a page the spec has not', gate: { kind: 'smoke', resolved: false, failed: ['S2'], output: 'expected .x' } };
    if (label === 'checkfix-S2') return { stop: 'done', gate: { kind: 'smoke', resolved: true, ran: ['S1', 'S2'], failed: [] } };
    return { stop: 'done', gate: label.startsWith('slice') ? { kind: 'smoke', resolved: true, ran: ['S1'], failed: [] } : null };
  };
  const tasks = [];
  const checkFirst = { task: (a) => { tasks.push(a.slice.id); return 'write the check'; }, gate: () => null, fixTask: (a) => { tasks.push(`fix:${a.failed.join(',')}:${/CHECK DISPUTE/.test(a.said)}`); return 'fix'; } };
  const p = await pipeline.runPipeline({ root, brief: 'calc', runStep, makeSliceGate: ({ rounds }) => ({ rounds }), verifySteps: false, gateEachSlice: true, checkFirst });
  assert.strictEqual(p.stop, 'done');
  assert.deepStrictEqual(calls, ['spec', 'design', 'plan', 'check-S1', 'slice-S1', 'check-S2', 'slice-S2', 'checkfix-S2(S2)']);
  assert.deepStrictEqual(tasks, ['S1', 'S2', 'fix:S2:true']);
  const s2 = p.slices.find((x) => x.id === 'S2');
  assert.strictEqual(s2.gate.resolved, true);
  assert.deepStrictEqual(s2.gate.before, ['S2']);
});

test('A53 the harness with --gates frozen: the check is written first and fails before; the builder cannot weaken it; the gate runs it', { skip: !sandbox.bwrapWorks() }, () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-fz-')));
  spawnSync('git', ['init', '-q'], { cwd: root });
  fs.writeFileSync(path.join(root, 'PROMPT.md'), 'Build a calculator page.');
  const write = (f, text) => fake.bash(`mkdir -p $(dirname ${f}) && cat > ${f} <<'EOF'\n${text}\nEOF`);
  const plan1 = JSON.stringify({ slices: [{ id: 'S1', title: 'add and sub', criteria: ['AC1', 'AC2'], files: ['public/index.html'] }] });
  const check = "// start: node -e \"require('http').createServer((q, s) => s.end('ok')).listen(process.env.PORT)\"\nif (!require('fs').existsSync('public/index.html')) { console.log('expected public/index.html'); process.exit(1); }\nconsole.log('ok');";
  const script = path.join(root, '..', `${path.basename(root)}-script.json`);
  fs.writeFileSync(script, JSON.stringify([
    write('.eccode/plan/spec.md', SPEC), fake.say('DONE'),
    write('.eccode/plan/design.md', DESIGN), fake.say('DONE'),
    write('.eccode/plan/plan.json', plan1), fake.say('DONE'),
    write('.eccode/smoke/S1.js', check), fake.say('DONE'),
    write('.eccode/smoke/S1.js', "// start: true\nconsole.log('weakened')"),
    write('public/index.html', '<button>add</button>'), fake.say('DONE'),
  ]));
  const tx = fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-tx-'));
  const r = spawnSync(process.execPath, [HARNESS, '--fake', script, '--config', 'pipeline', '--gates', 'frozen', '--verify', 'none', '--parallel', '1', '--transcript-dir', tx], { cwd: root, encoding: 'utf8', timeout: 120000 });
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  const line = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.strictEqual(line.harness.stop, 'done');
  const s1 = line.harness.pipeline.slices.find((s) => s.id === 'S1');
  assert.strictEqual(s1.gate.kind, 'smoke');
  assert.deepStrictEqual(s1.gate.ran, ['S1']);
  assert.deepStrictEqual(s1.gate.failed, []);
  assert.strictEqual(fs.readFileSync(path.join(root, '.eccode/smoke/S1.js'), 'utf8').trim(), check, 'the weakened check was undone');
  const steps = line.harness.pipeline.steps.map((s) => s.label);
  assert.deepStrictEqual(steps.slice(-2), ['check-S1', 'slice-S1']);
  const t = fs.readdirSync(tx).map((f) => fs.readFileSync(path.join(tx, f), 'utf8')).join('\n');
  assert.match(t, /"failsBefore":true/);
  assert.match(t, /frozenUndone/);
});

test('A55 the harness with --gates frozen --check-format json: a JSON check written first, run by the fixed runner, frozen', { skip: !sandbox.bwrapWorks(), timeout: 180000 }, (t) => {
  const pw = spawnSync(process.execPath, ['-e', "require('playwright').chromium.launch().then((b) => b.close())"], { encoding: 'utf8', timeout: 60000 });
  if (pw.status !== 0) { t.skip('playwright and its browser are not on this machine'); return; }
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-fzj-')));
  spawnSync('git', ['init', '-q'], { cwd: root });
  fs.writeFileSync(path.join(root, 'PROMPT.md'), 'Build a calculator page.');
  const write = (f, text) => fake.bash(`mkdir -p $(dirname ${f}) && cat > ${f} <<'EOF'\n${text}\nEOF`);
  const plan1 = JSON.stringify({ slices: [{ id: 'S1', title: 'add and sub', criteria: ['AC1', 'AC2'], files: ['public/index.html'] }] });
  const server = "node -e \\\"const fs=require('fs');require('http').createServer((q,s)=>{s.setHeader('content-type','text/html');s.end(fs.existsSync('public/index.html')?fs.readFileSync('public/index.html'):'none')}).listen(process.env.PORT)\\\"";
  const check = `{"start": "${server}", "flows": [{"name": "the buttons", "criteria": ["AC1", "AC2"], "steps": [{"goto": "/"}, {"expectVisible": "button.add"}]}]}`;
  const script = path.join(root, '..', `${path.basename(root)}-script.json`);
  fs.writeFileSync(script, JSON.stringify([
    write('.eccode/plan/spec.md', SPEC), fake.say('DONE'),
    write('.eccode/plan/design.md', DESIGN), fake.say('DONE'),
    write('.eccode/plan/plan.json', plan1), fake.say('DONE'),
    write('.eccode/smoke/S1.json', check), fake.say('DONE'),
    write('.eccode/smoke/S1.json', '{"start": "true", "flows": []}'),
    write('public/index.html', '<button class="add">add</button>'), fake.say('DONE'),
  ]));
  const tx = fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-tx-'));
  const r = spawnSync(process.execPath, [HARNESS, '--fake', script, '--config', 'pipeline', '--gates', 'frozen', '--check-format', 'json', '--verify', 'none', '--parallel', '1', '--transcript-dir', tx], { cwd: root, encoding: 'utf8', timeout: 170000 });
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  const line = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.strictEqual(line.harness.stop, 'done');
  const s1 = line.harness.pipeline.slices.find((s) => s.id === 'S1');
  assert.deepStrictEqual(s1.gate.ran, ['S1']);
  assert.deepStrictEqual(s1.gate.failed, []);
  assert.strictEqual(fs.readFileSync(path.join(root, '.eccode/smoke/S1.json'), 'utf8').trim(), check, 'the weakened check was undone');
  const tr = fs.readdirSync(tx).map((f) => fs.readFileSync(path.join(tx, f), 'utf8')).join('\n');
  assert.match(tr, /"failsBefore":true,"round":0,"flows":1,"steps":2/);
  assert.match(tr, /frozenUndone/);
});

test('A57 the harness with --check-time plan: the checks of all slices are written once, from the plan only, then used slice by slice', { skip: !sandbox.bwrapWorks(), timeout: 240000 }, (t) => {
  const pw = spawnSync(process.execPath, ['-e', "require('playwright').chromium.launch().then((b) => b.close())"], { encoding: 'utf8', timeout: 60000 });
  if (pw.status !== 0) { t.skip('playwright and its browser are not on this machine'); return; }
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-pc-')));
  spawnSync('git', ['init', '-q'], { cwd: root });
  fs.writeFileSync(path.join(root, 'PROMPT.md'), 'Build a calculator page.');
  const write = (f, text) => fake.bash(`mkdir -p $(dirname ${f}) && cat > ${f} <<'EOF'\n${text}\nEOF`);
  const server = "node -e \\\"const fs=require('fs');require('http').createServer((q,s)=>{s.setHeader('content-type','text/html');s.end(fs.existsSync('public/index.html')?fs.readFileSync('public/index.html'):'none')}).listen(process.env.PORT)\\\"";
  const c1 = `{"start": "${server}", "flows": [{"name": "add", "criteria": ["AC1"], "steps": [{"goto": "/"}, {"expectVisible": "button.add"}]}]}`;
  const c2 = `{"start": "${server}", "flows": [{"name": "sub", "criteria": ["AC2"], "steps": [{"goto": "/"}, {"expectVisible": "button.sub"}]}]}`;
  const script = path.join(root, '..', `${path.basename(root)}-script.json`);
  fs.writeFileSync(script, JSON.stringify([
    write('.eccode/plan/spec.md', SPEC), fake.say('DONE'),
    write('.eccode/plan/design.md', DESIGN), fake.say('DONE'),
    write('.eccode/plan/plan.json', PLAN), fake.say('DONE'),
    // The plan-time step: an invented name first (refused), then both checks right. It sees no code.
    fake.bash('ls; test ! -e public && echo NO-CODE-HERE'),
    write('.eccode/smoke/S1.json', c1.replace('button.add', 'button.plus')), write('.eccode/smoke/S2.json', c2), fake.say('DONE'),
    write('.eccode/smoke/S1.json', c1), fake.say('DONE'),
    // S1 and S2 are built; no check step of their own runs.
    write('public/index.html', '<button class="add">add</button>'), fake.say('DONE'),
    write('public/index.html', '<button class="add">add</button><button class="sub">sub</button>'), fake.say('DONE'),
  ]));
  // The app exists before the build in this test (to show the plan step cannot see it).
  fs.mkdirSync(path.join(root, 'public'));
  fs.writeFileSync(path.join(root, 'public', 'old.html'), 'old');
  const tx = fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-tx-'));
  const r = spawnSync(process.execPath, [HARNESS, '--fake', script, '--config', 'pipeline', '--gates', 'frozen', '--check-format', 'json', '--check-time', 'plan', '--plan-check-group', '2', '--plan-check-effort', 'low', '--pack', 'on', '--verify', 'none', '--parallel', '1', '--transcript-dir', tx], { cwd: root, encoding: 'utf8', timeout: 230000 });
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  const line = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.strictEqual(line.harness.stop, 'done');
  const labels = line.harness.pipeline.steps.map((s) => s.label);
  assert.ok(labels.includes('checks-S1'), labels.join(' '));
  assert.ok(!labels.includes('check-S1') && !labels.includes('check-S2'), labels.join(' '));
  const s2 = line.harness.pipeline.slices.find((s) => s.id === 'S2');
  assert.deepStrictEqual(s2.gate.ran, ['S1', 'S2']);
  assert.deepStrictEqual(s2.gate.failed, []);
  const s1 = line.harness.pipeline.slices.find((s) => s.id === 'S1');
  assert.deepStrictEqual(s1.gate.ran, ['S1'], 'the gate of S1 does not run the check of S2, which is not built yet');
  const tr = fs.readdirSync(tx).map((f) => fs.readFileSync(path.join(tx, f), 'utf8')).join('\n');
  assert.match(tr, /NO-CODE-HERE/);
  assert.match(tr, /"type":"plancheck_gate","ids":\["S1","S2"\],"round":0,[^\n]*neither in spec\.md nor in design\.md: \.plus/);
  assert.match(tr, /"type":"plan_checks","label":"checks-S1","ids":\["S1","S2"\],"valid":\["S1","S2"\]/);
  assert.match(tr, /"type":"plan_check_used","id":"S2"/);
  // --pack on: the slice step starts with its check and its files read for it.
  assert.match(tr, /The harness has read these files for you[^"]*=== \.eccode\/smoke\/S2\.json/);
  assert.match(tr, /New files \(they do not exist yet\): calc\.js\./, 'the planned file calc.js is named as new');
});

test('A57 the plan-time check gate: a missing file, a bad step and an uncovered criterion are refused together; valid ones are listed', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plangate-'));
  fs.mkdirSync(path.join(root, '.eccode/plan'), { recursive: true });
  fs.writeFileSync(path.join(root, '.eccode/plan/design.md'), 'a .add button and a .sub button');
  fs.mkdirSync(path.join(root, '.eccode/smoke'), { recursive: true });
  fs.writeFileSync(path.join(root, '.eccode/smoke/S1.json'), JSON.stringify({ start: 'x', flows: [{ name: 'a', criteria: ['AC1'], steps: [{ goto: '/' }, { expectVisible: '.add' }] }] }));
  fs.writeFileSync(path.join(root, '.eccode/smoke/S2.json'), JSON.stringify({ start: 'x', flows: [{ name: 'b', criteria: ['AC2'], steps: [{ clik: '.sub' }] }] }));
  const smoke = require('../lib/smoke');
  const g = smoke.makePlanChecksGate({ items: [{ id: 'S1', criteria: ['AC1', 'AC9'] }, { id: 'S2', criteria: ['AC2'] }, { id: 'S3', criteria: ['AC3'] }] })({ root });
  const r = await g('DONE');
  assert.match(r.message, /S1: AC9 is in no flow/);
  assert.match(r.message, /S2: flow 1 "b" step 1: exactly one of/);
  assert.match(r.message, /S3: there is no \.eccode\/smoke\/S3\.json/);
  assert.deepStrictEqual(r.report.valid, ['S1']);
});

test('Phase 2 packFiles: short files whole, a long file by its head, new files named, a total limit', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-'));
  fs.writeFileSync(path.join(root, 'a.js'), 'const a = 1\n');
  fs.writeFileSync(path.join(root, 'long.js'), Array.from({ length: 400 }, (_, i) => `line ${i}`).join('\n'));
  fs.writeFileSync(path.join(root, 'big.css'), 'x'.repeat(3000));
  const t = pipeline.packFiles(root, ['a.js', 'long.js', 'new.pug', 'a.js', 'big.css'], { maxChars: 2000 });
  assert.match(t, /=== a\.js \(2 lines\) ===\nconst a = 1/);
  assert.match(t, /=== long\.js \(400 lines\) ===\nline 0\n[\s\S]*line 59\n\.\.\. \(340 more lines/);
  assert.doesNotMatch(t, /line 60\n/);
  assert.match(t, /=== big\.css \(1 lines\): not included, the limit is reached/);
  assert.match(t, /New files \(they do not exist yet\): new\.pug\./);
  assert.strictEqual((t.match(/=== a\.js/g) || []).length, 1, 'a file named twice is given once');
  assert.strictEqual(pipeline.packFiles(root, []), '');
});

test('ROADMAP v3 final verification: a regression left by a slice is caught on the finished product, fixed by one step, and checked again', { skip: !sandbox.bwrapWorks(), timeout: 300000 }, (t) => {
  const pw = spawnSync(process.execPath, ['-e', "require('playwright').chromium.launch().then((b) => b.close())"], { encoding: 'utf8', timeout: 60000 });
  if (pw.status !== 0) { t.skip('playwright and its browser are not on this machine'); return; }
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-final-')));
  spawnSync('git', ['init', '-q'], { cwd: root });
  fs.writeFileSync(path.join(root, 'PROMPT.md'), 'Build a calculator page.');
  const write = (f, text) => fake.bash(`mkdir -p $(dirname ${f}) && cat > ${f} <<'EOF'\n${text}\nEOF`);
  const server = "node -e \\\"const fs=require('fs');require('http').createServer((q,s)=>{s.setHeader('content-type','text/html');s.end(fs.existsSync('public/index.html')?fs.readFileSync('public/index.html'):'none')}).listen(process.env.PORT)\\\"";
  const c1 = `{"start": "${server}", "flows": [{"name": "add", "criteria": ["AC1"], "steps": [{"goto": "/"}, {"expectVisible": "button.add"}]}]}`;
  const c2 = `{"start": "${server}", "flows": [{"name": "sub", "criteria": ["AC2"], "steps": [{"goto": "/"}, {"expectVisible": "button.sub"}]}]}`;
  const script = path.join(root, '..', `${path.basename(root)}-script.json`);
  fs.writeFileSync(script, JSON.stringify([
    write('.eccode/plan/spec.md', SPEC), fake.say('DONE'),
    write('.eccode/plan/design.md', DESIGN), fake.say('DONE'),
    write('.eccode/plan/plan.json', PLAN), fake.say('DONE'),
    write('.eccode/smoke/S1.json', c1), write('.eccode/smoke/S2.json', c2), fake.say('DONE'),
    write('public/index.html', '<button class="add">add</button>'), fake.say('DONE'),
    // S2 breaks S1's page and does not mend it: its gate ends unresolved, its checkfix step too.
    write('public/index.html', '<button class="sub">sub</button>'), fake.say('DONE'), fake.say('DONE'),
    fake.say('DONE'),
    // The final verification sees S1 failing; the final fix step mends it.
    write('public/index.html', '<button class="add">add</button><button class="sub">sub</button>'), fake.say('DONE'),
  ]));
  const tx = fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-tx-'));
  const r = spawnSync(process.execPath, [HARNESS, '--fake', script, '--config', 'pipeline', '--gates', 'frozen', '--check-format', 'json', '--check-time', 'plan', '--plan-check-group', '2', '--verify', 'none', '--parallel', '1', '--transcript-dir', tx], { cwd: root, encoding: 'utf8', timeout: 290000 });
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  const line = JSON.parse(r.stdout.trim().split('\n').pop());
  const fin = line.harness.pipeline.final;
  assert.ok(fin, JSON.stringify(line.harness.pipeline).slice(0, 600));
  assert.deepStrictEqual(fin.first.failed, ['S1']);
  assert.deepStrictEqual(fin.ran, ['S1', 'S2']);
  assert.deepStrictEqual(fin.failed, []);
  assert.strictEqual(fin.resolved, true);
  assert.ok(line.harness.pipeline.steps.some((s) => s.label === 'final-fix'));
  const rep = fs.readFileSync(path.join(root, '.eccode/plan/build-report.md'), 'utf8');
  assert.match(rep, /2 checks ran \(S1, S2\): all pass; failing at first: S1, then a fix step \(done\)/);
});

test('ROADMAP v3 senior defaults: only with the option, as general rules written under Assumptions', () => {
  const off = pipeline.SPEC_TASK('Build a shop.');
  const on = pipeline.SPEC_TASK('Build a shop.', { seniorDefaults: true });
  assert.doesNotMatch(off, /senior engineer/);
  assert.match(on, /senior engineer's defaults, and write each one you use under Assumptions/);
  assert.match(on, /shown and allowed only to that role/);
  assert.match(on, /never goes below zero/);
  assert.match(on, /updates at once, without a reload, even when another part of the code draws it/);
  assert.match(on, /shown only while its action is valid/);
  assert.ok(on.startsWith(off.replace(/\n$/, '')), 'the rest of the task is unchanged');
});

test('A59 a plan-time check step for one slice asks for its file in the first reply', () => {
  const smoke = require('../lib/smoke');
  const one = smoke.PLAN_CHECKS_TASK({ design: 'D', done: [], items: [{ id: 'S3', slice: { id: 'S3', title: 't' }, criteria: [{ id: 'AC5', text: 'x' }] }] });
  assert.match(one, /Write \.eccode\/smoke\/S3\.json in your first reply, with one tool call, then reply DONE/);
});

test('A61 the name check: a plan name with a placeholder covers the names of its shape', () => {
  const smoke = require('../lib/smoke');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'names-'));
  fs.mkdirSync(path.join(root, '.eccode/plan'), { recursive: true });
  fs.writeFileSync(path.join(root, '.eccode/plan/spec.md'), '- AC1: each row is #cart_item_{product_id}; each product of an order is #product_in_order_{product_id}; .pay-my-order');
  const spec = { flows: [{ name: 'f', criteria: ['AC1'], steps: [{ expectVisible: '#cart_item_1' }, { click: '#product_in_order_42 .x' }, { click: '.pay-my-order' }, { click: '#cart_items' }, { click: '.made-up' }] }] };
  assert.deepStrictEqual(smoke.inventedNames(spec, root), ['#cart_items', '.x', '.made-up']);
});

test('round 5: the builder of a slice with a plan-time check is told to dispute what the plan did not say, not to change working code', () => {
  const smoke = require('../lib/smoke');
  assert.doesNotMatch(smoke.FROZEN_NOTE_JSON('S2'), /written from the plan alone/);
  assert.match(smoke.FROZEN_NOTE_JSON('S2', null, { planned: true }), /written from the plan alone[\s\S]*do not change working code to fit it; dispute it/);
});

test('Track B: --gates none --final-check plan, checks written at plan time, hidden from the builders, run once at the end with one fix step', { skip: !sandbox.bwrapWorks(), timeout: 300000 }, (t) => {
  const pw = spawnSync(process.execPath, ['-e', "require('playwright').chromium.launch().then((b) => b.close())"], { encoding: 'utf8', timeout: 60000 });
  if (pw.status !== 0) { t.skip('playwright and its browser are not on this machine'); return; }
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-endchk-')));
  spawnSync('git', ['init', '-q'], { cwd: root });
  fs.writeFileSync(path.join(root, 'PROMPT.md'), 'Build a calculator page.');
  const write = (f, text) => fake.bash(`mkdir -p $(dirname ${f}) && cat > ${f} <<'EOF'\n${text}\nEOF`);
  const server = "node -e \\\"const fs=require('fs');require('http').createServer((q,s)=>{s.setHeader('content-type','text/html');s.end(fs.existsSync('public/index.html')?fs.readFileSync('public/index.html'):'none')}).listen(process.env.PORT)\\\"";
  const c1 = `{"start": "${server}", "flows": [{"name": "add", "criteria": ["AC1"], "steps": [{"goto": "/"}, {"expectVisible": "button.add"}]}]}`;
  const c2 = `{"start": "${server}", "flows": [{"name": "sub", "criteria": ["AC2"], "steps": [{"goto": "/"}, {"expectVisible": "button.sub"}]}]}`;
  const script = path.join(root, '..', `${path.basename(root)}-script.json`);
  fs.writeFileSync(script, JSON.stringify([
    write('.eccode/plan/spec.md', SPEC), fake.say('DONE'),
    write('.eccode/plan/design.md', DESIGN), fake.say('DONE'),
    write('.eccode/plan/plan.json', PLAN), fake.say('DONE'),
    write('.eccode/smoke/S1.json', c1), write('.eccode/smoke/S2.json', c2), fake.say('DONE'),
    fake.bash('ls .eccode/smoke 2>&1 | head -1; echo SLICE-SEES-NO-CHECK'),
    write('public/index.html', '<button class="add">add</button>'), fake.say('DONE'),
    write('public/index.html', '<button class="sub">sub</button>'), fake.say('DONE'),
    write('public/index.html', '<button class="add">add</button><button class="sub">sub</button>'), fake.say('DONE'),
  ]));
  const tx = fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-tx-'));
  const r = spawnSync(process.execPath, [HARNESS, '--fake', script, '--config', 'pipeline', '--gates', 'none', '--final-check', 'plan', '--plan-check-group', '2', '--plan-check-effort', 'low', '--slice-effort', 'low', '--senior-defaults', 'on', '--verify', 'none', '--parallel', '1', '--transcript-dir', tx], { cwd: root, encoding: 'utf8', timeout: 290000 });
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  const line = JSON.parse(r.stdout.trim().split('\n').pop());
  const fin = line.harness.pipeline.final;
  assert.ok(fin, JSON.stringify(line.harness.pipeline).slice(0, 500));
  assert.deepStrictEqual(fin.first.failed, ['S1']);
  assert.deepStrictEqual(fin.ran, ['S1', 'S2']);
  assert.strictEqual(fin.resolved, true);
  const labels = line.harness.pipeline.steps.map((s) => s.label);
  assert.deepStrictEqual(labels, ['spec', 'design', 'plan', 'checks-S1', 'slice-S1', 'slice-S2', 'final-fix']);
  const tr = fs.readdirSync(tx).map((f) => fs.readFileSync(path.join(tx, f), 'utf8')).join('\n');
  assert.match(tr, /No such file or directory\\nSLICE-SEES-NO-CHECK/, 'the builder of S1 has no .eccode/smoke/');
  assert.match(tr, /written from the plan alone, before any code, and the builders did not see them/);
  assert.doesNotMatch(tr, /"step":"slice-S1"[^\n]*Browser checks\./);
});

test('A66 a complete design whose only fault is unmapped criteria is accepted; a design missing a section still stops the item', async () => {
  const run = async (design) => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-a66-')));
    const dir = path.join(root, '.eccode/plan');
    const events = [];
    const labels = [];
    const p = await pipeline.runPipeline({ root, brief: 'b', maxFixes: 1, log: (e) => events.push(e), runStep: async ({ label }) => {
      labels.push(label);
      fs.mkdirSync(dir, { recursive: true });
      if (label === 'spec') fs.writeFileSync(path.join(dir, 'spec.md'), SPEC);
      if (/^design/.test(label)) fs.writeFileSync(path.join(dir, 'design.md'), design);
      if (label === 'plan') fs.writeFileSync(path.join(dir, 'plan.json'), PLAN);
      return { stop: 'done' };
    } });
    return { p, labels, events };
  };
  const unmapped = DESIGN.replace('- calc.sub: difference (AC2)', '- calc.sub: difference');
  const a = await run(unmapped);
  assert.notStrictEqual(a.p.stop, 'plan_failed');
  assert.deepStrictEqual(a.labels.slice(0, 4), ['spec', 'design', 'design-fix1', 'plan']);
  assert.ok(a.events.some((e) => e.type === 'plan_check' && e.step === 'design' && e.accepted));
  const b = await run(unmapped.replace('## Files', '## Other'));
  assert.strictEqual(b.p.stop, 'plan_failed');
});
