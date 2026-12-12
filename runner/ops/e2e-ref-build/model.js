'use strict';
// Scripted model for the zero-cost end-to-end check of /eccode:ref-build (PROTOCOL A97). No real model.
// The lead follows `eccode ref next` to the letter: it starts the agents the command names with the line it
// gives, writes the report when asked, and stops at "Done". Each sub-agent runs one helper command for its
// role (a stand-in map, product, cases or fix). Two extra checks ride along: a control command with a
// 2-second limit must be cut while `eccode ref next` with the same limit runs on (the timeout hook), and the
// lead's reported prompt can grow (E2E_LEAD_STEP tokens a request) so Claude Code summarises the main session.
// The stand-in adapter also answers one input wrongly on the reference side (REFBAD): the first fixer records
// a doubt about it, `eccode ref next` must then send the mapper, and the mapper repairs the adapter and
// answers the doubt (PROTOCOL A98, the repair of v5.1).
// Usage: node model.js <log file> <port file>     env: E2E_WS (the workspace path), E2E_LEAD_STEP
const http = require('http');
const fs = require('fs');
const [logFile, portFile] = process.argv.slice(2);
const WS = process.env.E2E_WS;
const LEAD_STEP = Number(process.env.E2E_LEAD_STEP || 0);
const HELPER = `'use strict';
const fs = require('fs');
const { execSync, execFileSync } = require('child_process');
const sh = (c) => execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const ec = (...a) => execFileSync('eccode', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const QUOTE = 'the brief: "the number of rows inserted, updated or deleted"';
const REFBAD = "if(input.includes('REFBAD'))return 'wrong';";
const role = process.argv[2];
const jl = (f, inputs) => { fs.mkdirSync(require('path').dirname(f), { recursive: true }); fs.writeFileSync(f, inputs.map((input) => JSON.stringify({ input })).join('\\n') + '\\n'); };
if (role === 'map') {
  const items = [['I1', 'upper(', true], ['I2', 'lower(', false], ['I3', 'trim(', false]].map(([id, probe, gen]) => ({ id, section: 'Functions', feature: probe, probe, gen, rules: [] }));
  const map = { brief: 'PROMPT.md', reference: 'e2e stand-in: the input itself', items, notFeatures: [], notRules: [] };
  fs.mkdirSync('.eccode/ref', { recursive: true });
  fs.writeFileSync('.eccode/ref/map.json', JSON.stringify(map));
  map.notFeatures = JSON.parse(sh('eccode ref tokens --json')).unmapped.map((token) => ({ token, why: 'e2e stand-in' }));
  map.notRules = JSON.parse(sh('eccode ref rules --json')).unmapped.map((rule) => ({ rule, why: 'e2e stand-in' }));
  fs.writeFileSync('.eccode/ref/map.json', JSON.stringify(map));
  fs.writeFileSync('.eccode/ref/adapter.js', "const fs=require('fs');module.exports={product:['node','prod.js'],reference(input){" + REFBAD + "if(input.includes('DIFF')&&!fs.existsSync('fixed1'))return 'other';if(input.includes('R2BAD')&&!fs.existsSync('fixed2'))return 'other';return input;}};");
  console.log(sh('eccode ref check --map-only | tail -2'));
} else if (role === 'build') {
  fs.writeFileSync('prod.js', "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write(s));");
  // The first builder leaves a section unticked; the second one ticks it.
  fs.writeFileSync('DESIGN.md', fs.existsSync('DESIGN.md') ? '# Design\\n- [x] echo\\n- [x] errors\\n' : '# Design\\n- [x] echo\\n- [ ] errors\\n');
  fs.writeFileSync('README.md', 'Run: node prod.js\\n');
  console.log('built');
} else if (role === 'cases') {
  const hand = [];
  for (const p of ['upper(', 'lower(', 'trim(']) for (let i = 0; i < 3; i++) hand.push('select ' + p + "'" + i + "')");
  hand[0] = "select upper('DIFF')";
  hand[1] = "select upper('REFBAD')";
  jl('.eccode/ref/cases/A-hand.jsonl', hand);
  const gen = [[], [], []];
  for (let i = 0; i < 2100; i++) gen[i % 3].push("select upper('g" + i + "')");
  gen.forEach((g, i) => jl('.eccode/ref/cases/gen/A-' + 'abc'[i] + '.jsonl', g));
  console.log('cases written');
} else if (role === 'round2') {
  jl('.eccode/ref/cases/A-r2-hand.jsonl', ["select lower('R2BAD')", "select trim('r2')"]);
  console.log('round 2 cases written');
} else if (role === 'fix') {
  fs.writeFileSync(fs.existsSync('fixed1') ? 'fixed2' : 'fixed1', 'x');
  // The reference's own answer is wrong for REFBAD: the fixer records a doubt, once, and leaves the adapter alone.
  if (!fs.existsSync('.eccode/ref/doubts.json')) console.log(ec('ref', 'doubt', "select upper('REFBAD')", '--reason', 'the reference does not echo this input; ' + QUOTE));
  console.log(sh('eccode ref run | tail -2'));
} else if (role === 'repair') {
  const f = '.eccode/ref/adapter.js';
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(REFBAD, ''));
  console.log(ec('ref', 'answer', '1', 'fixed: reference() echoes this input again; ' + QUOTE));
}
try { sh('git add -A && git -c user.email=e2e@local -c user.name=e2e commit -qm "e2e ' + role + '"'); } catch (e) { console.log('commit: ' + String(e.message).split('\\n')[0]); }
`;
const text = (c) => (typeof c === 'string' ? c : JSON.stringify(c));
const roleOf = (t) => (/Check the reference/.test(t) ? 'repair' : /Write the map|map is done|Go on with the map|Mark more items/.test(t) ? 'map' : /Build the whole|Go on with the product/.test(t) ? 'build' : /Round 2/.test(t) ? 'round2' : /Share |Dropped cases/.test(t) ? 'cases' : /Fix |Last try/.test(t) ? 'fix' : null);
let n = 0, leadSince = 0;
const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => { raw += d; }).on('end', () => {
    const body = JSON.parse(raw || '{}');
    const msgs = body.messages || [];
    const tools = (body.tools || []).map((t) => t.function && t.function.name);
    const users = msgs.filter((m) => m.role === 'user');
    const last = msgs[msgs.length - 1] || {};
    const results = msgs.filter((m) => m.role === 'tool');
    const isSub = tools.length > 0 && !tools.includes('Agent') && !tools.includes('Task');
    const isCompact = msgs.slice(-3).some((m) => m.role === 'user' && /Respond with TEXT ONLY|Do NOT call any tools/.test(text(m.content)));
    const calls = msgs.filter((m) => m.role === 'assistant').flatMap((m) => m.tool_calls || []).map((c) => c.function && c.function.arguments || '');
    n += 1;
    let step, usage = 20000, note = '';
    if (isCompact) {
      if (!isSub) leadSince = 0;
      step = { text: '<summary>A reference build with ECCode is under way (/eccode:ref-build PROMPT.md). The coordinator runs `eccode ref next` and does what it prints. Next step: run `eccode ref next`.</summary>' };
      note = 'compact';
    } else if (!tools.length) {
      step = { text: 'ok' };
    } else if (isSub) {
      const role = roleOf(users.map((m) => text(m.content)).join('\n'));
      note = `sub:${role}`;
      step = !results.length && role
        ? { calls: [{ name: 'Bash', input: { command: `node e2e-helper.js ${role} 2>&1 | tail -5`, description: `The ${role} work` } }] }
        : { text: `Done: ${role}.` };
    } else {
      leadSince += 1;
      usage = 40000 + LEAD_STEP * leadSince;
      // A tool result can be followed by a reminder message: take the tool message among the last two.
      const tail = msgs.slice(-2).filter((m) => m.role === 'tool').pop();
      const lastResult = tail ? text(tail.content) : '';
      const lastUser = last.role === 'user' ? text(last.content) : '';
      const nextCall = () => {
        const first = !calls.some((a) => a.includes('ref next'));
        // The first call asks for a 2-second limit on a command that sleeps 3 seconds: the timeout hook must lift it.
        return first
          ? { name: 'Bash', input: { command: 'sleep 4; eccode ref next --brief PROMPT.md', timeout: 2000, description: 'What to do now' } }
          : { name: 'Bash', input: { command: 'eccode ref next', timeout: 600000, description: 'What to do now' } };
      };
      const continued = users.some((m) => /being continued from a previous conversation/.test(text(m.content)));
      if (/control-done/.test(lastResult)) note = 'CONTROL-RAN-TO-THE-END';
      else if (calls.length && calls[calls.length - 1].includes('control-done')) note = `control-cut: ${lastResult.slice(0, 120)}`;
      if (leadSince > 150) {
        step = { text: 'Stopping: too many requests.' };
        note = 'RUNAWAY';
      } else if (!calls.length && !users.some((m) => /being continued from a previous conversation/.test(text(m.content)))) {
        step = { calls: [{ name: 'Write', input: { file_path: `${WS}/e2e-helper.js`, content: HELPER } }] };
      } else if (!continued && !calls.some((a) => a.includes('control-done'))) {
        // The control: the timeout hook must leave this command alone, so its 2-second limit cuts it.
        step = { calls: [{ name: 'Bash', input: { command: 'sleep 4; echo control-done', timeout: 2000, description: 'Control' } }] };
      } else if (/Do this now: start/.test(lastResult)) {
        const agents = [...lastResult.matchAll(/^\s+(ref-[a-z]+) -> (.*)$/gm)].map((m) => ({ name: 'Agent', input: { subagent_type: `eccode:${m[1]}`, description: m[1], prompt: m[2] } }));
        step = { calls: agents };
        note = `agents:${agents.map((a) => a.input.subagent_type.slice(11)).join(',')}`;
      } else if (/write \.eccode\/ref\/ref-build-report\.md yourself/.test(lastResult)) {
        const gate = (lastResult.match(/the gate: .*/) || ['the gate: ?'])[0];
        step = { calls: [{ name: 'Write', input: { file_path: `${WS}/.eccode/ref/ref-build-report.md`, content: `# Reference build report\n${gate}\nRun the cases: eccode ref run\n` } }] };
        note = 'report';
      } else if (/Done: the report is written/.test(lastResult)) {
        step = { text: 'Done: the gate passes.' };
        note = 'done';
      } else {
        if (calls.length && calls[calls.length - 1].includes('ref next') && /timed out|timeout/i.test(lastResult)) note = 'TIMEOUT-HOOK-NOT-HONOURED';
        step = { calls: [nextCall()] };
        if (/Stop \d+ of \d+ refused/.test(lastUser)) note = `${note} after-refused-stop`.trim();
        if (continued && !calls.length) note = `${note} after-compaction`.trim();
      }
    }
    if (n === 1) fs.writeFileSync(`${logFile}.first.json`, JSON.stringify(body, null, 1));
    fs.appendFileSync(logFile, `${JSON.stringify({
      n, tools: tools.length, messages: msgs.length, sub: isSub, usage, note, reply: step.calls ? step.calls.map((c) => c.name).join('+') : step.text.slice(0, 70),
      lastRole: last.role, lastTail: (msgs.slice(-2).map((m) => `[${m.role}] ${text(m.content || '').slice(-500)}`).join(' ')).slice(-900),
    })}\n`);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const chunk = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
    const delta = { reasoning: 'Following the script.' };
    if (step.text) delta.content = step.text;
    if (step.calls) delta.tool_calls = step.calls.map((c, i) => ({ index: i, id: `call_${n}_${i}`, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input) } }));
    chunk({ model: 'fake-glm', provider: 'ScriptedFake', choices: [{ index: 0, delta }] });
    chunk({ choices: [{ index: 0, delta: {}, finish_reason: step.calls ? 'tool_calls' : 'stop' }] });
    chunk({ choices: [], usage: { prompt_tokens: usage, completion_tokens: 50, prompt_tokens_details: { cached_tokens: 0 } } });
    res.write('data: [DONE]\n\n');
    res.end();
  });
});
server.listen(0, '127.0.0.1', () => { fs.writeFileSync(portFile, String(server.address().port)); });
