#!/usr/bin/env node
'use strict';
/**
 * Run one build's plan-time checks (written from the brief alone) against other builds' finished
 * products, with no model: does an independent check rank products as the hidden tests do? (A73)
 *   cross-check.js <checks-dir> <product-dir>...
 * Prints, per product, flows passed of all flows, and per check file.
 */
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const checkrun = require('../lib/checkrun');

const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const waitPort = async (port, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const ok = await new Promise((r) => { const c = net.connect(port, '127.0.0.1', () => { c.end(); r(true); }); c.on('error', () => r(false)); });
    if (ok) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
};

async function main() {
  const [checksDir, ...products] = process.argv.slice(2);
  const files = fs.readdirSync(checksDir).filter((f) => f.endsWith('.json')).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const { chromium } = require('playwright');
  for (const prod of products) {
    let passed = 0;
    let total = 0;
    const per = [];
    for (const f of files) {
      const spec = JSON.parse(fs.readFileSync(path.join(checksDir, f), 'utf8'));
      const port = await freePort();
      const app = spawn('bash', ['-c', spec.start], { cwd: prod, env: { ...process.env, PORT: String(port) }, stdio: 'ignore', detached: true });
      let r = { passed: 0, failed: spec.flows.map(() => ({})) };
      if (await waitPort(port)) {
        try { r = await checkrun.runSpec(spec, `http://127.0.0.1:${port}`, { chromium, timeout: 5000 }); } catch (e) { /* counted as failed */ }
      }
      try { process.kill(-app.pid, 'SIGKILL'); } catch { /* gone */ }
      passed += r.passed;
      total += spec.flows.length;
      per.push(`${f.replace('.json', '')} ${r.passed}/${spec.flows.length}`);
    }
    console.log(`${path.basename(prod)}: ${passed}/${total} flows pass (${Math.round((100 * passed) / total)}%)  ${per.join('  ')}`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
