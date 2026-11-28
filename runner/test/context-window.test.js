'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const context = require('../lib/context');
const { editor } = require('../lib/tools');

const big = (c) => c.repeat(3000);
function convo(turns) {
  const m = [{ role: 'user', content: 'task' }];
  for (let i = 0; i < turns; i++) {
    m.push({ role: 'assistant', content: [{ type: 'reasoning', text: 'r' }, { type: 'tool_use', id: `w${i}`, name: 'str_replace_based_edit_tool', input: { command: 'create', path: `f${i}.js`, file_text: big(String(i % 10)) } }] });
    m.push({ role: 'user', content: [{ type: 'tool_result', tool_use_id: `w${i}`, content: big('o') }] });
  }
  return m;
}

test('context window: only the last n results and the writes of the last n replies stay whole', () => {
  const m = convo(6);
  const r = context.mask(m, { window: 3 });
  assert.deepStrictEqual(r, { results: 3, writes: 3 });
  const results = m.filter((x) => x.role === 'user' && Array.isArray(x.content)).map((x) => x.content[0].content.length);
  assert.ok(results.slice(0, 3).every((n) => n < 600), 'old results cut');
  assert.ok(results.slice(3).every((n) => n === 3000), 'the last three whole');
  const writes = m.filter((x) => x.role === 'assistant').map((x) => x.content[1].input.file_text);
  assert.ok(writes.slice(0, 3).every((t) => t.startsWith(context.WRITTEN_MARK) && /now on disk in f\d\.js/.test(t)));
  assert.ok(writes.slice(3).every((t) => t.length === 3000));
  assert.strictEqual(m[0].content, 'task', 'the task is never touched');
  assert.deepStrictEqual(context.mask(m, { window: 3 }), { results: 0, writes: 0 }, 'what is cut stays cut, nothing twice');
});

test('context window: an old long bash command keeps its start and says the rest is on disk', () => {
  const m = [{ role: 'user', content: 'task' }];
  for (let i = 0; i < 4; i++) {
    m.push({ role: 'assistant', content: [{ type: 'tool_use', id: `b${i}`, name: 'bash', input: { command: `cat > a.js <<'EOF'\n${big('x')}\nEOF` } }] });
    m.push({ role: 'user', content: [{ type: 'tool_result', tool_use_id: `b${i}`, content: 'ok' }] });
  }
  context.mask(m, { window: 2 });
  assert.match(m[1].content[0].input.command, /^cat > a\.js <<'EOF'/);
  assert.match(m[1].content[0].input.command, /was cleared; what it wrote is on disk/);
  assert.ok(m[7].content[0].input.command.length > 3000);
});

test('editor: a write of the note that stands for an old write is refused and changes nothing', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-'));
  fs.writeFileSync(path.join(root, 'a.js'), 'const a = 1;\n');
  assert.throws(() => editor(root, { command: 'create', path: 'a.js', file_text: `${context.WRITTEN_MARK}: 4000 characters, now on disk in a.js]` }), /not real content/);
  assert.strictEqual(fs.readFileSync(path.join(root, 'a.js'), 'utf8'), 'const a = 1;\n');
});
