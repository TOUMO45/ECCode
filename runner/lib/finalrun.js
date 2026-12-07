'use strict';
/**
 * Run JSON browser checks (lib/checkrun.js format) against a project, each with the app started by the
 * check's own "start" command on a free port. Used by the plugin's `eccode build final-check` (the
 * weak-model path's final verification) and by runner/scripts/cross-check.js.
 */
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const checkrun = require('./checkrun');

const freePort = () => new Promise((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
});

const waitPort = async (port, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const ok = await new Promise((r) => { const c = net.connect(port, '127.0.0.1', () => { c.end(); r(true); }); c.on('error', () => r(false)); });
    if (ok) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
};

/** The checks in a directory, by slice id in numeric order. */
function checkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).map((f) => path.join(dir, f));
}

/**
 * Run each check file against the project in `root`. Resolves to one row per file:
 * { id, flows, passed, started, lines, error }.
 */
async function runChecks(root, files, { chromium, timeout = 5000, startMs = 20000 } = {}) {
  const rows = [];
  for (const file of files) {
    const id = path.basename(file, '.json');
    let spec;
    try { spec = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { rows.push({ id, flows: 0, passed: 0, started: false, lines: [], error: `not valid JSON: ${e.message}` }); continue; }
    const bad = checkrun.validate(spec);
    if (bad.length) { rows.push({ id, flows: (spec.flows || []).length, passed: 0, started: false, lines: [], error: `not a well-formed check: ${bad.slice(0, 3).join('; ')}` }); continue; }
    const port = await freePort();
    const app = spawn('bash', ['-c', spec.start], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore', detached: true });
    let r = null;
    const started = await waitPort(port, startMs);
    if (started) {
      try { r = await checkrun.runSpec(spec, `http://127.0.0.1:${port}`, { chromium, timeout }); } catch (e) { r = null; }
    }
    try { process.kill(-app.pid, 'SIGKILL'); } catch { /* already gone */ }
    rows.push({ id, flows: spec.flows.length, passed: r ? r.passed : 0, started, lines: r ? r.lines : [], error: started ? (r ? null : 'the runner failed') : `the app did not answer on port ${port} within ${Math.round(startMs / 1000)} s (start: ${spec.start})` });
  }
  return rows;
}

module.exports = { runChecks, checkFiles, freePort, waitPort };
