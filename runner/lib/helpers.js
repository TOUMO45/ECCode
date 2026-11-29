'use strict';
// Small programs the harness puts in an isolated shell's /tmp for the model to use.
//
// with-app: start the app, check it, stop it, in one command. Each bash command of the
// harness runs in a fresh shell and whatever it started in the background ends with it, so a
// server started in one command is gone in the next. Every builder of run c1 found that out
// again by itself: 78 of the 561 tool calls of its slice builders, and 36 of 203 in its
// integrations, started, looked for or killed a server (PROTOCOL A39).

const WITH_APP = `#!/bin/bash
# with-app '<start command>' '<check commands>'
# Starts the app on a free port (exported as PORT; URL is http://127.0.0.1:$PORT), waits until
# it answers, runs the check commands, stops the app. Exit code: the checks'.
start="$1"; checks="$2"
if [ -z "$start" ] || [ -z "$checks" ]; then
  echo "usage: /tmp/with-app '<start command>' '<check commands, using \\$URL>'"
  echo "example: /tmp/with-app 'npm run dev' 'curl -s -i \\$URL/ | head -5; curl -s \\$URL/api/items'"
  exit 64
fi
if [ -z "$PORT" ]; then
  PORT=$(node -e 'const s=require("net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})' 2>/dev/null || echo $((20000 + RANDOM % 20000)))
fi
export PORT
export URL="http://127.0.0.1:$PORT"
log="/tmp/app-$PORT.log"
setsid bash -c "$start" >"$log" 2>&1 &
pid=$!
ok=0
for i in $(seq 1 80); do
  kill -0 "$pid" 2>/dev/null || break
  if curl -s -o /dev/null --max-time 2 "$URL/"; then ok=1; break; fi
  sleep 0.25
done
if [ "$ok" = 1 ]; then
  bash -c "$checks"
  code=$?
else
  echo "with-app: the app did not answer on $URL within 20 seconds. It must listen on the port in \\$PORT ($PORT). Its output:"
  tail -n 30 "$log"
  code=70
fi
kill -TERM -- "-$pid" 2>/dev/null
sleep 0.2
kill -KILL -- "-$pid" 2>/dev/null
if [ "$code" != 0 ] && [ "$ok" = 1 ]; then echo "--- the app's output (last lines) ---"; tail -n 15 "$log"; fi
exit "$code"
`;

// smoke-kit: what a browser check needs, so a slice's check is 10-30 lines of what a user does and
// sees, not 100-200 lines of browser set-up and error printing. In run g1 three quarters of the
// failed check runs were the script's own faults, and in one slice 30 of 53 calls were an edit of one
// line of the script and a new run (PROTOCOL A46). Every wait is 5 seconds; the first failure prints
// one line (what was expected, what the page showed, where) and exits 1; the browser is always closed.
const SMOKE_KIT = `'use strict';
let pw;
try { pw = require(require.resolve('playwright', { paths: [process.cwd()] })); } catch { pw = require('playwright'); }
const WAIT = 5000;
const base = () => (process.env.URL || '').replace(/\\/$/, '');
function smoke(fn) {
  let n = 0;
  let browser;
  let page;
  const fail = async (what, expected, actual) => {
    let url = '';
    try { url = page.url(); } catch {}
    const err = new Error(\`check \${n} failed: \${what}\\n  expected: \${expected}\\n  the page showed: \${actual}\\n  at: \${url}\`);
    err.smoke = true;
    throw err;
  };
  const step = (what) => { n += 1; return what; };
  const stateOf = async (sel) => { const l = page.locator(sel); const c = await l.count().catch(() => 0); if (!c) return 'not on the page'; if (await l.first().isDisabled().catch(() => false)) return 'present but disabled'; if (!(await l.first().isVisible().catch(() => false))) return 'present but hidden'; return 'present, but covered or not ready'; };
  const textOf = async (sel) => { try { return (await page.locator(sel).first().innerText({ timeout: 1000 })).trim(); } catch { return '(no element ' + sel + ')'; } };
  const api = {
    uid: Date.now().toString(36) + Math.floor(Math.random() * 1e4),
    get page() { return page; },
    go: async (p) => { step('open ' + p); const r = await page.goto(base() + p, { waitUntil: 'load', timeout: WAIT * 2 }); if (r && r.status() >= 500) await fail('open ' + p, 'a page', 'HTTP ' + r.status()); },
    click: async (sel) => { step('click ' + sel); try { await page.locator(sel).first().click({ timeout: WAIT }); } catch { await fail('click ' + sel, 'an element ' + sel + ' that can be clicked', await stateOf(sel)); } },
    hover: async (sel) => { step('hover ' + sel); try { await page.locator(sel).first().hover({ timeout: WAIT }); } catch { await fail('hover ' + sel, 'a visible element ' + sel, await stateOf(sel)); } },
    fill: async (sel, value) => { step('fill ' + sel); try { await page.locator(sel).first().fill(String(value), { timeout: WAIT }); } catch { await fail('fill ' + sel, 'an input ' + sel, await stateOf(sel)); } },
    see: async (sel) => { step('see ' + sel); try { await page.locator(sel).first().waitFor({ state: 'visible', timeout: WAIT }); } catch { await fail('see ' + sel, 'visible', (await page.locator(sel).count()) ? 'present but hidden' : 'not on the page'); } },
    gone: async (sel) => { step('not see ' + sel); try { await page.locator(sel).first().waitFor({ state: 'hidden', timeout: WAIT }); } catch { await fail('not see ' + sel, 'hidden or absent', 'visible'); } },
    text: async (sel, expected) => { step('text of ' + sel); const want = String(expected); const end = Date.now() + WAIT; let got = ''; while (Date.now() < end) { got = await textOf(sel); if (got.includes(want)) return got; await page.waitForTimeout(150); } await fail('text of ' + sel, JSON.stringify(want), JSON.stringify(got.slice(0, 200))); },
    count: async (sel, expected) => { step('count of ' + sel); const end = Date.now() + WAIT; let got = 0; while (Date.now() < end) { got = await page.locator(sel).count(); if (got === expected) return got; await page.waitForTimeout(150); } await fail('count of ' + sel, String(expected), String(got)); },
    at: async (pathPart) => { step('url has ' + pathPart); try { await page.waitForURL((u) => String(u).includes(pathPart), { timeout: WAIT }); } catch { await fail('url has ' + pathPart, pathPart, page.url()); } },
    expect: async (what, ok, actual) => { step(what); if (!ok) await fail(what, 'true', actual === undefined ? 'false' : String(actual)); },
    newPage: async () => { const c = await browser.newContext(); page = await c.newPage(); page.setDefaultTimeout(WAIT); return page; },
  };
  (async () => {
    const timer = setTimeout(() => { console.log('FAIL: the check ran over 90 seconds (check ' + n + ')'); process.exit(1); }, 90000);
    try {
      browser = await pw.chromium.launch();
      await api.newPage();
      await fn(api);
      console.log('PASS: ' + n + ' checks');
      process.exitCode = 0;
    } catch (err) {
      console.log(err.smoke ? 'FAIL ' + err.message : 'FAIL check ' + n + ': ' + String(err && err.message || err).split('\\n').slice(0, 3).join(' '));
      process.exitCode = 1;
    } finally {
      clearTimeout(timer);
      if (browser) await browser.close().catch(() => {});
    }
  })();
}
module.exports = { smoke };
`;

// smoke-run: runs one browser check on a fresh database and prints only the end of what it said.
const SMOKE_RUN = `#!/bin/bash
# smoke-run <check file>: starts the app with the check's "// start:" line on a fresh database
# (SMOKE_DB is a new file path every run), runs the check, prints at most its last 25 lines.
f="$1"
[ -f "$f" ] || { echo "usage: /tmp/smoke-run .eccode/smoke/<id>.js"; exit 64; }
start=$(head -n 5 "$f" | sed -n 's|^[[:space:]]*//[[:space:]]*start:[[:space:]]*||p' | head -n 1)
[ -n "$start" ] || { echo "smoke-run: the first line of $f must be: // start: <command that starts the app on \\$SMOKE_DB, listening on \\$PORT>"; exit 65; }
export SMOKE_DB="/tmp/smoke-$$-$RANDOM.sqlite"
rm -f "$SMOKE_DB"
out=$(/tmp/with-app "$start" "node $f" 2>&1); code=$?
printf '%s\\n' "$out" | tail -n 25
rm -f "$SMOKE_DB"
exit $code
`;

// check: runs JSON browser checks (PROTOCOL A55) with the harness's fixed runner, /tmp/check-run.js.
const CHECK = `#!/bin/bash
# check <id or file>...: starts the app with the check's "start" command and runs the check's flows.
[ $# -gt 0 ] || { echo "usage: /tmp/check S10   (runs .eccode/smoke/S10.json)"; exit 64; }
code=0
for a in "$@"; do
  f="$a"; [ -f "$f" ] || f=".eccode/smoke/$a.json"
  [ -f "$f" ] || { echo "check: no $f"; code=2; continue; }
  start=$(node -e 'try{const s=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(String(s.start||""))}catch(e){}' "$f")
  [ -n "$start" ] || { echo "check: $f is not valid JSON or has no \\"start\\""; node /tmp/check-run.js "$f" 2>&1 | head -5; code=2; continue; }
  echo "== $f"
  /tmp/with-app "$start" "node /tmp/check-run.js $f"; c=$?
  [ $c -ne 0 ] && [ $code -eq 0 ] && code=$c
done
exit $code
`;

/** What a pipeline step is told about its shell and this helper. */
const SHELL_NOTE = 'Each bash command runs in a fresh shell: a server started in the background is stopped when the command ends, so start the app and check it in ONE command. /tmp/with-app does that: /tmp/with-app \'<start command>\' \'<check commands>\' starts the app on a free port (it sets PORT; your checks use $URL), waits until it answers, runs your checks, stops the app and shows the app\'s output if a check fails. Example: /tmp/with-app \'npm run dev\' \'curl -s -i $URL/ | head -5\'.';

module.exports = { WITH_APP, SHELL_NOTE, SMOKE_KIT, SMOKE_RUN, CHECK };
