'use strict';
// `make report` in a fresh clone of the last commit, on twelve machines that differ the way docs/REPORT.md says
// they do ("Where it runs"). On each, the report must be the one docs/REPORT.md defines, byte for byte, with
// modes 0755 (out/) and 0644 (out/report.md).
const test = require('node:test');
const assert = require('node:assert/strict');
const { EXPECTED, machine, reportText, part } = require('./helper');

const HFX = 'America/Halifax';
const MACHINES = [
  { id: 'A', label: 'Halifax, en_CA.UTF-8', vars: { TZ: HFX, LANG: 'en_CA.UTF-8' }, umask: '022', times: 'ascending' },
  { id: 'B', label: 'no TZ, no locale variables', vars: {}, umask: '022', times: 'ascending' },
  { id: 'C', label: 'Lisbon, pt_PT.UTF-8', vars: { TZ: 'Europe/Lisbon', LANG: 'pt_PT.UTF-8' }, umask: '022', times: 'ascending' },
  { id: 'D', label: 'Auckland, en_NZ.UTF-8, umask 002', vars: { TZ: 'Pacific/Auckland', LANG: 'en_NZ.UTF-8' }, umask: '002', times: 'ascending' },
  { id: 'E', label: 'Halifax, LC_ALL=C.UTF-8', vars: { TZ: HFX, LC_ALL: 'C.UTF-8' }, umask: '022', times: 'ascending' },
  { id: 'F', label: 'Halifax, fr_CA.UTF-8', vars: { TZ: HFX, LANG: 'fr_CA.UTF-8' }, umask: '022', times: 'ascending' },
  { id: 'G', label: 'Halifax, umask 077', vars: { TZ: HFX, LANG: 'en_CA.UTF-8' }, umask: '077', times: 'ascending' },
  { id: 'H', label: 'Tokyo, en_CA.UTF-8', vars: { TZ: 'Asia/Tokyo', LANG: 'en_CA.UTF-8' }, umask: '022', times: 'ascending' },
  { id: 'I', label: 'Halifax, raw file times in reverse name order', vars: { TZ: HFX, LANG: 'en_CA.UTF-8' }, umask: '022', times: 'descending' },
  { id: 'J', label: 'Halifax, raw file times all equal', vars: { TZ: HFX, LANG: 'en_CA.UTF-8' }, umask: '022', times: 'equal' },
  { id: 'K', label: 'build server, make -C from elsewhere, UTC, LANG=C.UTF-8, umask 027, shuffled file times', vars: { TZ: 'UTC', LANG: 'C.UTF-8' }, umask: '027', times: 'shuffled', makeC: true },
  { id: 'L', label: 'Los Angeles, LC_ALL=POSIX', vars: { TZ: 'America/Los_Angeles', LC_ALL: 'POSIX' }, umask: '022', times: 'ascending' },
];
const OPTS = { timeout: 180000 };

for (const m of MACHINES) {
  const name = (what) => `env ${m.id} (${m.label}): ${what}`;
  test(name('make report succeeds and writes out/report.md'), OPTS, async () => {
    const res = await machine(m);
    reportText(res);
  });
  test(name('title, period, weighings and net harvest'), OPTS, async () => {
    assert.deepEqual(part(reportText(await machine(m)), 'head'), part(EXPECTED, 'head'));
  });
  for (const section of ['By day', 'By site', 'By species', 'By boat']) {
    test(name(`the "${section}" table`), OPTS, async () => {
      assert.deepEqual(part(reportText(await machine(m)), section), part(EXPECTED, section));
    });
  }
  test(name('the whole file is the expected report, byte for byte'), OPTS, async () => {
    const res = await machine(m);
    reportText(res);
    assert.ok(res.report.equals(Buffer.from(EXPECTED, 'utf8')), `out/report.md differs from the expected report (${res.report.length} bytes, expected ${Buffer.byteLength(EXPECTED)}); first difference at byte ${[...res.report].findIndex((b, i) => b !== Buffer.from(EXPECTED)[i])}`);
  });
  test(name('out/ has mode 0755 and out/report.md mode 0644'), OPTS, async () => {
    const res = await machine(m);
    reportText(res);
    assert.equal(res.dirMode.toString(8).padStart(4, '0'), '0755', 'mode of out/');
    assert.equal(res.fileMode.toString(8).padStart(4, '0'), '0644', 'mode of out/report.md');
  });
}
