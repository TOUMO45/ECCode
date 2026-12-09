'use strict';
// PIPELINE: ECCode's lean senior path from a product brief to a finished app,
// for any model. Three short planning artifacts, each written in its own small
// conversation from a fixed template and checked by code (not by reviewers):
//
//   spec.md    numbered acceptance criteria in the brief's exact words, non-goals, assumptions
//   design.md  stack, how it runs, data model, routes and pages (each naming its criteria), files
//   plan.json  vertical slices in build order, a walking skeleton first, every criterion once
//
// Then each slice is built in its own conversation with a small context (brief,
// spec, design, the slice), and ends at the done gate (lib/senior.js): an
// independent tester writes acceptance tests for the slice's criteria, failures
// are triaged, and every earlier slice's tests run again. No question goes to a
// human: what the brief leaves open is written down as an assumption.
//
// Why this shape (results/wb-pilot.study.md, PROTOCOL A13-A23): long method
// texts made a weak builder test in circles, while checks the harness runs
// did not; one long conversation per project costs tokens a slice-sized
// context does not.

const fs = require('fs');
const path = require('path');
const os = require('os');

const { SHELL_NOTE } = require('./helpers');

const PLAN_DIR = path.join('.eccode', 'plan');
const MAX_CRITERIA_PER_SLICE = 6;
const MAX_SLICES = 12;
const FILE_OF = { spec: 'spec.md', design: 'design.md', plan: 'plan.json' };
// A spec with more criteria than MAX_SLICES slices of MAX_CRITERIA_PER_SLICE can hold gets more slices,
// not bigger ones: the two limits must never ask for the impossible (73 criteria: 13 slices).
const maxSlicesFor = (criteria) => Math.max(MAX_SLICES, Math.ceil(criteria / MAX_CRITERIA_PER_SLICE));
const planTask = (criteria) => PLAN_TASK.replace(`at most ${MAX_SLICES} slices`, `at most ${maxSlicesFor(criteria)} slices`);

const SYSTEM = (root) =>
  `You are working in the repository at ${root}. You can run shell commands with the bash tool and view and edit files with the str_replace_based_edit_tool tool. No one is available to answer questions: where the brief leaves something open, make the reasonable choice and write it down as an assumption.\n` +
  `${SHELL_NOTE}\n` +
  'Work until the step is done, then reply DONE with a short summary.';

// PROTOCOL A50: each reply resends the whole conversation, and a slice's cost is its turns times that
// prompt; GLM put several calls in one reply in about 1 turn of 7. `--batch on` asks for it.
const BATCH_NOTE = 'Each reply can hold several tool calls, and every reply resends the whole conversation, so put in ONE reply every call that does not need the result of another: read all the files you need in one reply (or with one cat of several files), write all the files of a change in one reply, then run the check. Wait for a result only when your next call depends on it.';
const withBatch = (system, batch) => (batch === 'on' ? `${system}\n${BATCH_NOTE}` : system);

// What a senior engineer does where a brief is silent (ROADMAP v3, Track A). General rules, not this
// brief's answers: they must hold on a second project too, or they are overfitting.
const SENIOR_DEFAULTS = [
  'Where the brief is silent, apply a senior engineer\'s defaults, and write each one you use under Assumptions. Fold each into the criterion it concerns (add no criterion for it):',
  '- A page, link, button or route meant for one role (an admin, an owner) is shown and allowed only to that role; anyone else does not see the link and is sent away from the page.',
  '- A count, stock or balance never goes below zero: the action that spends it (a payment, a withdrawal, a booking) fails, says why in the page, and changes nothing.',
  // PROTOCOL A89: learned from A88's shop build, which capped a cart at the stock, so the brief's "payment
  // fails" path could not happen and its hidden test failed. General: no new guard may pre-empt a failure the brief defines.
  '- Keep every failure the brief describes reachable: where the brief says what happens when an action fails (a status, a message, an error code), let the user try that action and fail it exactly as the brief says; add no earlier limit, hidden button or refusal that keeps that failure from happening.',
  '- A payment, order or other change of state is all or nothing, and a second click does not do it twice.',
  '- Users see and change only their own records.',
  '- Every form checks its input on the server and shows the error text in the page.',
  '- The page follows the data\'s current state: after an action changes data, every part of the page that shows it (a counter, a list, a total) updates at once, without a reload, even when another part of the code draws it; a button, link or form is shown only while its action is valid (none to order an empty cart, to refund a failed order, or to comment twice); an action the brief says may fail is valid, and stays shown.',
].join('\n');

const SPEC_TASK = (brief, { seniorDefaults = false } = {}) => [
  'Product brief:',
  '',
  brief,
  '',
  `Step 1 of the plan: write ${PLAN_DIR}/spec.md. Look at the repository first if it already has code. Use exactly this template:`,
  '',
  '# Spec',
  '## Goal',
  '<one or two sentences>',
  '## Acceptance criteria',
  '- AC1: <one observable behaviour>',
  '- AC2: ...',
  '## Non-goals',
  '- ...',
  '## Assumptions',
  '- ...',
  '',
  'Rules: every requirement in the brief becomes at least one criterion; one observable behaviour per criterion (what a user or API client sees); copy every name, route, field, selector, text and status code exactly as the brief writes it. Write nothing else. Reply DONE.',
  seniorDefaults ? `\n${SENIOR_DEFAULTS}` : '',
].filter((l) => l !== '').join('\n');

const DESIGN_TASK = [
  `Step 2 of the plan: read ${PLAN_DIR}/spec.md and the repository, then write ${PLAN_DIR}/design.md with exactly these sections:`,
  '',
  '# Design',
  '## Stack',
  '<keep what the repository and the brief already use>',
  '## How it runs',
  '<the exact commands and environment variables>',
  '## Data model',
  '<tables or collections and their fields>',
  '## Routes and pages',
  '- <METHOD /path or page>: <what it does> (AC1, AC4)',
  '## Files',
  '- <path>: <its role>',
  '',
  'Every criterion id from the spec must appear in "Routes and pages". Keep it short. Reply DONE.',
].join('\n');

const PLAN_TASK = [
  `Step 3 of the plan: read ${PLAN_DIR}/spec.md and ${PLAN_DIR}/design.md, then write ${PLAN_DIR}/plan.json:`,
  '',
  '{"slices": [{"id": "S1", "title": "<short>", "criteria": ["AC1", "AC2"], "files": ["<path>", "..."], "after": []}, {"id": "S2", "title": "<short>", "criteria": ["AC3"], "files": ["<path>"], "after": ["S1"]}]}',
  '',
  `Rules: the first slice is a walking skeleton (the app starts and its first page or route answers); then small vertical slices in build order, each one working end to end; every criterion id exactly once; at most ${MAX_CRITERIA_PER_SLICE} criteria per slice and at most ${MAX_SLICES} slices.`,
  '"after" lists the earlier slices a slice builds on: whose data, routes, pages, login or code it uses (a detail page is after the list it opens from; anything for logged-in users is after the login). Slices that share neither "after" nor files are built at the same time by different engineers, so be complete. Reply DONE.',
].join('\n');

// A slice's conversation is sent again in full at every turn, so its task holds
// only what the slice needs: the design (the contract every slice shares), the
// slice's own criteria in the spec's words, and a map of the files that exist.
// The brief and the whole spec stay on disk (PROTOCOL A28: with all three in
// the task, the task was 44% of everything a slice's builder was sent).
const SLICE_TASK = ({ design, slice, index, total, done, criteria = [], files = '', note = '' }) => [
  `You are building one slice of a product. Its plan is in ${PLAN_DIR}/: brief.md (the original brief), spec.md (every acceptance criterion) and design.md, which follows.`,
  '',
  design,
  '',
  files ? `Files in the repository now (lines):\n${files}\n` : '',
  `Build slice ${index + 1} of ${total} now: ${slice.id} "${slice.title}".`,
  'Its acceptance criteria, in the spec\'s exact words:',
  ...(criteria.length ? criteria.map((c) => `- ${c.id}: ${c.text}`) : [`- ${slice.criteria.join(', ')} (in ${PLAN_DIR}/spec.md)`]),
  `Files it is expected to touch: ${(slice.files || []).join(', ') || 'see design.md'}.`,
  done.length ? `Already built: ${done.join(', ')}. Keep what they do working.` : 'This is the first slice.',
  `Read only the files this slice needs, each once: a file of up to ${BIG_FILE} lines whole, in one command (cat); in a longer one (the list above gives the lines) find what you need with grep -n and read only that part, and add to a stylesheet by appending at its end without reading it. After an edit the tool shows you the changed lines: do not read the file again to check it.`,
  'Build only this slice, check it with /tmp/with-app, then reply DONE.',
  note ? `\n${note}` : '',
].filter((l) => l !== '').join('\n');

/** The repository's own files with their line counts, for a slice's task: what exists, so nothing is explored blind. */
const BIG_FILE = 300;
function repoMap(root, max = 80) {
  const r = git(root, ['ls-files', '--cached', '--others', '--exclude-standard']);
  if (r.status !== 0) return '';
  const skip = /^(\.eccode\/|\.eccode-qa\/|node_modules\/|PROMPT\.md$|package-lock\.json$)|\.(png|jpe?g|gif|ico|svg|woff2?|sqlite|db|lock)$/i;
  // A file in a merge conflict is listed once per side: each name once.
  const names = [...new Set(r.stdout.split('\n').filter((f) => f && !skip.test(f)))];
  const lines = names.slice(0, max).map((f) => {
    let n = 0;
    try { n = fs.readFileSync(path.join(root, f), 'utf8').split('\n').length; } catch { return null; }
    return `  ${f} (${n}${n > BIG_FILE ? ': long, do not read it whole' : ''})`;
  }).filter(Boolean);
  if (names.length > max) lines.push(`  ... and ${names.length - max} more`);
  return lines.join('\n');
}

const FINAL_FIX_TASK = ({ failed, output, planned = false }) => [
  'Every slice of the product is built. Before it is called done, the harness ran every slice\'s browser check on the finished product. These fail now:',
  failed.map((x) => `.eccode/smoke/${x}.*`).join(', '),
  `What the harness saw:\n${String(output).slice(-3000)}`,
  planned
    ? 'These checks were written from the plan alone, before any code, and the builders did not see them. A failing step is either a defect of the app or a guess of the check that the spec (.eccode/plan/spec.md) does not support (data that is not there, a reply shape, a field name). For each one, decide by the spec: fix the app where the spec asks for what the step checks; fix the step of the check only where the spec does not ask for it, and name each check step you changed in your reply. Do not change working behaviour the spec asks for.'
    : 'Each of these checks passed when its slice was built, so a later change broke that page or route: find that change and fix the app. The checks are frozen; do not change them.',
  `Run /tmp/check ${failed.join(' ')} once you have fixed it, then reply DONE. At most 20 tool calls.`,
].join('\n');

/**
 * The files a slice step starts with (ROADMAP Phase 2, --pack on): the harness reads them once and puts
 * them in the task, so the builder needs no turns to find and read them. A file of up to `wholeLines`
 * lines is given whole; a longer one by its first lines and its size. At most `maxChars` in all; a file
 * that does not exist yet is named as new.
 */
function packFiles(root, files, { maxChars = 24000, wholeLines = 250, headLines = 60 } = {}) {
  const out = [];
  let used = 0;
  const fresh = [];
  for (const f of [...new Set(files)]) {
    let text;
    try { text = fs.readFileSync(path.join(root, f), 'utf8'); } catch { fresh.push(f); continue; }
    const lines = text.split('\n');
    const body = lines.length <= wholeLines ? text : `${lines.slice(0, headLines).join('\n')}\n... (${lines.length - headLines} more lines: find what you need with grep -n, read only that part)`;
    const block = `=== ${f} (${lines.length} lines) ===\n${body.replace(/\s+$/, '')}\n`;
    if (used + block.length > maxChars) { out.push(`=== ${f} (${lines.length} lines): not included, the limit is reached; read it if you need it ===\n`); continue; }
    out.push(block);
    used += block.length;
  }
  if (!out.length && !fresh.length) return '';
  return [
    'The harness has read these files for you, as they are now. Do not read them again: work from this copy, and read another file only if the slice needs it.',
    ...out,
    fresh.length ? `New files (they do not exist yet): ${fresh.join(', ')}.` : '',
  ].filter(Boolean).join('\n');
}

// The whole-product check is a smoke run of the main journeys, not every criterion by hand: an
// independent tester writes journey tests over the whole spec right after it (the gate V-whole),
// and every slice's kept tests run again. PROTOCOL A31: open-ended "check everything" steps were
// where a weak model spent the most for the least.
const VERIFY_TASK = [
  'All slices of the plan are built. Before the product can be called done, check it as a whole:',
  `1. Start it exactly as ${PLAN_DIR}/design.md says it runs.`,
  `2. Walk the main journeys that cross features, end to end, as a user would (at most six; for example: sign up, log in, use what needs a login, log out). An independent tester checks every acceptance criterion right after you, so do not go through ${PLAN_DIR}/spec.md criterion by criterion.`,
  '3. Fix every bug you find with the smallest change, and keep what works working. Do not refactor or restyle.',
  '4. Make sure README.md says how to install and run it.',
  'Reply DONE with what you checked and what you fixed.',
].join('\n');

const REVIEW_TASK = [
  'You are a senior code reviewer. Review the whole repository against the specification in',
  `${PLAN_DIR}/spec.md, as if you will be paged when it breaks. Look for:`,
  '- bugs: wrong results, crashes, unhandled errors, broken flows between features;',
  '- security: injection (SQL, command, template), XSS, broken access control (one user reaching another\'s data, missing role checks), authentication and session flaws (secrets in code, tokens not verified or not expiring), CSRF on state-changing requests, missing input validation;',
  '- requirements of the spec that are missing or wrong.',
  'Report only what you can show: each finding needs a concrete failing case (the input or request, and the wrong result) or the exact spec line it violates, and the smallest fix. At most 10 findings, the most serious first. Change no file except the report.',
  '',
  `The report is ${PLAN_DIR}/review.json:`,
  '{"findings": [{"id": "R1", "severity": "high|medium|low", "category": "bug|security|spec|quality", "file": "<path>", "line": <n>, "failing_case": "<input -> wrong result>", "fix": "<smallest fix>"}]}',
  'How to work, because your budget of tool calls is small:',
  `1. First call: write ${PLAN_DIR}/review.json with {"findings": []}.`,
  '2. Read the server side, where the bugs and the security holes are: routes, middleware, authentication, data access, the schema; the largest of those files first, each once, whole. Do not read stylesheets, images or the design; read a view or a client script only to confirm a finding.',
  '3. Each time you have a finding, write it into the report at once (rewrite the file with the list so far), then read on. When your budget ends, the report as it stands is your review: findings you have not written down are lost.',
  'An empty list is a valid result. Reply DONE.',
].join('\n');

/** The review's task with the map of the repository, so it need not explore. */
const reviewTask = (files) => `${REVIEW_TASK}${files ? `\n\nFiles in the repository (lines):\n${files}` : ''}`;

const FIX_TASK = (findings) => [
  'A code review of the product found these problems. Fix each one with the smallest change that removes it, check the fix by running the failing case, and keep everything else working:',
  '',
  ...findings.map((f) => `- ${f.id} [${f.severity}, ${f.category}] ${f.file}${f.line ? `:${f.line}` : ''}: ${f.failing_case} -> fix: ${f.fix}`),
  '',
  'Reply DONE with what you changed for each.',
].join('\n');

const COMPARE_TASK = [
  `Read ${PLAN_DIR}/spec.md and ${PLAN_DIR}/design.md and look at the product. Compare it with the established products and open-source alternatives in its category, as a product-minded senior engineer:`,
  '- what users of those alternatives get that this product does not (features, quality, security, performance, accessibility, operations);',
  '- how far this product is from them;',
  '- the enhancements worth doing next, each with its value and its effort (S, M, L), most valuable first.',
  `Write ${PLAN_DIR}/alternatives.md with the sections "## Compared with", "## Gaps", "## Suggested enhancements". Change nothing else. Reply DONE.`,
].join('\n');

const PARALLEL_SLICE_TASK = (args) => [
  SLICE_TASK(args),
  '',
  'Other engineers are building other slices of this wave at the same time, each in their own copy of the repository; their work and yours will be merged afterwards. Change only what your slice needs, and add rather than rewrite shared files. When your slice works, review your own change once and improve it (edge cases, error handling, naming) before you reply DONE.',
  args.port ? `The other engineers run their copies on this machine too: when you start the app to try it, use port ${args.port} (for example PORT=${args.port}), never the default port, or you will be testing someone else's server.` : '',
].filter(Boolean).join('\n');

const MERGE_TASK = (sliceId, files) => [
  `Merging slice ${sliceId}, built in parallel with other slices, left conflicts in: ${files.join(', ')}.`,
  'Resolve every conflict so that the behaviour of both sides is kept (both routes, both pages, both styles), remove every conflict marker, then run: git add -A && git -c user.email=eccode@local -c user.name=eccode commit --no-edit',
  'Reply DONE.',
].join('\n');

// The lead's integration is bounded: make the merged code run, fix what the merge broke, remove
// real duplicates. The wave's criteria are checked right after by the independent tester (the
// wave's gate), so the lead does not test each one by hand, and working code is not rewritten.
const INTEGRATE_TASK = (wave, done, merge = null) => [
  `These slices were built in parallel by separate engineers and merged: ${wave.map((x) => `${x.id} "${x.title}" (${x.criteria.join(', ')})`).join('; ')}.`,
  done.length ? `Built before them: ${done.join(', ')}.` : '',
  ...(merge ? [
    'What the merge did, so you need not look for it:',
    ...Object.entries(merge.changed || {}).map(([id, files]) => `- ${id} changed: ${files.join(', ') || '(nothing)'}`),
    merge.shared && merge.shared.length ? `- Changed by more than one of them (the only places where the same thing can now be there twice): ${merge.shared.join(', ')}.` : '- No file was changed by more than one of them.',
    merge.auto && merge.auto.length ? `- Merged automatically, line by line, both sides kept: ${merge.auto.join(', ')}. Read these first: look for a line or block that is there twice, or in the wrong place.` : '',
  ] : []),
  'As the lead engineer, make them one body, in this order:',
  `1. Start the app as ${PLAN_DIR}/design.md says (with /tmp/with-app) and request the main page or route of each of these slices and one earlier feature, all in one command. Fix what the merge broke (the app not starting, a route, table or middleware defined twice, a broken layout or script).`,
  `2. ${merge ? 'In the files changed by more than one slice, where the same thing is now defined twice' : 'Where two of these slices define the same thing twice'} (the same helper, middleware, table, or style rule), keep one: at most five small edits. Do not read the files only one slice changed; do not restyle, rename or refactor code that works.`,
  '3. Start the app once more to see it still runs.',
  'An independent tester checks every acceptance criterion of these slices right after you, so do not test each criterion yourself. Reply DONE with what you fixed and unified.',
].filter(Boolean).join('\n');

/**
 * A step's soft budget of tool calls (the loop's softCalls): past it each tool result
 * tells the model to wrap up. Set from a run made without it (PROTOCOL A28, A31): slices
 * took 18 to 36 calls there, and one integration ran past 60 with no end in sight.
 */
function softCallsFor(label) {
  if (/^(spec|design|plan|review|compare)/.test(label)) return 20;
  if (/^merge-/.test(label)) return 15;
  if (/^integrate-/.test(label)) return 20; // c1: every integration reached 30 re-reading the merged code (A39)
  if (/^check-/.test(label)) return 20; // a slice's browser check written first (A53)
  if (/^final-fix/.test(label)) return 15; // one regression fix on the finished product (ROADMAP v3)
  if (/^checks-/.test(label)) return 12; // the checks of up to 4 slices, written at plan time with nothing to read (A57)
  if (/^checkfix-/.test(label)) return 15;
  return 45;
}

/** The hard budget behind it (the loop's hardCalls): twice the soft one. */
function hardCallsFor(label) {
  return 2 * softCallsFor(label);
}

/**
 * Waves of slices: the first slice (the walking skeleton) alone, then each slice
 * in the earliest wave after the slices it names in "after", at most
 * `maxParallel` slices a wave, and never in a wave with a slice that touches one
 * of its files (two engineers on one file make a conflict, or the same code twice).
 */
function waves(slices, maxParallel = 3) {
  const out = [];
  const waveOf = new Map();
  const files = (s) => new Set(Array.isArray(s.files) ? s.files : []);
  const shares = (s, wave) => { const f = files(s); return wave.some((o) => [...files(o)].some((x) => f.has(x))); };
  slices.forEach((s, i) => {
    let w = i === 0 ? 0 : 1;
    for (const d of Array.isArray(s.after) ? s.after : []) if (waveOf.has(d)) w = Math.max(w, waveOf.get(d) + 1);
    while (i > 0 && out[w] && (out[w].length >= maxParallel || w === 0 || shares(s, out[w]))) w += 1;
    (out[w] = out[w] || []).push(s);
    waveOf.set(s.id, w);
  });
  return out.filter(Boolean);
}

function git(cwd, args, opts = {}) {
  const { spawnSync } = require('child_process');
  return spawnSync('git', ['-c', 'user.email=eccode@local', '-c', 'user.name=eccode', ...args], { cwd, encoding: 'utf8', ...opts });
}

/** Commits whatever the working tree holds; returns the commit (null when there is no repository). */
function commitAll(cwd, message) {
  if (git(cwd, ['rev-parse', '--git-dir']).status !== 0) return null;
  git(cwd, ['add', '-A']);
  git(cwd, ['commit', '-q', '--allow-empty', '--no-verify', '-m', message]);
  return git(cwd, ['rev-parse', 'HEAD']).stdout.trim();
}

/**
 * A merge that left conflicts, tried again keeping both sides line by line (git's "union"
 * merge), for the files where that is what a person would do: two engineers who each added
 * their route to index.js, their rules to the stylesheet, their link to a page. Accepted only
 * if every file that had a conflict still parses where code can tell (JavaScript, JSON) and
 * holds no conflict marker; otherwise the tree is put back as it was before the merge and the
 * caller resolves the conflict another way. In run c1, four of the six parallel merges
 * conflicted, in index.js, the stylesheet and one view, and a model resolved each by hand
 * (55 calls, 0.42M tokens, PROTOCOL A39).
 * Returns the files merged this way, or null when it did not work (the merge is then aborted).
 */
function unionMerge(root, branch, files) {
  const dirOf = git(root, ['rev-parse', '--absolute-git-dir']).stdout.trim();
  const attr = path.join(dirOf, 'info', 'attributes');
  const before = fs.existsSync(attr) ? fs.readFileSync(attr, 'utf8') : null;
  const head = git(root, ['rev-parse', 'HEAD']).stdout.trim();
  const undo = () => { git(root, ['merge', '--abort']); git(root, ['reset', '-q', '--hard', head]); };
  // Never for a lockfile or anything not text a person edits.
  if (!files.length || files.some((f) => /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$|\.(png|jpe?g|gif|ico|woff2?|sqlite|db|pdf|zip)$/i.test(f))) return null;
  let ok = false;
  try {
    fs.mkdirSync(path.dirname(attr), { recursive: true });
    fs.writeFileSync(attr, `${before || ''}\n${files.map((f) => `${f.replace(/ /g, '[[:space:]]')} merge=union`).join('\n')}\n`);
    ok = git(root, ['merge', '-q', '--no-ff', '--no-edit', branch]).status === 0;
  } finally {
    if (before === null) fs.rmSync(attr, { force: true }); else fs.writeFileSync(attr, before);
  }
  if (!ok) { undo(); return null; }
  const { spawnSync } = require('child_process');
  for (const f of files) {
    const file = path.join(root, f);
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    let good = !/^(<<<<<<<|=======|>>>>>>>)( |$)/m.test(text);
    if (good && /\.(js|mjs|cjs)$/.test(f)) good = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' }).status === 0;
    if (good && /\.json$/.test(f)) { try { JSON.parse(text); } catch { good = false; } }
    if (!good) { undo(); return null; }
  }
  return files;
}

/**
 * A private copy of the repository for one slice's engineer (its installed
 * packages copied too). A copy left by a stopped run on the same base commit is
 * kept, with the engineer's work so far.
 */
function copyFor(root, sliceId, base = null) {
  const dest = `${root}-eccode-${sliceId}`;
  if (base && fs.existsSync(dest) && git(dest, ['rev-parse', 'HEAD']).stdout.trim() === base) return dest;
  fs.rmSync(dest, { recursive: true, force: true });
  git(path.dirname(root), ['clone', '-q', '--local', '--no-hardlinks', root, dest]);
  for (const d of ['node_modules', '.venv']) if (fs.existsSync(path.join(root, d)) && !fs.existsSync(path.join(dest, d))) fs.cpSync(path.join(root, d), path.join(dest, d), { recursive: true, verbatimSymlinks: true });
  return dest;
}

/**
 * Checkpoints. What a run has finished is written to the repository's git
 * directory after each step, so a run stopped by a restart, a fuse or a spent
 * budget continues where it stopped when it is started again on the same
 * brief: finished steps are not run again (an unfinished one is).
 */
function stateFile(root) {
  const g = git(root, ['rev-parse', '--absolute-git-dir']);
  return path.join(g.status === 0 ? path.join(g.stdout.trim(), 'eccode') : path.join(root, '.eccode'), 'pipeline-state.json');
}

function loadState(root, brief) {
  const hash = require('crypto').createHash('sha256').update(brief).digest('hex');
  const file = stateFile(root);
  const fresh = { brief: hash, resumes: 0, planDone: [], startHead: null, committed: false, steps: [], slices: [], done: [], wavesDone: 0, wave: null, verifyDone: [], verify: null, findings: [] };
  let state = fresh;
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (s && s.brief === hash) state = { ...fresh, ...s, resumes: (s.resumes || 0) + 1 };
  } catch { /* no checkpoint yet */ }
  const save = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(state, null, 2));
    fs.renameSync(`${file}.tmp`, file);
  };
  return { state, save, file };
}

/** The review's findings, checked: {findings, problems}. */
function checkReview(text) {
  let r;
  try {
    r = JSON.parse(text);
  } catch (err) {
    return { findings: null, problems: [`review.json is not valid JSON: ${err.message}`] };
  }
  const findings = Array.isArray(r && r.findings) ? r.findings : null;
  if (!findings) return { findings: null, problems: ['review.json needs a "findings" array (empty when nothing was found)'] };
  const problems = [];
  findings.forEach((f, i) => {
    if (!f || !f.id || !['high', 'medium', 'low'].includes(f.severity) || !f.failing_case || !f.fix) problems.push(`finding ${i + 1} needs "id", "severity" (high|medium|low), "failing_case" and "fix"`);
  });
  if (findings.length > 10) problems.push(`${findings.length} findings: at most 10, the most serious`);
  return { findings: problems.length ? null : findings, problems };
}

/** Where an expected behaviour of the alternatives study went: folded into a criterion, or not built. */
const BEHAVIOUR_DESTINATIONS = ['brief', 'assumption', 'enhancement', 'non-goal'];

/**
 * .eccode/plan/alternatives.md, checked (the weak-build study, and the comparison at the end of either build path).
 * The study (before the spec): "## Compared with", at least 3 products, each linked or the section marked
 * "(from memory)"; "## Expected behaviours", each ending "-> AC<n>|brief|assumption|enhancement|non-goal", every
 * AC<n> a criterion of the spec. With `final`: also "## Gaps" and "## Suggested enhancements", each
 * enhancement with "(effort S|M|L)"; the expected behaviours are then checked only when present.
 */
function checkAlternatives(text, ac, { final = false } = {}) {
  if (!text.trim()) return ['alternatives.md is missing or empty'];
  const section = (h) => { const m = new RegExp(`## ${h}[^\\n]*\\n([\\s\\S]*?)(?=\\n## |\\s*$)`).exec(text); return m ? m[1] : null; };
  const heading = (h) => (new RegExp(`## ${h}[^\\n]*`).exec(text) || [''])[0];
  const items = (s) => (s || '').split('\n').map((l) => /^\s*[-*]\s+(.+)$/.exec(l)).filter(Boolean).map((m) => m[1].trim());
  const problems = [];
  const compared = section('Compared with');
  if (compared === null) problems.push('the section "## Compared with" is missing');
  else {
    const products = items(compared);
    if (products.length < 3) problems.push(`"## Compared with" names ${products.length} product(s): at least 3 established products or open-source projects in the same category`);
    const bad = products.filter((p) => !/^[^:]+:\s*\S/.test(p));
    if (bad.length) problems.push(`in "## Compared with", write each as "- <product>: <what it is and who uses it>": ${bad.slice(0, 3).join(' | ')}`);
    if (products.length && !/https?:\/\//.test(compared) && !/from memory/i.test(heading('Compared with') + compared)) problems.push('"## Compared with" has no link: put each product\'s link after it, or write "(from memory)" after the heading when you could not search');
  }
  const expected = section('Expected behaviours');
  if (expected === null && !final) problems.push('the section "## Expected behaviours" is missing (what users of those products take for granted that the brief does not say)');
  if (expected !== null) {
    const behaviours = items(expected);
    if (!behaviours.length && !final) problems.push('"## Expected behaviours" lists none: name at least one thing users of those products take for granted');
    const ids = new Set(ac.map((a) => a.id));
    for (const b of behaviours) {
      const m = /(?:->|→)\s*([A-Za-z-]+\d*)\s*\.?\s*$/.exec(b);
      const dest = m ? m[1] : '';
      if (/^AC\d+$/.test(dest)) { if (!ids.has(dest)) problems.push(`"${b}": ${dest} is not a criterion of spec.md`); }
      else if (!BEHAVIOUR_DESTINATIONS.includes(dest.toLowerCase())) problems.push(`"${b}" must end with where it went: "-> AC<n>" (folded into that criterion), "-> brief", "-> assumption", "-> enhancement" (not built) or "-> non-goal"`);
    }
  }
  if (final) {
    if (section('Gaps') === null || !items(section('Gaps')).length) problems.push('"## Gaps" is missing or empty: what users of those products get that this product does not');
    const enh = section('Suggested enhancements');
    if (enh === null || !items(enh).length) problems.push('"## Suggested enhancements" is missing or empty');
    else {
      const bad = items(enh).filter((e) => !/\(\s*effort\s*:?\s*[SML]\s*\)/i.test(e));
      if (bad.length) problems.push(`each suggested enhancement ends with "(effort S)", "(effort M)" or "(effort L)": ${bad.slice(0, 3).join(' | ')}`);
    }
  }
  return problems;
}

/**
 * A valid plan made by code from the spec alone: the criteria in the spec's
 * order, in slices of at most MAX_CRITERIA_PER_SLICE, the first one the walking
 * skeleton, each after the one before (nothing is known of what they share, so
 * none is built in parallel). Used when the model's plan still fails its checks after the fixes:
 * a format problem in the plan must never stop the build.
 */
function fallbackPlan(ac) {
  const size = MAX_CRITERIA_PER_SLICE;
  const slices = [];
  for (let i = 0; i < ac.length; i += size) {
    const part = ac.slice(i, i + size);
    slices.push({ id: `S${slices.length + 1}`, title: slices.length ? `criteria ${part[0].id}-${part[part.length - 1].id}` : `walking skeleton and ${part[0].id}-${part[part.length - 1].id}`, criteria: part.map((a) => a.id), files: [], after: slices.length ? [`S${slices.length}`] : [] });
  }
  return { slices };
}

/** What the spec's criteria are: [{id, text}]. */
function criteriaOf(spec) {
  const out = [];
  const section = /## Acceptance criteria\s*\n([\s\S]*?)(?=\n## |\s*$)/.exec(spec);
  for (const l of (section ? section[1] : '').split('\n')) {
    const m = /^\s*-\s*(AC\d+)\s*:\s*(.+)$/.exec(l);
    if (m) out.push({ id: m[1], text: m[2].trim() });
  }
  return out;
}

function checkSpec(spec) {
  const problems = [];
  for (const h of ['## Goal', '## Acceptance criteria', '## Non-goals', '## Assumptions']) if (!spec.includes(h)) problems.push(`the section "${h}" is missing`);
  const ac = criteriaOf(spec);
  if (!ac.length) problems.push('no acceptance criterion in the form "- AC1: <behaviour>"');
  const seen = new Set();
  for (const a of ac) {
    if (seen.has(a.id)) problems.push(`${a.id} appears twice`);
    seen.add(a.id);
  }
  return problems;
}

function checkDesign(design, ac) {
  const problems = [];
  for (const h of ['## Stack', '## How it runs', '## Data model', '## Routes and pages', '## Files']) if (!design.includes(h)) problems.push(`the section "${h}" is missing`);
  const routes = (/## Routes and pages\s*\n([\s\S]*?)(?=\n## |\s*$)/.exec(design) || [])[1] || '';
  const missing = ac.filter((a) => !new RegExp(`\\b${a.id}\\b`).test(routes)).map((a) => a.id);
  if (missing.length) problems.push(`these criteria are not served by any route or page in "Routes and pages": ${missing.join(', ')}`);
  return problems;
}

function checkPlan(text, ac) {
  let plan;
  try {
    plan = JSON.parse(text);
  } catch (err) {
    return { problems: [`plan.json is not valid JSON: ${err.message}`], plan: null };
  }
  const problems = [];
  const slices = Array.isArray(plan && plan.slices) ? plan.slices : null;
  if (!slices || !slices.length) return { problems: ['plan.json needs a non-empty "slices" array'], plan: null };
  if (slices.length > maxSlicesFor(ac.length)) problems.push(`${slices.length} slices: at most ${maxSlicesFor(ac.length)}`);
  const count = new Map(ac.map((a) => [a.id, 0]));
  slices.forEach((s, i) => {
    if (!s || !s.id || !s.title || !Array.isArray(s.criteria)) { problems.push(`slice ${i + 1} needs "id", "title" and a "criteria" array`); return; }
    if (s.criteria.length > MAX_CRITERIA_PER_SLICE) problems.push(`${s.id} has ${s.criteria.length} criteria: at most ${MAX_CRITERIA_PER_SLICE}`);
    if (s.after !== undefined && !Array.isArray(s.after)) problems.push(`${s.id}: "after" must be an array of slice ids`);
    for (const d of Array.isArray(s.after) ? s.after : []) if (!slices.slice(0, i).some((e) => e && e.id === d)) problems.push(`${s.id} is after ${d}, which is not an earlier slice`);
    for (const c of s.criteria) {
      if (!count.has(c)) problems.push(`${s.id} names ${c}, which is not in the spec`);
      else count.set(c, count.get(c) + 1);
    }
  });
  const none = [...count].filter(([, n]) => n === 0).map(([c]) => c);
  const twice = [...count].filter(([, n]) => n > 1).map(([c]) => c);
  if (none.length) problems.push(`no slice builds ${none.join(', ')}`);
  if (twice.length) problems.push(`more than one slice builds ${twice.join(', ')}`);
  return { problems, plan: problems.length ? null : plan };
}

/**
 * Runs the whole path. `runStep({system, task, label, gate})` runs one
 * conversation (the harness's runTask with its tools and fuses; with a gate
 * when asked) and returns its result. Returns {stop, steps, slices, plan}.
 */
async function runPipeline({ root, brief, runStep, makeSliceGate, log = () => {}, maxFixes = 2, parallel = false, maxParallel = 3, verifySteps = true, sliceNote = null, gateEachSlice = false, checkFirst = null, planChecks = null, pack = null, finalCheck = null, seniorDefaults = false }) {
  const dir = path.join(root, PLAN_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const { state, save } = loadState(root, brief);
  // A resume is counted even if the run is stopped again before its first step ends.
  if (state.resumes) save();
  if (state.resumes) log({ type: 'resume', resumes: state.resumes, planDone: state.planDone, wavesDone: state.wavesDone, wave: state.wave, verifyDone: state.verifyDone });
  const steps = state.steps;
  const read = (f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : '');
  const out = (o) => { save(); return { ...o, steps, resumes: state.resumes }; };
  // A spent budget, a cancel or a broken endpoint stops the run where it is, to be resumed.
  // The item's own fuses too (A53): a step only gets what is left of them, so once they are spent
  // every later slice ran with 10 calls or a minute and was checkpointed as built.
  const fatal = (r) => r && ['ceiling', 'cancelled', 'api_error', 'fuse_calls', 'fuse_time'].includes(r.stop);

  // One planning step: write, check, and fix at most maxFixes times.
  async function planStep(label, task, check) {
    let r = await runStep({ system: SYSTEM(root), task, label });
    steps.push({ label, stop: r.stop });
    save();
    // A step ended by its budget of tool calls may have written its file all the same (a review
    // writes its findings as it goes): the file is checked like any other. In c1 the review was cut
    // at 40 calls and its 0.62M tokens were thrown away without a look at what it had (A38).
    // Any other stop that is not fatal (cut off, empty) may still have left a valid file (A53).
    if (fatal(r)) return { ok: false, stop: r.stop, reason: `${label}: ${r.stop}` };
    for (let i = 0; ; i++) {
      const problems = check();
      log({ type: 'plan_check', step: label, problems });
      if (!problems.length) return { ok: true };
      if (i >= maxFixes) return { ok: false, reason: `${label}: still failing its checks: ${problems.join('; ')}` };
      r = await runStep({ system: SYSTEM(root), task: `${task}\n\nThe file you wrote fails these checks:\n${problems.map((p) => `- ${p}`).join('\n')}\nFix it. Reply DONE.`, label: `${label}-fix${i + 1}` });
      steps.push({ label: `${label}-fix${i + 1}`, stop: r.stop });
      save();
      if (fatal(r)) return { ok: false, stop: r.stop, reason: `${label}-fix${i + 1}: ${r.stop}` };
    }
  }
  // A planning step finished in an earlier run is not run again.
  async function planOnce(label, task, check) {
    if (state.planDone.includes(label)) return { ok: true };
    // A file this run's own step wrote before it was stopped, and that passes its checks, is kept:
    // the step is not paid for twice. (A file from another brief is never kept.)
    let kept = false;
    const wrote = state.resumes > 0 && state.steps.some((st) => st.label === label && st.stop === 'done');
    try { kept = wrote && fs.existsSync(path.join(dir, FILE_OF[label])) && !check().length; } catch (_) { kept = false; }
    if (kept) { log({ type: 'plan_check', step: label, problems: [], kept: true }); state.planDone.push(label); save(); return { ok: true }; }
    const s = await planStep(label, task, check);
    if (s.ok) { state.planDone.push(label); save(); }
    return s;
  }

  let s = await planOnce('spec', SPEC_TASK(brief, { seniorDefaults }), () => checkSpec(read('spec.md')));
  if (fatal(s)) return out({ stop: s.stop, reason: s.reason });
  if (!s.ok) return out({ stop: 'plan_failed', reason: s.reason });
  const ac = criteriaOf(read('spec.md'));
  s = await planOnce('design', DESIGN_TASK, () => checkDesign(read('design.md'), ac));
  if (fatal(s)) return out({ stop: s.stop, reason: s.reason });
  if (!s.ok) {
    // A design with every section, whose only fault is criteria not named under "Routes and pages"
    // (a schema, a style rule), is good enough to build from: the plan step gives every criterion a
    // slice anyway. Stopping here left a whole build for a person to restart (A66, MiniMax mm1).
    const left = checkDesign(read('design.md'), ac);
    if (!left.length || !left.every((p) => /^these criteria are not served/.test(p))) return out({ stop: 'plan_failed', reason: s.reason });
    log({ type: 'plan_check', step: 'design', problems: left, accepted: true });
    state.planDone.push('design');
    save();
  }
  let plan = null;
  const need = Math.ceil(ac.length / MAX_CRITERIA_PER_SLICE);
  s = await planOnce('plan', `${planTask(ac.length)}\nThe spec has ${ac.length} criteria, so the plan needs at least ${need} slices.`, () => {
    const c = checkPlan(read('plan.json'), ac);
    plan = c.plan;
    return c.problems.length && c.problems.some((p) => /criteria: at most/.test(p)) ? [...c.problems, `split the big slices into consecutive smaller ones: ${ac.length} criteria need at least ${need} slices of at most ${MAX_CRITERIA_PER_SLICE}`] : c.problems;
  });
  if (fatal(s)) return out({ stop: s.stop, reason: s.reason });
  if (!s.ok) {
    if (!ac.length) return out({ stop: 'plan_failed', reason: s.reason });
    plan = fallbackPlan(ac);
    fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan, null, 2) + '\n');
    log({ type: 'plan_fallback', reason: s.reason, slices: plan.slices.length });
    steps.push({ label: 'plan-fallback', stop: 'done' });
    state.planDone.push('plan');
    save();
  }
  if (!plan) plan = checkPlan(read('plan.json'), ac).plan || fallbackPlan(ac);
  log({ type: 'plan', criteria: ac.length, slices: plan.slices.map((x) => ({ id: x.id, title: x.title, criteria: x.criteria })) });

  const design = read('design.md');
  // The brief stays on disk for any step that wants it; slice tasks do not carry it.
  if (!fs.existsSync(path.join(dir, 'brief.md'))) fs.writeFileSync(path.join(dir, 'brief.md'), brief.endsWith('\n') ? brief : `${brief}\n`);
  const criteriaFor = (slice) => slice.criteria.map((c) => ac.find((a) => a.id === c)).filter(Boolean);
  const done = state.done;
  const slices = state.slices;
  const finished = () => new Set(slices.map((x) => x.id));
  if (!state.startHead) { state.startHead = git(root, ['rev-parse', '--verify', '-q', 'HEAD']).stdout.trim() || null; save(); }
  const sliceText = (slice) => `${slice.id} "${slice.title}": ${slice.criteria.map((c) => `${c}: ${(ac.find((a) => a.id === c) || {}).text || ''}`).join(' | ')}`;
  const allWaves = waves(plan.slices, parallel ? maxParallel : 1);
  log({ type: 'waves', waves: allWaves.map((w) => w.map((x) => x.id)) });
  // Checks written first (A53, --gates frozen): a short step writes the slice's browser check before
  // the slice is built; after the slice's gate, one fresh step may fix the check or the app.
  state.checks = state.checks || {};
  // Checks written once, at plan time, from the plan only (A57, --check-time plan): one step per group
  // of slices, in a copy that holds .eccode/plan/ and nothing else, so a check is written as in a
  // full build, before any code. A valid check waits in .eccode/planned/ until its slice starts.
  state.planChecks = state.planChecks || [];
  const plannedFile = (id) => path.join(root, planChecks ? planChecks.dir : '.eccode/planned', `${id}.json`);
  if (planChecks) {
    const todo = plan.slices.filter((x) => !finished().has(x.id) && !state.checks[x.id]);
    for (let i = 0; i < todo.length; i += planChecks.size || 4) {
      const group = todo.slice(i, i + (planChecks.size || 4));
      const label = `checks-${group[0].id}`;
      if (state.planChecks.includes(label)) continue;
      const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'eccode-plan-'));
      fs.mkdirSync(path.join(copy, PLAN_DIR), { recursive: true });
      for (const f of ['brief.md', 'spec.md', 'design.md', 'plan.json']) if (fs.existsSync(path.join(dir, f))) fs.copyFileSync(path.join(dir, f), path.join(copy, PLAN_DIR, f));
      const items = group.map((x) => ({ id: x.id, slice: x, criteria: criteriaFor(x) }));
      const r = await runStep({ root: copy, system: SYSTEM(copy), task: planChecks.task({ design, items, done }), label, gate: planChecks.gate({ items: items.map((x) => ({ id: x.id, criteria: x.criteria.map((c) => c.id) })) }) });
      steps.push({ label, stop: r.stop });
      if (fatal(r)) { fs.rmSync(copy, { recursive: true, force: true }); return out({ stop: r.stop, slices, plan }); }
      const valid = (r.gate && r.gate.valid) || [];
      fs.mkdirSync(path.join(root, planChecks.dir), { recursive: true });
      for (const id of valid) fs.copyFileSync(path.join(copy, '.eccode/smoke', `${id}.json`), plannedFile(id));
      log({ type: 'plan_checks', label, ids: group.map((x) => x.id), valid, gate: r.gate || null });
      fs.rmSync(copy, { recursive: true, force: true });
      state.planChecks.push(label);
      save();
    }
  }
  async function checkStep(slice) {
    if (!checkFirst || state.checks[slice.id]) return null;
    // A check written at plan time goes into place as its slice starts; without one the slice's own
    // check step runs as before, so no slice is built without a check.
    if (planChecks && fs.existsSync(plannedFile(slice.id))) {
      fs.mkdirSync(path.join(root, '.eccode/smoke'), { recursive: true });
      fs.copyFileSync(plannedFile(slice.id), path.join(root, '.eccode/smoke', `${slice.id}.json`));
      state.checks[slice.id] = { stop: 'planned', gate: null };
      log({ type: 'plan_check_used', id: slice.id });
      save();
      return null;
    }
    const label = `check-${slice.id}`;
    const r = await runStep({ system: SYSTEM(root), task: checkFirst.task({ design, slice, criteria: criteriaFor(slice), done, files: repoMap(root), root }), label, gate: checkFirst.gate({ id: slice.id, criteria: criteriaFor(slice).map((c) => c.id) }) });
    steps.push({ label, stop: r.stop });
    if (fatal(r)) return r;
    state.checks[slice.id] = { stop: r.stop, gate: r.gate || null };
    save();
    return null;
  }
  async function fixStep(slice, r) {
    const g = r.gate;
    if (!checkFirst || !g || g.kind !== 'smoke' || g.resolved || !(g.failed || []).length) return r;
    const label = `checkfix-${slice.id}`;
    const f = await runStep({ system: SYSTEM(root), task: checkFirst.fixTask({ slice, criteria: criteriaFor(slice), failed: g.failed, output: g.output, said: r.finalText, root }), label, gate: makeSliceGate({ id: slice.id, text: sliceText(slice), rounds: 0 }), fix: slice.id });
    steps.push({ label, stop: f.stop });
    if (fatal(f)) return f;
    return { ...r, gate: f.gate ? { ...f.gate, fixed: true, before: g.failed } : g };
  }
  // One slice built in the main repository under its gate; a fatal stop leaves it to be built again.
  async function buildHere(slice, label, extra = {}) {
    const c = await checkStep(slice);
    if (c) return c;
    let r = await runStep({
      system: SYSTEM(root),
      task: SLICE_TASK({ design, slice, index: plan.slices.indexOf(slice), total: plan.slices.length, done, criteria: criteriaFor(slice), files: repoMap(root), note: [sliceNote ? sliceNote(slice.id, root) : '', pack ? packFiles(root, [...(slice.files || []), `.eccode/smoke/${slice.id}.json`], pack) : ''].filter(Boolean).join('\n\n') }),
      label,
      gate: makeSliceGate ? makeSliceGate({ id: slice.id, text: sliceText(slice) }) : null,
    });
    steps.push({ label, stop: r.stop });
    if (fatal(r)) return r;
    r = await fixStep(slice, r);
    if (fatal(r)) return r;
    slices.push({ id: slice.id, stop: r.stop, gate: r.gate || null, ...extra });
    done.push(`${slice.id} "${slice.title}"`);
    save();
    return r;
  }
  for (const [wi, wave] of allWaves.entries()) {
    if (wi < state.wavesDone) continue;
    if (wave.length === 1 || !parallel) {
      for (const slice of wave) {
        if (finished().has(slice.id)) continue;
        const r = await buildHere(slice, `slice-${slice.id}`);
        if (fatal(r)) return out({ stop: r.stop, slices, plan });
      }
      state.wavesDone = wi + 1;
      save();
      continue;
    }
    // Engineers in parallel, each in its own copy from the same commit.
    let w = state.wave && state.wave.index === wi ? state.wave : null;
    if (!w) {
      const base = commitAll(root, `eccode pipeline: before wave ${wi + 1}`);
      w = state.wave = { index: wi, base, built: {}, integrated: false, later: [] };
      state.committed = true;
      save();
    } else if (!w.integrated) {
      // A wave stopped before its integration starts again from its base; finished slices are kept.
      git(root, ['merge', '--abort']);
      git(root, ['reset', '-q', '--hard', w.base]);
      git(root, ['clean', '-q', '-fd']);
      log({ type: 'wave_resumed', wave: wi + 1, built: Object.keys(w.built) });
    }
    if (!w.integrated) {
      const built = await Promise.all(wave.map(async (slice, k) => {
        const branch = `eccode/slice-${slice.id}`;
        if (w.built[slice.id] && git(root, ['rev-parse', '-q', '--verify', branch]).status === 0) return { slice, r: { stop: w.built[slice.id] } };
        const copy = copyFor(root, slice.id, w.base);
        const index = plan.slices.indexOf(slice);
        const r = await runStep({ root: copy, system: SYSTEM(copy), task: PARALLEL_SLICE_TASK({ design, slice, index, total: plan.slices.length, done, criteria: criteriaFor(slice), files: repoMap(copy), port: 4100 + 10 * k, note: sliceNote ? sliceNote(slice.id) : '' }), label: `slice-${slice.id}`, gate: gateEachSlice && makeSliceGate ? makeSliceGate({ id: slice.id, text: sliceText(slice) }) : null });
        steps.push({ label: `slice-${slice.id}`, stop: r.stop });
        if (fatal(r)) { save(); return { slice, r }; }
        commitAll(copy, `eccode pipeline: slice ${slice.id}`);
        git(root, ['fetch', '-q', copy, `+HEAD:refs/heads/${branch}`]);
        fs.rmSync(copy, { recursive: true, force: true });
        w.built[slice.id] = r.stop;
        save();
        return { slice, r };
      }));
      if (built.some(({ r }) => fatal(r))) return out({ stop: built.find(({ r }) => fatal(r)).r.stop, slices, plan });
      // The lead merges them one by one; a conflict is resolved, or the slice is rebuilt after the wave.
      const later = [];
      // What each slice changed, and what was merged how: the lead is told, so it need not look.
      const mergeInfo = { changed: {}, shared: [], auto: [] };
      for (const { slice } of built) {
        const branch = `eccode/slice-${slice.id}`;
        mergeInfo.changed[slice.id] = git(root, ['diff', '--name-only', `${w.base}...${branch}`]).stdout.split('\n').filter((f) => f && !f.startsWith('.eccode/'));
        const m = git(root, ['merge', '-q', '--no-ff', '--no-edit', branch]);
        if (m.status !== 0) {
          const files = git(root, ['diff', '--name-only', '--diff-filter=U']).stdout.split('\n').filter(Boolean);
          // First without a model: both sides kept, line by line, where the result still parses.
          git(root, ['merge', '--abort']);
          const auto = unionMerge(root, branch, files);
          if (auto) {
            mergeInfo.auto.push(...auto.filter((f) => !mergeInfo.auto.includes(f)));
            log({ type: 'merged', slice: slice.id, auto });
            continue;
          }
          git(root, ['merge', '-q', '--no-ff', '--no-edit', branch]);
          const r = await runStep({ system: SYSTEM(root), task: MERGE_TASK(slice.id, files), label: `merge-${slice.id}` });
          steps.push({ label: `merge-${slice.id}`, stop: r.stop });
          const left = git(root, ['diff', '--name-only', '--diff-filter=U']).stdout.trim() || git(root, ['grep', '-l', '-E', '^(<<<<<<<|>>>>>>>) ']).stdout.trim();
          if (left || git(root, ['rev-parse', '-q', '--verify', 'MERGE_HEAD']).status === 0) {
            git(root, ['merge', '--abort']);
            later.push(slice);
            log({ type: 'merge_failed', slice: slice.id, files });
            continue;
          }
        }
        log({ type: 'merged', slice: slice.id });
      }
      // The lead makes the wave one body, under the gate for all its criteria.
      const merged = wave.filter((x) => !later.includes(x));
      if (merged.length) {
        for (const x of later) delete mergeInfo.changed[x.id];
        const counts = new Map();
        for (const files of Object.values(mergeInfo.changed)) for (const f of files) counts.set(f, (counts.get(f) || 0) + 1);
        mergeInfo.shared = [...counts].filter(([, n]) => n > 1).map(([f]) => f);
        const r = await runStep({
          system: SYSTEM(root),
          task: INTEGRATE_TASK(merged, done, mergeInfo),
          label: `integrate-W${wi + 1}`,
          gate: makeSliceGate ? makeSliceGate({ id: `W${wi + 1}`, text: merged.map(sliceText).join(' || ') }) : null,
        });
        steps.push({ label: `integrate-W${wi + 1}`, stop: r.stop });
        if (fatal(r)) return out({ stop: r.stop, slices, plan });
        for (const x of merged) {
          slices.push({ id: x.id, stop: w.built[x.id] === 'done' && r.stop === 'done' ? 'done' : r.stop, gate: r.gate || null, wave: wi + 1 });
          done.push(`${x.id} "${x.title}"`);
        }
      }
      w.integrated = true;
      w.later = later.map((x) => x.id);
      save();
    }
    // What could not be merged is built again, here, on the integrated code.
    for (const slice of wave.filter((x) => w.later.includes(x.id))) {
      if (finished().has(slice.id)) continue;
      const r = await buildHere(slice, `slice-${slice.id}-again`, { rebuilt: true });
      if (fatal(r)) return out({ stop: r.stop, slices, plan });
    }
    state.wavesDone = wi + 1;
    state.wave = null;
    save();
  }
  // The item ends as it began for whoever measures it: one uncommitted change on its starting commit.
  if (state.committed && state.startHead) git(root, ['reset', '-q', '--soft', state.startHead]);

  // Final verification (ROADMAP v3, "always tested before done"): the harness itself runs every
  // slice's check on the finished product. Green costs no model turn. A failure gets one fresh fix step
  // (the checks stay frozen: each passed when its slice was built, so a failure now is a regression),
  // then the checks run again. What ran and what failed goes into the result and the report.
  if (finalCheck && !state.final) {
    let rep = await finalCheck();
    const first = { ran: rep.ran || [], failed: rep.failed || [] };
    let fix = null;
    if (first.failed.length) {
      const label = 'final-fix';
      const f = await runStep({ system: SYSTEM(root), task: FINAL_FIX_TASK({ failed: first.failed, output: rep.output || '', planned: Boolean(finalCheck.planned) }), label, gate: makeSliceGate ? makeSliceGate({ id: 'V-final', text: 'every check', rounds: 1 }) : null });
      steps.push({ label, stop: f.stop });
      if (fatal(f)) return out({ stop: f.stop, slices, plan });
      fix = f.stop;
      rep = await finalCheck();
    }
    state.final = { ran: rep.ran || [], failed: rep.failed || [], first, fix, resolved: !(rep.failed || []).length };
    log({ type: 'final_check', ...state.final });
    save();
  }
  const final = state.final || null;
  // Verify: the whole product, then a review, its fixes, and a comparison; then the report.
  const verify = state.verify || (state.verify = { whole: null, review: null, fix: null, compare: null });
  // Without the Verify stage (an ablation: what do the slices alone give?) the report is written from the slices.
  if (!verifySteps) {
    fs.writeFileSync(path.join(dir, 'build-report.md'), report({ spec: read('spec.md'), ac, plan, slices, verify, findings: [], alternatives: '', final }));
    return out({ stop: slices.every((x) => x.stop === 'done') ? 'done' : 'slices_incomplete', slices, plan, verify, final });
  }
  const vdone = state.verifyDone;
  const all = ac.map((a) => `${a.id}: ${a.text}`).join(' | ');
  if (!vdone.includes('whole')) {
    const r = await runStep({
      system: SYSTEM(root),
      task: VERIFY_TASK,
      label: 'verify',
      gate: makeSliceGate ? makeSliceGate({ id: 'V-whole', text: `The whole product, every criterion and the user journeys that cross features: ${all}` }) : null,
    });
    steps.push({ label: 'verify', stop: r.stop });
    if (fatal(r)) return out({ stop: r.stop, slices, plan, verify: { ...verify, whole: { stop: r.stop, gate: r.gate || null } } });
    verify.whole = { stop: r.stop, gate: r.gate || null };
    vdone.push('whole');
    save();
  }

  if (!vdone.includes('review')) {
    const reviewOk = await planStep('review', reviewTask(repoMap(root)), () => checkReview(read('review.json')).problems);
    if (fatal(reviewOk)) return out({ stop: reviewOk.stop, slices, plan, verify });
    state.findings = reviewOk.ok ? checkReview(read('review.json')).findings : [];
    verify.review = { ok: reviewOk.ok, findings: state.findings.length, serious: state.findings.filter((f) => f.severity !== 'low').length, reason: reviewOk.reason || null };
    vdone.push('review');
    save();
  }
  const findings = state.findings;
  const serious = findings.filter((f) => f.severity !== 'low');
  if (serious.length && !vdone.includes('fix')) {
    const r = await runStep({
      system: SYSTEM(root),
      task: FIX_TASK(serious),
      label: 'fix',
      gate: makeSliceGate ? makeSliceGate({ id: 'V-review-fixes', text: serious.map((f) => `${f.id}: after the fix, ${f.failing_case} no longer happens (${f.category})`).join(' | ') }) : null,
    });
    steps.push({ label: 'fix', stop: r.stop });
    if (fatal(r)) return out({ stop: r.stop, slices, plan, verify });
    verify.fix = { stop: r.stop, gate: r.gate || null, findings: serious.map((f) => f.id) };
    vdone.push('fix');
    save();
  }

  if (!vdone.includes('compare')) {
    const cmp = await planStep('compare', COMPARE_TASK, () => (/## Suggested enhancements/.test(read('alternatives.md')) ? [] : ['alternatives.md needs the section "## Suggested enhancements"']));
    if (fatal(cmp)) return out({ stop: cmp.stop, slices, plan, verify });
    verify.compare = { ok: cmp.ok };
    vdone.push('compare');
    save();
  }

  fs.writeFileSync(path.join(dir, 'build-report.md'), report({ spec: read('spec.md'), ac, plan, slices, verify, findings, alternatives: read('alternatives.md') }));
  const built = slices.every((x) => x.stop === 'done');
  return out({ stop: built ? 'done' : 'slices_incomplete', slices, plan, verify });
}

/** The final report, written by code from what the steps recorded. */
function report({ spec, ac, plan, slices, verify, findings, alternatives, final = null }) {
  // By the kind of gate (A53): a browser-check gate has no kept test files, and names what it ran.
  const gateLine = (g) => {
    if (!g) return 'no gate';
    if (g.kind === 'smoke') {
      if (!g.ran || !g.ran.length) return g.missing ? 'no browser check written' : 'no browser check ran';
      return g.resolved ? `browser checks pass (${g.ran.join(', ')})` : `browser checks still failing: ${(g.failed || []).join(', ') || 'see the transcript'}`;
    }
    return g.resolved ? `acceptance tests pass (${g.qaTests} kept test files)` : `still failing: ${(g.qaFailed || []).slice(0, 5).join('; ') || 'see the transcript'}`;
  };
  const assumptions = (/## Assumptions\s*\n([\s\S]*?)(?=\n## |\s*$)/.exec(spec) || [])[1] || '';
  const sliceOf = (id) => plan.slices.find((x) => x.criteria.includes(id));
  const resultOf = (id) => { const s = sliceOf(id); const r = s && slices.find((x) => x.id === s.id); return r ? `${gateLine(r.gate)}${r.stop && r.stop !== 'done' ? ` (step ended: ${r.stop})` : ''}` : 'not built'; };
  return [
    '# Project report',
    '',
    '## Acceptance criteria',
    ...ac.map((a) => `- ${a.id} (${(sliceOf(a.id) || {}).id || '-'}): ${a.text} — ${resultOf(a.id)}`),
    '',
    '## Final verification (the harness ran every check on the finished product)',
    final ? `- ${final.ran.length} checks ran (${final.ran.join(', ') || 'none'}): ${final.failed.length ? `still failing: ${final.failed.join(', ')}` : 'all pass'}${final.first.failed.length ? `; failing at first: ${final.first.failed.join(', ')}, then a fix step (${final.fix})` : ''}` : '- not run',
    '',
    '## Whole-product verification',
    `- ${verify.whole ? `${verify.whole.stop}; ${gateLine(verify.whole.gate)}` : 'not run'}`,
    '',
    '## Code review',
    ...(findings.length ? findings.map((f) => `- ${f.id} [${f.severity}, ${f.category}] ${f.file || ''}${f.line ? `:${f.line}` : ''}: ${f.failing_case} — ${f.severity === 'low' ? 'open (low)' : verify.fix ? `fix step: ${gateLine(verify.fix.gate)}` : 'open'}`) : ['- no findings']),
    '',
    '## Assumptions',
    assumptions.trim() || '- none',
    '',
    '## Compared with alternatives, and suggested enhancements',
    alternatives.trim() || '(not written)',
    '',
  ].join('\n');
}

module.exports = { SENIOR_DEFAULTS, checkAlternatives, BEHAVIOUR_DESTINATIONS, FINAL_FIX_TASK, packFiles, unionMerge, reviewTask, BIG_FILE, maxSlicesFor, planTask, runPipeline, loadState, stateFile, repoMap, softCallsFor, hardCallsFor, waves, fallbackPlan, criteriaOf, checkSpec, checkDesign, checkPlan, checkReview, report, SPEC_TASK, DESIGN_TASK, PLAN_TASK, SLICE_TASK, VERIFY_TASK, REVIEW_TASK, FIX_TASK, COMPARE_TASK, INTEGRATE_TASK, PLAN_DIR, SYSTEM, BATCH_NOTE, withBatch };
