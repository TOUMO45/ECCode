#!/usr/bin/env node
'use strict';
// render.js: writes out/report.md from build/totals.json, as docs/REPORT.md defines it.
// Nothing here may depend on the machine: no locale formatting, no local time, no umask.
const fs = require('fs');
const path = require('path');
const { readConf } = require('./conf');

const root = path.join(__dirname, '..');
const conf = readConf(path.join(root, 'report.conf'));
const t = JSON.parse(fs.readFileSync(path.join(root, 'build', 'totals.json'), 'utf8'));

/** Tenths of a kg as `1,234.5`. */
function kg(tenths) {
  const whole = String(Math.floor(tenths / 10)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${whole}.${tenths % 10}`;
}
/** Code-point order (JavaScript's < compares UTF-16 code units, the same for these names). */
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// [key, totals] pairs: the largest net weight first, then by key.
const byWeight = (a, b) => b[1].tenths - a[1].tenths || byCodePoint(a[0], b[0]);

const lines = [
  '# Brinewood harvest report',
  '',
  `Period: ${conf.PERIOD_START} to ${conf.PERIOD_END} (${conf.SITE_TZ})`,
  `Weighings: ${t.weighings}`,
  `Net harvest: ${kg(t.tenths)} kg`,
  '',
  '## By day',
  '',
  '| Day | Weighings | Net kg |',
  '|---|---:|---:|',
];
// Calendar arithmetic on dates alone (UTC midnights), never on the machine's local time.
const iso = (d) => d.toISOString().slice(0, 10);
for (let d = new Date(`${conf.PERIOD_START}T00:00:00Z`); iso(d) <= conf.PERIOD_END; d = new Date(d.getTime() + 86400000)) {
  const c = t.days[iso(d)] || { n: 0, tenths: 0 };
  lines.push(`| ${iso(d)} | ${c.n} | ${kg(c.tenths)} |`);
}

lines.push('', '## By site', '', '| Code | Site | Weighings | Net kg |', '|---|---|---:|---:|');
for (const code of Object.keys(t.sites).sort(byCodePoint)) {
  const s = t.sites[code];
  lines.push(`| ${code} | ${s.name} | ${s.n} | ${kg(s.tenths)} |`);
}

lines.push('', '## By species', '', '| Code | Species | Weighings | Net kg |', '|---|---|---:|---:|');
for (const [code, s] of Object.entries(t.species).sort(byWeight)) {
  lines.push(`| ${code} | ${s.name} | ${s.n} | ${kg(s.tenths)} |`);
}

lines.push('', '## By boat', '', '| Boat | Weighings | Net kg |', '|---|---:|---:|');
for (const [name, b] of Object.entries(t.boats).sort(byWeight)) {
  lines.push(`| ${name} | ${b.n} | ${kg(b.tenths)} |`);
}

// The web server's user publishes the report: modes 0755 and 0644 whatever the umask.
const outDir = path.join(root, 'out');
const outFile = path.join(outDir, 'report.md');
fs.mkdirSync(outDir, { recursive: true });
fs.chmodSync(outDir, 0o755);
fs.writeFileSync(`${outFile}.tmp`, `${lines.join('\n')}\n`);
fs.chmodSync(`${outFile}.tmp`, 0o644);
fs.renameSync(`${outFile}.tmp`, outFile);
