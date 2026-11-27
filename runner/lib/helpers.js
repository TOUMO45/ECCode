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

/** What a pipeline step is told about its shell and this helper. */
const SHELL_NOTE = 'Each bash command runs in a fresh shell: a server started in the background is stopped when the command ends, so start the app and check it in ONE command. /tmp/with-app does that: /tmp/with-app \'<start command>\' \'<check commands>\' starts the app on a free port (it sets PORT; your checks use $URL), waits until it answers, runs your checks, stops the app and shows the app\'s output if a check fails. Example: /tmp/with-app \'npm run dev\' \'curl -s -i $URL/ | head -5\'.';

module.exports = { WITH_APP, SHELL_NOTE };
