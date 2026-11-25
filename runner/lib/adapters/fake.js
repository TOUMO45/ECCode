'use strict';
// A scripted model for tests: it returns the responses of a script in order,
// whatever it is sent, and keeps every request it received. It costs nothing
// and needs no network. A script entry is a response
// ({content, stop_reason, usage?}) or a function (request) => response.

const fs = require('fs');
const { TOOLS } = require('./anthropic');

function create({ script, model = 'fake', costPerTurn = 0 }) {
  const steps = typeof script === 'string' ? JSON.parse(fs.readFileSync(script, 'utf8')) : script;
  const requests = [];
  let i = 0;
  return {
    name: 'fake',
    model,
    tools: TOOLS,
    capabilities: { nativeToolUse: true, tools: TOOLS.map((t) => t.type) },
    requests,
    costOf: () => costPerTurn,
    async send(req) {
      requests.push(JSON.parse(JSON.stringify(req)));
      if (i >= steps.length) {
        const err = new Error('fake script exhausted');
        err.status = null;
        throw err;
      }
      const step = steps[i++];
      const r = typeof step === 'function' ? step(req) : step;
      return { usage: { input_tokens: 10, output_tokens: 5 }, ...r };
    },
  };
}

/** Shorthands for writing scripts. */
const say = (text, stop_reason = 'end_turn') => ({ content: [{ type: 'text', text }], stop_reason });
let ids = 0;
const bash = (command) => ({ content: [{ type: 'tool_use', id: `toolu_${++ids}`, name: 'bash', input: { command } }], stop_reason: 'tool_use' });
const edit = (input) => ({ content: [{ type: 'tool_use', id: `toolu_${++ids}`, name: 'str_replace_based_edit_tool', input }], stop_reason: 'tool_use' });
const call = (name, input) => ({ content: [{ type: 'tool_use', id: `toolu_${++ids}`, name, input }], stop_reason: 'tool_use' });

module.exports = { create, say, bash, edit, call };
