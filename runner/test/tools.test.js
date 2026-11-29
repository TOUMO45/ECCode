'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Shell, editor, confine, executor, clip, ToolError } = require('../lib/tools');
const sandbox = require('../lib/sandbox');

const REPO = path.resolve(__dirname, '..', '..');

function tmpRepo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-t-')));
  fs.writeFileSync(path.join(dir, 'a.py'), 'def add(a, b):\n    return a - b\n');
  return dir;
}

test('editor: view numbers lines, view_range slices, directories list', () => {
  const root = tmpRepo();
  assert.match(editor(root, { command: 'view', path: 'a.py' }), /^ {5}1\tdef add/);
  assert.match(editor(root, { command: 'view', path: path.join(root, 'a.py'), view_range: [2, -1] }), /^ {5}2\t {4}return a - b/);
  assert.match(editor(root, { command: 'view', path: root }), /a\.py/);
});

test('editor: str_replace needs exactly one match; create and insert work', () => {
  const root = tmpRepo();
  assert.throws(() => editor(root, { command: 'str_replace', path: 'a.py', old_str: 'nope', new_str: 'x' }), /not found/);
  fs.writeFileSync(path.join(root, 'b.py'), 'x\nx\n');
  assert.throws(() => editor(root, { command: 'str_replace', path: 'b.py', old_str: 'x', new_str: 'y' }), /occurs 2 times/);
  editor(root, { command: 'str_replace', path: 'a.py', old_str: 'a - b', new_str: 'a + b' });
  assert.match(fs.readFileSync(path.join(root, 'a.py'), 'utf8'), /a \+ b/);
  editor(root, { command: 'create', path: 'pkg/new.py', file_text: 'X = 1\n' });
  assert.strictEqual(fs.readFileSync(path.join(root, 'pkg/new.py'), 'utf8'), 'X = 1\n');
  editor(root, { command: 'insert', path: 'pkg/new.py', insert_line: 0, insert_text: '# head' });
  assert.match(fs.readFileSync(path.join(root, 'pkg/new.py'), 'utf8'), /^# head\nX = 1/);
  // A replacement text with $ patterns is taken literally.
  editor(root, { command: 'str_replace', path: 'pkg/new.py', old_str: 'X = 1', new_str: "X = '$&'" });
  assert.match(fs.readFileSync(path.join(root, 'pkg/new.py'), 'utf8'), /X = '\$&'/);
});

test('editor: paths outside the repository are refused, links included', () => {
  const root = tmpRepo();
  assert.throws(() => confine(root, '../escape.txt'), ToolError);
  assert.throws(() => confine(root, '/etc/passwd'), ToolError);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-out-'));
  fs.symlinkSync(outside, path.join(root, 'link'));
  assert.throws(() => editor(root, { command: 'create', path: 'link/x.txt', file_text: 'x' }), /outside the repository/);
  assert.ok(!fs.existsSync(path.join(outside, 'x.txt')));
});

test('executor: malformed and unknown calls come back as errors the model can read', async () => {
  const root = tmpRepo();
  const exec = executor({ root, shell: new Shell({ root, isolate: false }) });
  const bad = await exec('bash', { cmd: 'ls' });
  assert.strictEqual(bad.isError, true);
  assert.strictEqual(bad.meta.malformed, true);
  assert.match(bad.content, /needs \{"command"/);
  const unknown = await exec('python', { code: '1' });
  assert.strictEqual(unknown.isError, true);
  assert.match(unknown.content, /no tool named/);
  const badEdit = await exec('str_replace_based_edit_tool', { command: 'delete', path: 'a.py' });
  assert.strictEqual(badEdit.isError, true);
});

test('clip keeps the head and the tail of long output', () => {
  const long = 'A'.repeat(50000) + 'END';
  const c = clip(long, 1000);
  assert.ok(c.clipped);
  assert.ok(c.text.startsWith('AAAA'));
  assert.ok(c.text.endsWith('END'));
  assert.match(c.text, /characters omitted/);
});

for (const isolate of [false, true]) {
  const name = isolate ? 'isolated' : 'plain';
  test(`shell (${name}): runs commands, keeps the directory, closes stdin, times out`, { skip: isolate && !sandbox.bwrapWorks() }, async () => {
    const root = tmpRepo();
    fs.mkdirSync(path.join(root, 'sub'));
    const sh = new Shell({ root, isolate, timeoutMs: 2000 });
    const r1 = await sh.run('echo hi; echo err >&2; exit 3');
    assert.match(r1.output, /hi\nerr/);
    assert.strictEqual(r1.exitCode, 3);
    await sh.run('cd sub');
    assert.strictEqual((await sh.run('pwd')).output.trim(), path.join(root, 'sub'));
    const r2 = await sh.run('cat');
    assert.strictEqual(r2.timedOut, false, 'a command reading stdin gets EOF at once');
    const r3 = await sh.run('sleep 10');
    assert.strictEqual(r3.timedOut, true);
    assert.match(r3.output, /timed out/);
    sh.restart();
    assert.strictEqual((await sh.run('pwd')).output.trim(), root);
    assert.deepStrictEqual(fs.readdirSync(root).filter((f) => f.startsWith('.harness')), [], 'no state file left in the repository');
  });

  test(`shell (${name}): credentials never reach the agent`, { skip: isolate && !sandbox.bwrapWorks() }, async () => {
    const root = tmpRepo();
    const env = { ...process.env, ANTHROPIC_API_KEY: 'sk-ant-test-123', MY_SERVICE_TOKEN: 'tok', CLAUDE_CODE_OAUTH_TOKEN: 'x', HARNESS_LEDGER: '/x' };
    const sh = new Shell({ root, isolate, env });
    const r = await sh.run('env');
    assert.doesNotMatch(r.output, /sk-ant-test-123|MY_SERVICE_TOKEN|CLAUDE_CODE_OAUTH|HARNESS_LEDGER/);
    assert.match(r.output, /PATH=/);
  });
}

test('shell (isolated): the agent cannot read outside its workspace', { skip: !sandbox.bwrapWorks() }, async () => {
  const root = tmpRepo();
  // A stand-in for the hidden checks: a file inside the benchmark's checkout.
  const secretDir = fs.mkdtempSync(path.join(REPO, 'runner', 'test', '.secret-'));
  const home = fs.mkdtempSync(path.join(os.homedir(), '.harness-secret-'));
  try {
    fs.writeFileSync(path.join(secretDir, 'hidden_test.py'), 'SECRET_ORACLE = 1\n');
    fs.writeFileSync(path.join(home, 'creds'), 'SECRET_HOME\n');
    const sh = new Shell({ root, isolate: true, exclude: [REPO] });
    const r = await sh.run(`cat ${secretDir}/hidden_test.py; cat ${home}/creds; ls ${REPO} 2>&1 | head -3; cat a.py`);
    assert.doesNotMatch(r.output, /SECRET_ORACLE|SECRET_HOME/);
    assert.match(r.output, /def add/, 'its own files are readable');
    const w = await sh.run('echo ok > written.txt && git --version >/dev/null && echo git-ok');
    assert.match(w.output, /git-ok/);
    assert.ok(fs.existsSync(path.join(root, 'written.txt')), 'writes land in the workspace');
  } finally {
    fs.rmSync(secretDir, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('shell (isolated, network off): nothing outside is reachable, loopback still works', { skip: !sandbox.bwrapWorks() }, async () => {
  const root = tmpRepo();
  const sh = new Shell({ root, isolate: true, network: false, timeoutMs: 30000 });
  const out = await sh.run('curl -sS --max-time 10 https://pypi.org/simple/ >/dev/null 2>&1 && echo REACHED || echo BLOCKED');
  assert.match(out.output, /BLOCKED/);
  const lo = await sh.run(`python3 -c "import socket; s=socket.socket(); s.bind(('127.0.0.1', 0)); s.listen(); c=socket.create_connection(s.getsockname()); print('LOOPBACK-OK')"`);
  assert.match(lo.output, /LOOPBACK-OK/);
  assert.throws(() => new Shell({ root, isolate: false, network: false }), /only be switched off inside the isolated shell/);
});

test('toolchainBinds: a virtualenv is bound with its Python; excluded paths never are', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-venv-'));
  const py = path.join(base, 'python', 'bin');
  fs.mkdirSync(py, { recursive: true });
  const venv = path.join(base, 'venv');
  fs.mkdirSync(path.join(venv, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(venv, 'pyvenv.cfg'), `home = ${py}\n`);
  const tool = path.join(base, 'tool', 'bin');
  fs.mkdirSync(tool, { recursive: true });
  const binds = sandbox.toolchainBinds(`${venv}/bin:${tool}:/usr/bin:${REPO}/bin`, [REPO]);
  assert.ok(binds.includes(venv));
  assert.ok(binds.includes(path.dirname(py)));
  assert.ok(binds.includes(tool));
  assert.ok(!binds.some((b) => b.startsWith(REPO)));
  assert.ok(!binds.includes('/usr/bin'));
});

test('the isolated shell keeps /tmp from one command to the next, apart from other shells; background processes still end', { skip: !require('../lib/sandbox').bwrapWorks() }, async () => {
  const fs2 = require('fs');
  const os2 = require('os');
  const path2 = require('path');
  const { Shell: S } = require('../lib/tools');
  const root = fs2.realpathSync(fs2.mkdtempSync(path2.join(os2.tmpdir(), 'harness-tmpdir-')));
  const a = new S({ root, isolate: true, timeoutMs: 20000 });
  const b = new S({ root, isolate: true, timeoutMs: 20000 });
  assert.strictEqual((await a.run('echo made > /tmp/shop.sqlite; (sleep 30 &) ; echo ok')).output.trim(), 'ok');
  const next = await a.run('cat /tmp/shop.sqlite; pgrep -x sleep | wc -l');
  assert.deepStrictEqual(next.output.trim().split(/\s+/), ['made', '0'], 'the file is there, the background process is not');
  assert.match((await b.run('cat /tmp/shop.sqlite 2>&1 || true')).output, /No such file/, 'another shell has its own /tmp');
  assert.strictEqual((await a.run('echo in-repo > note.txt; cat note.txt')).output.trim(), 'in-repo', 'the repository is still writable');
  assert.ok(fs2.existsSync(path2.join(root, 'note.txt')));
});

test('with-app (isolated shell): starts the app on a free port, runs the checks, stops it; says so when the app does not answer (A39)', { skip: !sandbox.bwrapWorks() }, async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'withapp-')));
  fs.writeFileSync(path.join(root, 'server.js'), "require('http').createServer((q, s) => s.end('hello ' + q.url)).listen(process.env.PORT, '127.0.0.1');\n");
  const shell = new Shell({ root, isolate: true });
  const ok = await shell.run("/tmp/with-app 'node server.js' 'curl -s $URL/x; echo; echo port=$PORT'");
  assert.strictEqual(ok.exitCode, 0, ok.output);
  assert.match(ok.output, /hello \/x/);
  const port = /port=(\d+)/.exec(ok.output)[1];
  // The app is gone afterwards, in the same shell's next command.
  const after = await shell.run(`curl -s --max-time 2 http://127.0.0.1:${port}/ || echo gone`);
  assert.match(after.output, /gone/);
  // A failing check: its exit code, and the app's output.
  const bad = await shell.run("/tmp/with-app 'echo starting; node server.js' 'curl -s $URL/ | grep -q nothing-like-this'");
  assert.strictEqual(bad.exitCode, 1);
  assert.match(bad.output, /the app's output/);
  // An app that never listens.
  const dead = await shell.run("/tmp/with-app 'echo no server here' 'true'");
  assert.strictEqual(dead.exitCode, 70);
  assert.match(dead.output, /did not answer/);
  assert.match((await shell.run('/tmp/with-app')).output, /usage:/);
});

test('A53: after str_replace the editor shows the lines of the edit, not the first match of new_str', () => {
  const { editor } = require('../lib/tools');
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ed-a53-')));
  const lines = Array.from({ length: 40 }, (_, i) => (i === 0 ? '}' : `line${i + 1}`));
  fs.writeFileSync(path.join(root, 'a.js'), lines.join('\n'));
  const out = editor(root, { command: 'str_replace', path: 'a.js', old_str: 'line31', new_str: '}' });
  assert.match(out, /Lines 28-37 now read/);
});

test('A53: a pipe whose earlier stage failed says so; a closed pipe (head) does not', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipe-a53-')));
  const sh = new Shell({ root, isolate: false, timeoutMs: 5000 });
  assert.match((await sh.run('false | tail -1')).output, /a command in the pipe failed: exit codes 1 0/);
  assert.doesNotMatch((await sh.run('seq 100000 | head -1')).output, /pipe failed/);
  assert.strictEqual((await sh.run('true | false')).exitCode, 1);
});

test('A53: the editor refuses a link that points outside the repository, even to a missing file', () => {
  const { editor } = require('../lib/tools');
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ln-a53-')));
  const out = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'out-a53-')));
  fs.symlinkSync(path.join(out, 'x'), path.join(root, 'link.txt'));
  assert.throws(() => editor(root, { command: 'create', path: 'link.txt', file_text: 'pwned' }), /outside the repository/);
  assert.ok(!fs.existsSync(path.join(out, 'x')));
});

test('A53: which pipes hide a failure', () => {
  const { pipeHidesFailure: h } = require('../lib/tools');
  assert.ok(h("/tmp/with-app 'npm start' 'node .eccode/smoke/S1.js' 2>&1 | tail -30", ['1', '0']));
  assert.ok(!h('grep -n foo a.js | head -5', ['1', '0']), 'grep found nothing');
  assert.ok(!h('cd x && pgrep -x sleep | wc -l', ['1', '0']));
  assert.ok(h('grep -n foo missing.js | head', ['2', '0']), 'grep could not read the file');
  assert.ok(!h('seq 9 | head -1', ['141', '0']));
  assert.ok(!h('echo a', ['0']));
  assert.ok(!h('false | false', ['1', '1']), 'the exit code already says it');
});
