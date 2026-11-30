'use strict';
// Browser checks as data (PROTOCOL A55). The check step writes .eccode/smoke/<id>.json; this fixed
// runner carries it out, so a weak model writes no test code (round 3's costliest bugs were in check
// code). Run as: URL=http://... node check-run.js <file.json>   (exit 0 = all flows pass)
//
// { "start": "<command that starts the app on a fresh database on $PORT>",
//   "flows": [ { "name": "...", "criteria": ["AC1"], "steps": [ {"goto": "/login"}, ... ] } ],
//   "skip": { "AC9": "why no browser shows it" } }

const ACTIONS = ['goto', 'fill', 'click', 'press', 'select', 'check', 'reload', 'waitFor', 'expectText', 'expectVisible', 'expectHidden', 'expectCount', 'expectUrl', 'expectValue', 'request', 'acceptDialogs'];
const KNOWN = new Set([...ACTIONS, 'value', 'equals', 'contains', 'not', 'min', 'max', 'is', 'key', 'method', 'json', 'form', 'expectStatus', 'save', 'expectJson', 'note']);
const MAX_FLOWS = 12;
const MAX_STEPS = 40;

/** The step's action (its one action key), or null. */
function actionOf(step) {
  const keys = Object.keys(step || {}).filter((k) => ACTIONS.includes(k));
  return keys.length === 1 ? keys[0] : null;
}

/** Problems of a check spec, as short lines (empty when it is well formed). */
function validate(spec) {
  const out = [];
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return ['the file is not a JSON object'];
  if (typeof spec.start !== 'string' || !spec.start.trim()) out.push('"start" must be the command that starts the app on a fresh database on $PORT');
  if (!Array.isArray(spec.flows)) return [...out, '"flows" must be a list'];
  if (spec.flows.length > MAX_FLOWS) out.push(`at most ${MAX_FLOWS} flows`);
  if (spec.skip !== undefined && (typeof spec.skip !== 'object' || Array.isArray(spec.skip))) out.push('"skip" must map a criterion id to why no browser shows it');
  spec.flows.forEach((f, i) => {
    const at = `flow ${i + 1}${f && f.name ? ` "${f.name}"` : ''}`;
    if (!f || typeof f.name !== 'string') out.push(`${at}: needs a "name"`);
    if (!f || !Array.isArray(f.criteria) || !f.criteria.length) out.push(`${at}: "criteria" must list the criterion ids it checks`);
    if (!f || !Array.isArray(f.steps) || !f.steps.length) { out.push(`${at}: "steps" must be a non-empty list`); return; }
    if (f.steps.length > MAX_STEPS) out.push(`${at}: at most ${MAX_STEPS} steps`);
    f.steps.forEach((s, j) => {
      const a = actionOf(s);
      if (!a) { out.push(`${at} step ${j + 1}: exactly one of ${ACTIONS.join(', ')}; got ${JSON.stringify(s).slice(0, 120)}`); return; }
      const unknown = Object.keys(s).filter((k) => !KNOWN.has(k));
      if (unknown.length) out.push(`${at} step ${j + 1}: unknown key ${unknown.join(', ')}`);
      if (['fill', 'select'].includes(a) && s.value === undefined) out.push(`${at} step ${j + 1}: ${a} needs "value"`);
      if (a === 'press' && !s.key) out.push(`${at} step ${j + 1}: press needs "key"`);
      if (s.not !== undefined && !['expectText', 'expectVisible', 'waitFor', 'expectHidden'].includes(a)) out.push(`${at} step ${j + 1}: "not" works only with expectText, expectVisible and expectHidden`);
      if (a === 'expectText' && s.equals === undefined && s.contains === undefined) out.push(`${at} step ${j + 1}: expectText needs "equals" or "contains"`);
      if (a === 'expectValue' && s.equals === undefined) out.push(`${at} step ${j + 1}: expectValue needs "equals"`);
      if (a === 'expectCount' && s.is === undefined && s.min === undefined && s.max === undefined) out.push(`${at} step ${j + 1}: expectCount needs "is", "min" or "max"`);
      if (a === 'expectUrl' && s.equals === undefined && s.contains === undefined) out.push(`${at} step ${j + 1}: expectUrl needs "equals" or "contains"`);
    });
  });
  return out;
}

/** The element ids and classes the selectors of a spec name (to check they are not invented). */
function names(spec) {
  const ids = new Set();
  const classes = new Set();
  const sels = [];
  for (const f of (spec && spec.flows) || []) for (const s of f.steps || []) {
    const a = actionOf(s);
    if (a && !['goto', 'reload', 'request', 'acceptDialogs', 'expectUrl'].includes(a) && typeof s[a] === 'string') sels.push(s[a]);
  }
  for (const sel of sels) {
    // Quoted parts (attribute values, :has-text("...")) are texts, not names.
    // A name built from a saved value (#order_${oid}) is not checked.
    const bare = sel.replace(/"[^"]*"|'[^']*'/g, '').replace(/[#.]?[\w-]*\$\{\w+\}[\w-]*/g, '');
    for (const m of bare.matchAll(/#([A-Za-z_][\w-]*)/g)) ids.add(m[1]);
    for (const m of bare.matchAll(/\.([A-Za-z_][\w-]*)/g)) classes.add(m[1]);
  }
  return { ids: [...ids], classes: [...classes] };
}

/** ${run} and ${saved names} in a value. */
function fill(v, vars) {
  if (typeof v === 'string') return v.replace(/\$\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m));
  if (Array.isArray(v)) return v.map((x) => fill(x, vars));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x, vars)]));
  return v;
}

/** A value at a simple path in JSON: "id", "order.id", "items.0.id". */
function pick(obj, p) {
  return String(p).replace(/^\$\.?/, '').split('.').filter(Boolean).reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

const show = (s) => JSON.stringify(s).slice(0, 200);
const clip = (s, n = 160) => { const t = String(s).replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}...` : t; };

/** Run one step; resolves to null (passed) or { expected, saw }. */
async function step(page, context, s, vars, base, timeout) {
  const a = actionOf(s);
  const x = fill(s, vars);
  const sel = x[a];
  const loc = typeof sel === 'string' ? page.locator(sel).first() : null;
  const visible = async () => { try { await loc.waitFor({ state: 'visible', timeout }); return true; } catch { return false; } };
  const textOf = async () => clip(await loc.innerText({ timeout: 1000 }).catch(() => '(no such element)'));
  const settle = (fn, ok) => (async () => { const end = Date.now() + timeout; let last; while (true) { last = await fn(); if (ok(last)) return { ok: true, last }; if (Date.now() > end) return { ok: false, last }; await new Promise((r) => setTimeout(r, 150)); } })();
  switch (a) {
    case 'goto': {
      const url = new URL(sel, base).toString();
      let r = await page.goto(url, { waitUntil: 'load', timeout }).catch((e) => ({ err: e }));
      // A navigation the page started itself (a login that redirects by script) can abort this one: the
      // runner lets it finish and goes again, once (round 5: correct apps failed here).
      if (r && r.err && /ERR_ABORTED|interrupted by another navigation|frame was detached/i.test(r.err.message)) {
        await page.waitForLoadState('load', { timeout }).catch(() => {});
        r = await page.goto(url, { waitUntil: 'load', timeout }).catch((e) => ({ err: e }));
      }
      if (r && r.err) return { expected: `page ${sel} to load`, saw: clip(r.err.message) };
      return null;
    }
    case 'reload': await page.reload({ waitUntil: 'load', timeout }); return null;
    case 'acceptDialogs': page.on('dialog', (d) => d.accept().catch(() => {})); return null;
    case 'fill': case 'select': case 'check': case 'click': case 'press': {
      if (!(await visible())) return { expected: `${sel} to be on the page`, saw: 'no visible element' };
      try {
        if (a === 'fill') await loc.fill(String(x.value), { timeout });
        else if (a === 'select') await loc.selectOption(String(x.value), { timeout });
        else if (a === 'check') await loc.check({ timeout });
        else if (a === 'press') await loc.press(String(x.key), { timeout });
        else await loc.click({ timeout });
        if (a === 'click' || a === 'press') {
          await page.waitForLoadState('load', { timeout }).catch(() => {});
          // What the click set off (a request, then a redirect by script) settles before the next step.
          await page.waitForLoadState('networkidle', { timeout: Math.min(timeout, 3000) }).catch(() => {});
        }
      } catch (e) { return { expected: `${a} on ${sel} to work`, saw: clip(e.message) }; }
      return null;
    }
    case 'waitFor': case 'expectVisible':
      // "not": true on a visibility step means hidden (round 5: a check wrote it so, the runner ignored it).
      if (!x.not) return (await visible()) ? null : { expected: `${sel} visible`, saw: 'not visible' };
    // falls through
    case 'expectHidden': {
      const r = await settle(async () => page.locator(sel).first().isVisible().catch(() => false), (v) => !v);
      return r.ok ? null : { expected: `${sel} not visible`, saw: 'visible' };
    }
    case 'expectText': {
      if (!(await visible())) return { expected: `${sel} with text ${x.equals !== undefined ? `"${x.equals}"` : `containing "${x.contains}"`}`, saw: 'no visible element' };
      const want = (t) => (x.equals !== undefined ? t === String(x.equals).trim() : t.includes(String(x.contains)));
      const r = await settle(async () => (await loc.innerText().catch(() => '')).replace(/\s+/g, ' ').trim(), (t) => (x.not ? !want(t) : want(t)));
      return r.ok ? null : { expected: `${sel} text ${x.not ? 'not ' : ''}${x.equals !== undefined ? `= "${x.equals}"` : `containing "${x.contains}"`}`, saw: `"${clip(r.last)}"` };
    }
    case 'expectValue': {
      const r = await settle(async () => page.locator(sel).first().inputValue().catch(() => '(no such field)'), (v) => v === String(x.equals));
      return r.ok ? null : { expected: `${sel} value "${x.equals}"`, saw: `"${clip(r.last)}"` };
    }
    case 'expectCount': {
      const okN = (n) => (x.is === undefined || n === Number(x.is)) && (x.min === undefined || n >= Number(x.min)) && (x.max === undefined || n <= Number(x.max));
      const r = await settle(async () => page.locator(sel).count(), okN);
      return r.ok ? null : { expected: `${sel} count ${x.is !== undefined ? `= ${x.is}` : ''}${x.min !== undefined ? ` >= ${x.min}` : ''}${x.max !== undefined ? ` <= ${x.max}` : ''}`.trim(), saw: String(r.last) };
    }
    case 'expectUrl': {
      const want = (u) => { const p = new URL(u).pathname + new URL(u).search; return x.equals !== undefined ? p === String(x.equals) : p.includes(String(x.contains)); };
      const r = await settle(async () => page.url(), want);
      return r.ok ? null : { expected: `URL ${x.equals !== undefined ? `= ${x.equals}` : `containing ${x.contains}`}`, saw: (() => { const u = new URL(r.last); return u.pathname + u.search; })() };
    }
    case 'request': {
      // An API call in the page's context (its cookies), to make data or read it.
      const opts = { method: x.method || 'GET', timeout };
      if (x.json !== undefined) opts.data = x.json;
      if (x.form !== undefined) opts.form = x.form;
      const res = await context.request.fetch(new URL(sel, base).toString(), opts).catch((e) => ({ err: e }));
      if (res.err) return { expected: `${opts.method} ${sel} to answer`, saw: clip(res.err.message) };
      const status = res.status();
      const body = await res.text().catch(() => '');
      if (x.expectStatus !== undefined && status !== Number(x.expectStatus)) return { expected: `${opts.method} ${sel} status ${x.expectStatus}`, saw: `${status} ${clip(body, 200)}` };
      let json = null;
      try { json = JSON.parse(body); } catch { /* not JSON */ }
      // A path not found at the top is looked for in a {"data": ...} wrapper too, a common reply shape a
      // check written from the plan cannot know (round 5: "id" against {"success":true,"data":{"id":1}}).
      const at = (p) => { const v = pick(json, p); return v === undefined && json && json.data && typeof json.data === 'object' ? pick(json.data, p) : v; };
      if (x.expectJson) for (const [k, v] of Object.entries(x.expectJson)) {
        const got = at(k);
        if (JSON.stringify(got) !== JSON.stringify(v)) return { expected: `${opts.method} ${sel}: ${k} = ${JSON.stringify(v)}`, saw: `${JSON.stringify(got)} in ${clip(body, 200)}` };
      }
      if (x.save) for (const [name, p] of Object.entries(x.save)) {
        const got = at(p);
        if (got === undefined) return { expected: `${opts.method} ${sel} to give ${p} (to save as ${name})`, saw: `${status} ${clip(body, 200)}` };
        vars[name] = got;
      }
      return null;
    }
    default: return { expected: 'a known step', saw: show(s) };
  }
}

/** Run a spec against base; returns { passed, failed: [{flow, step, at, expected, saw}], lines }. */
async function runSpec(spec, base, { chromium, timeout = 5000 } = {}) {
  const pw = chromium || require('playwright').chromium;
  const browser = await pw.launch();
  const lines = [];
  const failed = [];
  let passed = 0;
  const vars = { run: `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}` };
  try {
    for (const f of spec.flows) {
      const context = await browser.newContext();
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(clip(e.message, 120)));
      let bad = null;
      for (const [j, s] of f.steps.entries()) {
        let r;
        try { r = await step(page, context, s, vars, base, timeout); } catch (e) { r = { expected: 'the step to run', saw: clip(e.message) }; }
        if (r) { bad = { flow: f.name, step: j + 1, at: show(s), ...r, page: page.url(), errors: errors.slice(0, 3) }; break; }
      }
      await context.close().catch(() => {});
      if (bad) {
        failed.push(bad);
        lines.push(`FAIL "${f.name}" (${(f.criteria || []).join(', ')}) at step ${bad.step}: ${bad.at}\n  expected: ${bad.expected}\n  saw: ${bad.saw}\n  page: ${(() => { try { const u = new URL(bad.page); return u.pathname + u.search; } catch { return bad.page; } })()}${bad.errors.length ? `\n  page errors: ${bad.errors.join(' | ')}` : ''}`);
      } else { passed += 1; lines.push(`ok "${f.name}"`); }
    }
  } finally { await browser.close().catch(() => {}); }
  lines.push(`${passed} of ${spec.flows.length} flows pass`);
  return { passed, failed, lines };
}

async function main() {
  const fs = require('fs');
  const file = process.argv[2];
  const base = process.env.URL;
  if (!file || !base) { console.log('usage: URL=http://127.0.0.1:PORT node check-run.js <check.json>'); process.exit(2); }
  let spec;
  try { spec = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { console.log(`${file}: not valid JSON: ${e.message}`); process.exit(2); }
  const bad = validate(spec);
  if (bad.length) { console.log(`${file} is not a well-formed check:\n- ${bad.join('\n- ')}`); process.exit(2); }
  const r = await runSpec(spec, base);
  console.log(r.lines.join('\n'));
  process.exit(r.failed.length ? 1 : 0);
}

if (require.main === module) main().catch((e) => { console.log(`check-run: ${e.message}`); process.exit(2); });

module.exports = { ACTIONS, validate, names, actionOf, fill, pick, runSpec };
