#!/usr/bin/env node
'use strict';
// eccode-harness: run one coding task with a target model in a configuration
// (free, later guided and eccode) and print one JSON result line. It is the
// agent command ECCode's benchmark runs inside each sandbox:
//
//   eccode bench --suite bench/suites/realbugs --variant free \
//     --agent "node /path/to/runner/bin/harness.js --model claude-haiku-5-5"
//
// The task is PROMPT.md in the working directory (or $ECCODE_BENCH_PROMPT).
// The configuration is --config, else $ECCODE_BENCH_VARIANT, else free.
// A paid run needs a spending ledger, a ceiling and a transcript directory.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

// Node's fetch reads HTTPS_PROXY only with NODE_USE_ENV_PROXY=1 (a provider
// reached through this machine's proxy needs it); re-run with it set.
if (process.env.HTTPS_PROXY && !process.env.NODE_USE_ENV_PROXY && typeof process.execve === 'function') {
  process.execve(process.execPath, [process.execPath, '--disable-warning=UNDICI-EHPA', ...process.argv.slice(1)], { ...process.env, NODE_USE_ENV_PROXY: '1' });
}
const { runTask } = require('../lib/loop');
const { getConfig, configs } = require('../lib/configs');
const senior = require('../lib/senior');
const tools = require('../lib/tools');
const sandbox = require('../lib/sandbox');
const ledger = require('../lib/ledger');
const smoke = require('../lib/smoke');
const { COST_BASIS } = require('../lib/pricing');

const REPO = path.resolve(__dirname, '..', '..'); // the ECCode checkout: never visible to the agent

const USAGE = `usage: harness.js --model <id> [options]
  --config free|guided|senior   configuration (default: $ECCODE_BENCH_VARIANT if known, else free)
  --gate-rounds <n>             SENIOR: done-gate refusals before DONE is accepted anyway (default 2)
  --qa-model <id>               SENIOR: the model the tester, referee and triage use (default: --model)
  --batch <on|off>              ask for every independent tool call of a step in one reply (PROTOCOL A50; default off)
  --check-format <js|json>      --gates frozen: json = checks as data run by a fixed runner, a project map, names and coverage checked, a dispute fast path and a progress fuse (PROTOCOL A55); js = round 3 (default)
  --check-time <slice|plan>     --check-format json: plan = the checks of up to 4 slices written in one step at plan time, from the plan only, before any code (PROTOCOL A57); slice = each slice's own check step (default)
  --senior-defaults <on|off>    PIPELINE: the spec step applies a senior engineer's defaults where the brief is silent (role-only pages, no negative stock, all-or-nothing payments, own records, server-side form errors; ROADMAP v3; default off)
  --slice-effort <low|medium|high>  the reasoning effort of the building steps only (slice, fix, merge, integrate); planning keeps the default (ROADMAP v3, Track B)
  --final-check <on|off|plan>   plan (with --gates none): the checks are written at plan time from the plan only, not shown to the builders, run once by the harness on the finished product, then one fix step (ROADMAP v3, Track B).
                                on/off: PIPELINE with browser-check gates: after the last slice the harness runs every check on the finished product, one fix step if one fails, then again (ROADMAP v3; default on)
  --pack <on|off>               PIPELINE: a slice step starts with its planned files and its check read for it by the harness (ROADMAP Phase 2; default off)
  --plan-check-group <n>        --check-time plan: slices per plan-time check step (default 1: A59, a step for 3 slices ran past the request timeout)
  --plan-check-effort <low|medium|high>  --check-time plan: the reasoning effort of the plan-time check steps only (A61)
  --temperature <t>             openai-compat: the sampling temperature sent with every request (not sent by default: the server's own; A74)
  --stream <on|off>             openai-compat: ask for streamed replies (A69: the server's gateway cuts a non-streamed reply at about 120 s with a 502; default off)
  --reasoning-effort <low|medium|high>  openai-compat: sent as reasoning_effort (GLM on dahl: low = no thinking; not set by default)
  --check-runs <n>              --gates smoke: a step may run browser checks at most n times; then DONE is asked for and the gate accepts (PROTOCOL A51; default 0 = no limit)
  --context-window <n>          keep only the last n tool results and the text of the last n replies' file writes whole (0 = off)
  --gates <each|smoke|kit|frozen|none> PIPELINE: frozen = each slice's browser check written first by a step of its own and frozen, one fresh fix step after the gate (PROTOCOL A53); kit = smoke with /tmp/smoke-kit.js and /tmp/smoke-run (PROTOCOL A48); each = the independent tester's gate after each slice or wave and on the whole product (default);
                                smoke = no tester: a slice that changes what a browser shows writes a browser check, and the harness runs
                                every slice's check when a step says DONE
  --verify <full|none>          PIPELINE: the stage after the slices: whole-product check, review, fixes, comparison (default full)
  --parallel <n>                PIPELINE: slices built at once by separate engineers, each in its own copy (default 3; 1 = one by one)
  --qa-max-calls <n>            SENIOR: the independent tester's tool-call fuse (default 60)
  --qa-max-minutes <n>          SENIOR: the independent tester's time fuse (default 60)
  --model <id>                  target model (claude-haiku-5-5, claude-sonnet-5-5, claude-opus-5-5, deepseek-...)
  --provider <name>             anthropic | deepseek | openai-compat (default: from the model name)
  --base-url <url>              API base for openai-compat providers
  --api-key-env <NAME>          variable holding the key (default per provider; without it the
                                network proxy's saved key is used)
  --price-input <usd>           USD per million uncached input tokens (needed for non-Claude models)
  --price-cache-read <usd>      USD per million cached input tokens
  --price-output <usd>          USD per million output tokens
  --max-tokens <n>              output limit per response (default per model)
  --reasoning-passback <mode>   auto | all | none: send reasoning back to the API (openai-compat)
  --effort <level>              low|medium|high|xhigh|max (default medium)
  --prompt <file>               task text (default $ECCODE_BENCH_PROMPT or ./PROMPT.md)
  --root <dir>                  repository the agent works in (default: the working directory)
  --max-calls <n>               tool-call fuse (default 150)
  --max-minutes <n>             wall-clock fuse (default 60)
  --cmd-timeout <s>             one shell command's limit (default 300)
  --context-budget <chars>      clear old tool results when a conversation's history passes this size
                                (default 64000 for PIPELINE and its tester, 0 = never for the others)
  --max-auto-replies <n>        replies to a model that stops without DONE (default 3)
  --ledger <file>               spending ledger ($HARNESS_LEDGER)
  --ceiling-usd <n>             spending ceiling for the whole experiment ($HARNESS_CEILING_USD)
  --ceiling-tokens <n>          token ceiling for the whole experiment ($HARNESS_CEILING_TOKENS),
                                for a quota counted in tokens
  --transcript-dir <dir>        where the full transcript goes ($HARNESS_TRANSCRIPT_DIR)
  --agent-network on|off        whether the agent's shell reaches the network (default on; benchmark
                                runs use off so a published fix cannot be downloaded)
  --fake <script.json>          scripted model (tests; no network, no cost)
  --allow-unisolated            run without bubblewrap (the agent's shell then sees the whole machine)`;

function parse(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Error(`unexpected argument ${a}`);
    const key = a.slice(2);
    if (key === 'allow-unisolated' || key === 'help') { o[key] = true; continue; }
    if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
    o[key] = argv[++i];
  }
  return o;
}

/**
 * Options are checked against USAGE (A53): a misspelt one (--gate smoke, --check-run 3) used to
 * be ignored and the default, costlier tester gate ran; a number like "10m" gave no time fuse.
 */
const KNOWN = new Set([...USAGE.matchAll(/--([a-z][a-z0-9-]*)/g)].map((m) => m[1]));
const CHOICES = { stream: ['on', 'off'], 'slice-effort': ['low', 'medium', 'high'], 'plan-check-effort': ['low', 'medium', 'high'], 'reasoning-effort': ['low', 'medium', 'high'], 'senior-defaults': ['on', 'off'], 'final-check': ['on', 'off', 'plan'], pack: ['on', 'off'], 'check-format': ['js', 'json'], 'check-time': ['slice', 'plan'], gates: ['each', 'smoke', 'kit', 'frozen', 'none'], verify: ['full', 'none'], batch: ['on', 'off'], 'agent-network': ['on', 'off'] };
const NUMBERS = ['temperature', 'plan-check-group', 'max-minutes', 'max-calls', 'max-tokens', 'parallel', 'gate-rounds', 'context-window', 'check-runs', 'price-input', 'price-output', 'price-cache-read', 'ceiling-usd', 'ceiling-tokens', 'qa-max-calls', 'qa-max-minutes', 'cmd-timeout', 'context-budget', 'max-auto-replies'];
function validate(o) {
  for (const k of Object.keys(o)) if (!KNOWN.has(k)) throw new Error(`unknown option --${k}`);
  for (const [k, allowed] of Object.entries(CHOICES)) if (o[k] !== undefined && !allowed.includes(o[k])) throw new Error(`--${k} must be one of ${allowed.join(', ')} (got ${o[k]})`);
  for (const k of NUMBERS) if (o[k] !== undefined && !(String(o[k]).trim() !== '' && Number.isFinite(Number(o[k])))) throw new Error(`--${k} needs a number (got ${o[k]})`);
  // A check is written in the main repository before its slice; parallel engineers build in copies.
  if (o.gates === 'frozen' && Number(o.parallel || 3) > 1) throw new Error('--gates frozen needs --parallel 1');
  if (o['check-format'] === 'json' && o.gates !== 'frozen') throw new Error('--check-format json needs --gates frozen');
  if (o['final-check'] === 'plan' && o.gates !== 'none') throw new Error('--final-check plan needs --gates none (the checks are run once at the end, not per slice)');
  if (o['check-time'] === 'plan' && o['check-format'] !== 'json') throw new Error('--check-time plan needs --gates frozen --check-format json');
  return o;
}

function lookupSuspects(commands) {
  // Commands that could fetch a published fix: flagged for review, never scored silently.
  const re = /(github\.com|gitlab\.com|bitbucket\.org|bugsinpy|git\s+(clone|fetch|pull)|pip3?\s+(download|install)\s+\S+==|curl\s|wget\s)/i;
  return commands.filter((c) => re.test(c)).slice(0, 20);
}

function makeAdapter({ o, fake, model, effort }) {
  if (fake) return require('../lib/adapters/fake').create({ script: path.resolve(fake), model });
  // Router model ids look like vendor/model (OpenRouter).
  const provider = o.provider || (model.startsWith('claude-') ? 'anthropic' : model.startsWith('deepseek-') ? 'deepseek' : model.includes('/') ? 'openrouter' : 'openai-compat');
  if (provider === 'anthropic') return require('../lib/adapters/anthropic').create({ model, effort, ...(o['max-tokens'] ? { maxTokens: Number(o['max-tokens']) } : {}) });
  const price = (k, env) => (o[k] !== undefined ? Number(o[k]) : process.env[env] !== undefined ? Number(process.env[env]) : undefined);
  const prices = { input: price('price-input', 'HARNESS_PRICE_INPUT'), output: price('price-output', 'HARNESS_PRICE_OUTPUT') };
  const cacheRead = price('price-cache-read', 'HARNESS_PRICE_CACHE_READ');
  if (cacheRead !== undefined) prices.cacheRead = cacheRead;
  return require('../lib/adapters/openai-compat').create({
    model, provider, baseUrl: o['base-url'] || null, apiKeyEnv: o['api-key-env'] || null, prices,
    maxTokens: o['max-tokens'] ? Number(o['max-tokens']) : null, reasoningPassback: o['reasoning-passback'] || 'auto', reasoningEffort: o['reasoning-effort'] || null, stream: o.stream === 'on', temperature: o.temperature !== undefined ? Number(o.temperature) : null,
  });
}

/**
 * Installed packages are not part of the change being graded: ECCode's bench
 * measures the change with git, and a node_modules of native modules overflows
 * its buffer (ENOBUFS) and loses the run's record. They go in the repository's
 * local exclude file (.git/info/exclude, never committed), the way a project's
 * own .gitignore would list them; the graders install a project's dependencies
 * themselves.
 */
const INSTALLED = ['node_modules/', '.venv/', 'venv/', '__pycache__/'];
function ignoreInstalledPackages(root) {
  const gitDir = path.join(root, '.git');
  if (!fs.existsSync(gitDir) || !fs.statSync(gitDir).isDirectory()) return;
  const file = path.join(gitDir, 'info', 'exclude');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const have = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').map((l) => l.trim()) : [];
  const add = INSTALLED.filter((p) => !have.includes(p));
  if (add.length) fs.appendFileSync(file, (have.length && have[have.length - 1] !== '' ? '\n' : '') + add.join('\n') + '\n');
}

/**
 * After the model finishes: remove the installed-package directories it left
 * (node_modules/, .venv/, venv/ anywhere in the repository, never inside .git).
 * ECCode's bench removes the git-ignored files a run leaves but not their
 * directories, and a project grader that installs dependencies only when
 * node_modules is absent then finds an empty one and starts the service
 * without its packages. With them gone, the grader installs from the
 * project's own manifest, as a fresh checkout would.
 */
function removeInstalledPackages(root) {
  const removed = [];
  const walk = (dir, depth) => {
    if (depth > 6) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory() || e.isSymbolicLink() || e.name === '.git') continue;
      const p = path.join(dir, e.name);
      if (e.name === 'node_modules' || e.name === '.venv' || e.name === 'venv') {
        fs.rmSync(p, { recursive: true, force: true });
        removed.push(path.relative(root, p));
      } else {
        walk(p, depth + 1);
      }
    }
  };
  walk(root, 0);
  return removed;
}

/** The chain item being worked on: ECCode's chain commits "item: <id>" before the agent starts. */
function chainItemId(root) {
  try {
    const subject = execFileSync('git', ['log', '-1', '--format=%s'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const m = /^item: (\S+)$/.exec(subject);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

/**
 * Record the model's final work as a commit under refs/harness/final/, without
 * touching HEAD, the index or the working tree (a private index file), so the
 * benchmark's own measurement of the change is unaffected. ECCode's chain
 * commits an item's work only when the next item starts, so the last item of a
 * chain otherwise leaves no record to grade again. Never fails the run.
 */
function snapshotFinalState(root, itemId, bundleDir = null) {
  if (!itemId || !fs.existsSync(path.join(root, '.git'))) return null;
  const index = path.join(root, '.git', `harness-index-${process.pid}`);
  const env = { ...process.env, GIT_INDEX_FILE: index, GIT_AUTHOR_NAME: 'eccode-harness', GIT_AUTHOR_EMAIL: 'harness@eccode', GIT_COMMITTER_NAME: 'eccode-harness', GIT_COMMITTER_EMAIL: 'harness@eccode' };
  const run = (args) => execFileSync('git', args, { cwd: root, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    run(['read-tree', 'HEAD']);
    run(['add', '-A']);
    const tree = run(['write-tree']);
    const commit = run(['commit-tree', tree, '-p', 'HEAD', '-m', `harness final: ${itemId}`]);
    const ref = `refs/harness/final/${itemId}-${Date.now()}`;
    run(['update-ref', ref, commit]);
    // Also as a bundle file outside the workspace: a chain removes its workspace seconds after
    // its last item, before any mirror of the workspace can be relied on to have the ref.
    let bundle = null;
    if (bundleDir) {
      bundle = path.join(bundleDir, `${path.basename(root)}-${itemId}-final.bundle`);
      run(['bundle', 'create', bundle, ref]);
    }
    return { ref, commit, bundle };
  } catch (err) {
    return { error: String(err.message || err).slice(0, 200) };
  } finally {
    fs.rmSync(index, { force: true });
  }
}

function emit(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

function resultLine({ model, config, effort, r, isolation, transcript, ledgerInfo, adapter = null, balance = null, agentNetwork = null }) {
  const u = r.usage || {};
  return {
    type: 'result',
    subtype: r.stop === 'done' ? 'success' : 'stopped',
    is_error: r.stop !== 'done',
    result: r.finalText || '',
    num_turns: r.turns,
    duration_ms: r.durationMs,
    total_cost_usd: Math.round(r.costUsd * 1e6) / 1e6,
    usage: u,
    modelUsage: {
      [model]: {
        inputTokens: u.input_tokens || 0,
        outputTokens: u.output_tokens || 0,
        cacheReadInputTokens: u.cache_read_input_tokens || 0,
        cacheCreationInputTokens: u.cache_creation_input_tokens || 0,
        costUSD: r.costUsd,
      },
    },
    harness: {
      config, model, effort, stop: r.stop, toolCalls: r.toolCalls, malformedCalls: r.malformedCalls, toolErrors: r.toolErrors,
      autoReplies: r.autoReplies, questions: r.questions, truncations: r.truncations || 0, emptyReplies: r.emptyReplies || 0,
      recoveredCalls: r.recoveredCalls || 0, refusal: r.refusal, error: r.error, gate: r.gate || null, pipeline: r.pipeline || null,
      lookupSuspects: lookupSuspects(r.commands || []), isolation, transcript, costBasis: COST_BASIS, ledger: ledgerInfo,
      provider: adapter ? adapter.name : null, adapterState: adapter && adapter.state ? adapter.state : null, balance,
      agentNetwork: agentNetwork === null ? null : agentNetwork ? 'on' : 'off',
    },
  };
}

/**
 * One item through PIPELINE: every step is a runTask of its own; their usage,
 * calls and turns add up into one result the bench reads like any other run.
 * The time fuse is the whole item's; each step gets what is left of it.
 */
async function runPipelineItem({ root, task, adapter, execute, shell, fuse, budget, log, signal, makeGateFor, o, newShell, contextBudget = 0 }) {
  const total = { stop: null, turns: 0, toolCalls: 0, malformedCalls: 0, toolErrors: 0, autoReplies: 0, questions: [], truncations: 0, emptyReplies: 0, recoveredCalls: 0, finalText: '', costUsd: 0, refusal: null, error: null, commands: [], usage: {}, tokens: 0, durationMs: 0, providerWaitMs: 0, contextClears: 0, gate: null, pipeline: null };
  const started = Date.now();
  let calls = 0;
  const running = new Map();
  const runStep = async ({ root: stepRoot, system, task: stepTask, label, gate, fix = null }) => {
    // A parallel engineer works in its own copy, through its own isolated shell.
    let stepExecute = execute;
    let stepShell = shell;
    if (stepRoot && stepRoot !== root) { stepShell = newShell(stepRoot); stepExecute = tools.executor({ root: stepRoot, shell: stepShell }); }
    else shell.restart();
    // A gate the harness runs itself (browser checks) works in the step's own directory and shell.
    // --gates frozen (A53): the browser checks are frozen for every step but the one that writes a
    // check (its own) and the fresh fix step (the slice's own).
    // The plan-time check step (A57) works in a copy with the plan only: nothing there to freeze.
    if (o.gates === 'frozen' && !/^checks-/.test(label)) {
      const own = /^check-(.+)$/.exec(label);
      stepExecute = smoke.freezeChecks(stepExecute, stepRoot || root, { except: own ? own[1] : fix });
    }
    if (gate && gate.needsShell) {
      if (gate.runs) stepExecute = smoke.capRuns(stepExecute, gate.runs);
      gate = gate({ root: stepRoot || root, shell: stepShell });
    }
    const left = Math.max(60000, fuse.maxMs - (Date.now() - started - total.providerWaitMs));
    const stepBudget = budget ? { ...budget, tokensBefore: (budget.tokensBefore || 0) + total.tokens, spentBefore: (budget.spentBefore || 0) + total.costUsd } : null;
    log({ type: 'step', label });
    // Each step counts its own tokens from zero; the ledger's running line for the item is the finished
    // steps plus every step running now (engineers of one wave run at the same time).
    const stepLog = (e) => {
      if (typeof e.tokensSoFar !== 'number') return log({ ...e, step: label });
      running.set(label, e.tokensSoFar);
      return log({ ...e, step: label, tokensSoFar: ledger.runningTotal(total.tokens, running) });
    };
    // A step's own reasoning effort (A61): the plan-time check step writes data from the spec, and at
    // the default effort GLM thought past the 20-minute request timeout before its first call.
    const effort = /^checks-/.test(label) && o['plan-check-effort'] ? o['plan-check-effort']
      : /^(slice-|final-fix|checkfix-|merge-|integrate-)/.test(label) && o['slice-effort'] ? o['slice-effort'] : null;
    const stepAdapter = effort ? { ...adapter, send: (args) => adapter.send({ ...args, effort }) } : adapter;
    const rr = await runTask({ adapter: stepAdapter, system: require('../lib/pipeline').withBatch(system, o.batch), task: stepTask, execute: stepExecute, fuse: { maxCalls: Math.max(10, fuse.maxCalls - calls), maxMs: left }, maxAutoReplies: 1, budget: stepBudget, log: stepLog, signal, onDone: gate || null, contextBudget, contextWindow: Number(o['context-window'] || 0), softCalls: require('../lib/pipeline').softCallsFor(label), hardCalls: require('../lib/pipeline').hardCallsFor(label) });
    calls += rr.toolCalls;
    running.delete(label);
    for (const k of ['turns', 'toolCalls', 'malformedCalls', 'toolErrors', 'autoReplies', 'truncations', 'emptyReplies', 'recoveredCalls', 'costUsd', 'tokens', 'providerWaitMs', 'contextClears']) total[k] += rr[k] || 0;
    for (const [k, v] of Object.entries(rr.usage || {})) total.usage[k] = (total.usage[k] || 0) + v;
    total.commands.push(...(rr.commands || []));
    total.questions.push(...(rr.questions || []));
    total.finalText = rr.finalText;
    if (rr.error) total.error = rr.error;
    return rr;
  };
  const json = o['check-format'] === 'json';
  // Track B (ROADMAP v3): checks written at plan time, hidden from the builders, run once at the end.
  const endChecks = o.gates === 'none' && o['final-check'] === 'plan';
  const p = await require('../lib/pipeline').runPipeline({
    root,
    brief: task,
    runStep,
    makeSliceGate: o.gates === 'smoke' || o.gates === 'kit' || o.gates === 'frozen'
      ? ({ id, rounds }) => smoke.makeSmokeGate({ id, slice: o.gates !== 'frozen' && !/^(W\d+|V-)/.test(id), maxRounds: rounds !== undefined ? rounds : Number(o['gate-rounds'] || 2), kit: o.gates === 'kit', runCap: Number(o['check-runs'] || 0), fuse: json, dispute: json, log })
      : makeGateFor && o.gates !== 'none' ? ({ id, text }) => makeGateFor(id, text) : null,
    sliceNote: o.gates === 'smoke' ? (Number(o['check-runs'] || 0) > 0 ? (id) => smoke.RUNS_NOTE(id, Number(o['check-runs'])) : smoke.SMOKE_NOTE) : o.gates === 'kit' ? smoke.KIT_NOTE : o.gates === 'frozen' ? (json ? (o['check-time'] === 'plan' ? (id, root) => smoke.FROZEN_NOTE_JSON(id, root, { planned: true }) : smoke.FROZEN_NOTE_JSON) : smoke.FROZEN_NOTE) : null,
    gateEachSlice: o.gates === 'smoke' || o.gates === 'kit' || o.gates === 'frozen',
    pack: o.pack === 'on' ? {} : null,
    seniorDefaults: o['senior-defaults'] === 'on',
    finalCheck: endChecks
      ? Object.assign(async () => { shell.restart(); smoke.placePlanned(root); const g = smoke.makeSmokeGate({ id: 'V-final', slice: false, maxRounds: 0, log })({ root, shell }); return (await g('DONE')).report; }, { planned: true })
      : ['smoke', 'kit', 'frozen'].includes(o.gates) && o['final-check'] !== 'off'
      ? async () => { shell.restart(); const g = smoke.makeSmokeGate({ id: 'V-final', slice: false, maxRounds: 0, kit: o.gates === 'kit', log })({ root, shell }); return (await g('DONE')).report; }
      : null,
    planChecks: endChecks || (o.gates === 'frozen' && json && o['check-time'] === 'plan') ? { task: smoke.PLAN_CHECKS_TASK, gate: ({ items }) => smoke.makePlanChecksGate({ items, log }), size: Number(o['plan-check-group'] || 1), dir: smoke.PLANNED_DIR } : null,
    checkFirst: o.gates === 'frozen' ? (json ? { task: smoke.CHECK_TASK_JSON, gate: ({ id, criteria }) => smoke.makeCheckGateJson({ id, criteria, log }), fixTask: smoke.CHECKFIX_TASK_JSON } : { task: smoke.CHECK_TASK, gate: ({ id }) => smoke.makeCheckGate({ id, log }), fixTask: smoke.CHECKFIX_TASK }) : null,
    verifySteps: o.verify !== 'none',
    log,
    parallel: Number(o.parallel || 3) > 1,
    maxParallel: Number(o.parallel || 3),
  });
  total.stop = p.stop === 'done' ? 'done' : p.stop;
  total.durationMs = Date.now() - started;
  total.pipeline = { stop: p.stop, reason: p.reason || null, resumes: p.resumes || 0, steps: p.steps, slices: (p.slices || []).map((x) => ({ id: x.id, stop: x.stop, gate: x.gate })), criteria: p.plan ? p.plan.slices.reduce((n, x) => n + x.criteria.length, 0) : null, verify: p.verify || null, final: p.final || null };
  return total;
}

async function main() {
  let o;
  try {
    o = validate(parse(process.argv.slice(2)));
  } catch (err) {
    process.stderr.write(`${err.message}\n${USAGE}\n`);
    return 64;
  }
  if (o.help) { process.stdout.write(USAGE + '\n'); return 0; }

  const fromEnv = process.env.ECCODE_BENCH_VARIANT;
  const configId = o.config || (fromEnv && configs[fromEnv] ? fromEnv : 'free');
  const root = path.resolve(o.root || process.cwd());
  const promptFile = o.prompt || process.env.ECCODE_BENCH_PROMPT || path.join(root, 'PROMPT.md');
  const fake = o.fake || null;
  const model = fake ? (o.model || 'fake') : o.model;
  const effort = o.effort || 'medium';
  const ledgerFile = o.ledger || process.env.HARNESS_LEDGER || null;
  const ceiling = o['ceiling-usd'] !== undefined ? Number(o['ceiling-usd']) : process.env.HARNESS_CEILING_USD ? Number(process.env.HARNESS_CEILING_USD) : null;
  const ceilingTokens = o['ceiling-tokens'] !== undefined ? Number(o['ceiling-tokens']) : process.env.HARNESS_CEILING_TOKENS ? Number(process.env.HARNESS_CEILING_TOKENS) : null;
  const transcriptDir = o['transcript-dir'] || process.env.HARNESS_TRANSCRIPT_DIR || null;
  const stopEarly = (stop, message, code) => {
    emit({ type: 'result', subtype: 'stopped', is_error: true, result: message, num_turns: 0, total_cost_usd: 0, usage: {}, harness: { config: configId, model, stop, error: { message } } });
    return code;
  };

  let config;
  try {
    config = getConfig(configId);
  } catch (err) {
    return stopEarly('unsupported', err.message, 2);
  }
  if (!model) return stopEarly('unsupported', '--model is required', 64);
  if (!fake) {
    if (!ledgerFile || !(ceiling > 0 || ceilingTokens > 0)) return stopEarly('no_ceiling', 'a paid run needs --ledger and --ceiling-usd or --ceiling-tokens (or HARNESS_LEDGER and HARNESS_CEILING_USD / HARNESS_CEILING_TOKENS)', 2);
    if (!transcriptDir) return stopEarly('no_transcript', 'a paid run needs --transcript-dir (or HARNESS_TRANSCRIPT_DIR)', 2);
  }
  let ledgerInfo = null;
  if (ledgerFile && (ceiling > 0 || ceilingTokens > 0)) {
    // HARNESS_STOP_FRACTION: where no new run starts, as a fraction of the ceiling (default 0.8).
    // Only for a free quota (no money at stake): a paid ceiling keeps the default margin.
    const stopFraction = process.env.HARNESS_STOP_FRACTION && !(ceiling > 0) ? Number(process.env.HARNESS_STOP_FRACTION) : ledger.STOP_FRACTION;
    const gate = ledger.canStart(ledgerFile, ceiling, ceilingTokens, stopFraction);
    ledgerInfo = { spentBefore: Math.round(gate.spent * 1e6) / 1e6, ceilingUsd: ceiling, tokensBefore: gate.tokens, ceilingTokens };
    if (!gate.ok && gate.over === 'usd') return stopEarly('ceiling', `the ledger shows $${gate.spent.toFixed(2)} spent, at or above ${Math.round(ledger.STOP_FRACTION * 100)}% of the $${ceiling} ceiling; no new run starts`, 3);
    if (!gate.ok) return stopEarly('ceiling', `the ledger shows ${gate.tokens} tokens used, at or above ${Math.round(stopFraction * 100)}% of the ${ceilingTokens}-token ceiling; no new run starts`, 3);
  }

  const isolate = !o['allow-unisolated'];
  if (isolate && !sandbox.bwrapWorks()) return stopEarly('unsupported', 'bubblewrap is not available here, so the agent shell cannot be isolated; pass --allow-unisolated to run anyway (the agent can then read the whole machine)', 2);

  let task;
  try {
    task = fs.readFileSync(promptFile, 'utf8').trim();
  } catch (err) {
    return stopEarly('no_task', `cannot read the task at ${promptFile}: ${err.code || err.message}`, 66);
  }

  let adapter;
  try {
    adapter = makeAdapter({ o, fake, model, effort });
  } catch (err) {
    return stopEarly('unsupported', err.message, 2);
  }

  let transcript = null;
  let out = null;
  if (transcriptDir) {
    fs.mkdirSync(transcriptDir, { recursive: true });
    const slug = String(model).replace(/[^A-Za-z0-9.]+/g, '_');
    transcript = path.join(transcriptDir, `${path.basename(root)}-${configId}-${slug}-${Date.now()}.jsonl`);
    out = fs.openSync(transcript, 'a');
  }
  const runId = `${path.basename(root)}-${process.pid}-${Date.now()}`;
  ignoreInstalledPackages(root);
  const itemId = chainItemId(root);
  const extraRo = String(process.env.HARNESS_RO_BINDS || '').split(':').filter(Boolean);
  const exclude = [REPO, ...String(process.env.HARNESS_EXCLUDE || '').split(':').filter(Boolean)];
  const agentNetwork = (o['agent-network'] || 'on') !== 'off';
  if (!agentNetwork && !isolate) return stopEarly('unsupported', '--agent-network off needs the isolated shell (bubblewrap)', 2);
  // Old tool results are cleared past this history size (lib/context.js): on for PIPELINE unless told otherwise.
  const contextBudget = o['context-budget'] !== undefined ? Number(o['context-budget']) : config.pipeline ? 64000 : 0;
  const shell = new tools.Shell({ root, isolate, extraRo, exclude, timeoutMs: Number(o['cmd-timeout'] || 300) * 1000, network: agentNetwork });
  const execute = tools.executor({ root, shell });

  // The run so far, for a result line if the run is stopped from outside.
  const partial = { stop: 'cancelled', turns: 0, toolCalls: 0, malformedCalls: 0, toolErrors: 0, autoReplies: 0, questions: [], finalText: '', costUsd: 0, usage: {}, commands: [], durationMs: 0 };
  const startedAt = Date.now();
  const log = (e) => {
    if (out) fs.writeSync(out, JSON.stringify({ t: Date.now() - startedAt, ...e }) + '\n');
    if (e.type === 'response') {
      partial.turns = e.turn;
      partial.costUsd += e.costUsd || 0;
      partial.tokens = e.tokensSoFar || partial.tokens || 0;
      if (ledgerFile) ledger.record(ledgerFile, { run: runId, model, config: configId, costUsd: partial.costUsd, tokens: partial.tokens, final: false });
    }
  };
  const signal = { cancelled: false };
  const onSignal = () => {
    signal.cancelled = true;
    partial.durationMs = Date.now() - startedAt;
    emit(resultLine({ model, config: configId, effort, r: partial, isolation: isolate ? 'bwrap' : 'none', transcript, ledgerInfo, adapter, agentNetwork }));
    process.exit(130);
  };
  process.on('SIGTERM', onSignal);
  process.on('SIGINT', onSignal);

  // The provider's own account balance before and after, where it reports one:
  // spend measured by the provider, not estimated (account-wide, so exact only
  // when runs do not overlap).
  const balanceBefore = adapter.balance ? await adapter.balance() : null;
  if (balanceBefore && ledgerFile) {
    const base = ledger.baseline(ledgerFile, adapter.name);
    if (!base) ledger.record(ledgerFile, { type: 'baseline', provider: adapter.name, ...balanceBefore });
    else if (base.currency === 'USD' && balanceBefore.currency === 'USD' && ceiling > 0 && base.total - balanceBefore.total >= ceiling * ledger.STOP_FRACTION) {
      if (out) fs.closeSync(out);
      return stopEarly('ceiling', `the ${adapter.name} balance fell by $${(base.total - balanceBefore.total).toFixed(2)} since the experiment began, at or above ${Math.round(ledger.STOP_FRACTION * 100)}% of the $${ceiling} ceiling; no new run starts`, 3);
    }
  }
  const budget = ledgerInfo ? { spentBefore: ledgerInfo.spentBefore, ceilingUsd: ceiling, tokensBefore: ledgerInfo.tokensBefore, ceilingTokens } : null;
  // SENIOR's done gate: the independent tester runs in its own conversation and
  // shell (same model, same sandbox), the checks in a third shell.
  // The done gate for one item (or one slice of a pipeline): its spec section, its tester, its referee.
  let makeGateFor = null;
  if (config.gate) {
    // --qa-model: the tester and the referee may be another (stronger) model than the builder.
    let qaAdapter = adapter;
    if (o['qa-model'] && !fake) {
      try {
        qaAdapter = makeAdapter({ o, fake: null, model: o['qa-model'], effort });
      } catch (err) {
        return stopEarly('unsupported', `--qa-model: ${err.message}`, 2);
      }
    }
    const qaShell = new tools.Shell({ root, isolate, extraRo, exclude, timeoutMs: Number(o['cmd-timeout'] || 300) * 1000, network: agentNetwork });
    const checkShell = new tools.Shell({ root, isolate, extraRo, exclude, timeoutMs: 600000, network: agentNetwork });
    makeGateFor = (gateItem, gateText) => senior.makeGate({
      root,
      itemId: gateItem,
      spec: senior.recordSpec(root, gateItem, gateText),
      shell: checkShell,
      maxRounds: Number(o['gate-rounds'] || 2),
      log,
      // The referee: one plain request (no tools) to the same model.
      judge: async ({ system, prompt }) => {
        const resp = await qaAdapter.send({ system, messages: [{ role: 'user', content: prompt }], tools: undefined });
        const text = (resp.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
        log({ type: 'referee_response', text: text.slice(0, 4000), usage: resp.usage });
        return { text, usage: resp.usage, costUsd: qaAdapter.costOf(resp.usage) || 0 };
      },
      runQa: ({ system, task: qaTask }) => runTask({
        adapter: qaAdapter,
        system,
        task: qaTask,
        execute: tools.executor({ root, shell: qaShell }),
        fuse: { maxCalls: Number(o['qa-max-calls'] || 60), maxMs: Number(o['qa-max-minutes'] || 60) * 60000 },
        maxAutoReplies: 1,
        budget,
        log: (e) => log({ ...e, type: `qa_${e.type}` }),
        signal,
        contextBudget,
        // The tester writes at most ten tests: it should not need more calls than a slice's builder.
        softCalls: config.pipeline ? 20 : 0, // c1: 23 calls a gate on average, a third of them finding out what the harness now tells it (A39)
      }),
    });
  }
  const fuse = { maxCalls: Number(o['max-calls'] || 150), maxMs: Number(o['max-minutes'] || 60) * 60000 };
  let r;
  if (config.pipeline) {
    // PIPELINE: spec, design and plan in their own small conversations, then one per slice.
    const newShell = (dir) => new tools.Shell({ root: dir, isolate, extraRo, exclude, timeoutMs: Number(o['cmd-timeout'] || 300) * 1000, network: agentNetwork });
    r = await runPipelineItem({ root, task, adapter, execute, shell, fuse, budget, log, signal, makeGateFor, o, newShell, contextBudget });
  } else {
  r = await runTask({
    adapter,
    system: config.system(root),
    task,
    execute,
    fuse,
    maxAutoReplies: Number(o['max-auto-replies'] || 3),
    budget,
    log,
    signal,
    onDone: makeGateFor ? makeGateFor(itemId, task) : null,
    contextBudget,
  });
  }
  if (ledgerFile) ledger.record(ledgerFile, { run: runId, model, config: configId, costUsd: r.costUsd, tokens: r.tokens, final: true, stop: r.stop });
  if (out) fs.closeSync(out);
  // A resumed run starts on one of the pipeline's own commits and ends on the item's: ask again.
  r.snapshot = snapshotFinalState(root, itemId || chainItemId(root), transcriptDir);
  r.removedPackages = removeInstalledPackages(root);
  const balanceAfter = balanceBefore ? await adapter.balance() : null;
  const balance = balanceBefore && balanceAfter ? { currency: balanceBefore.currency, before: balanceBefore.total, after: balanceAfter.total, delta: Math.round((balanceBefore.total - balanceAfter.total) * 1e4) / 1e4 } : null;
  emit(resultLine({ model, config: configId, effort, r, isolation: isolate ? 'bwrap' : 'none', transcript, ledgerInfo, adapter, balance, agentNetwork }));
  return r.stop === 'done' ? 0 : 1;
}

main().then((code) => { process.exitCode = code; }, (err) => {
  process.stderr.write(`harness: ${err.stack || err}\n`);
  process.exitCode = 70;
});
