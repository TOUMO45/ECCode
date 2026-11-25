'use strict';
// The configurations under comparison. FREE is the whole of what the target
// model is told: the repository path, its tools (declared to the API), and one
// line. GUIDED and SENIOR were written after the FREE failure study
// (results/proj-free.study.md), each addition naming the failure it targets.
// Asking for a configuration that does not exist is an explicit error, never
// a silent FREE run.

const senior = require('./senior');

const AUTO_REPLY = 'No one is available to answer. Make a reasonable assumption, note it, and continue.';

const configs = {
  free: {
    id: 'free',
    system: (root) =>
      `You are working in the repository at ${root}. You can run shell commands with the bash tool and view and edit files with the str_replace_based_edit_tool tool.\n` +
      'Work until the task is done, then reply DONE with a short summary of what you changed.',
    // Mechanisms the loop enforces for this configuration (none for FREE).
    mechanisms: [],
  },
  // GUIDED: SENIOR's working method as text only, no mechanism (the ablation:
  // what the words alone buy). Written from the FREE project study.
  guided: {
    id: 'guided',
    system: (root) => senior.SYSTEM(root).split('\n\nWhen everything on your checklist')[0] + '\n\nWhen everything on your checklist is done and checked, reply DONE with a short summary.',
    mechanisms: [],
  },
  // SENIOR: the working method plus what the harness enforces (lib/senior.js):
  // a done gate that runs the project's tests and an independent tester's
  // acceptance tests written from the task alone, kept and re-run as the
  // regression suite of later items, failures sent back to the model.
  // GATE: FREE's one line plus SENIOR's done gate, no working method. From round 2:
  // under SENIOR's method a weak builder kept testing in circles (MiniMax, task 7:
  // 105 tool calls and no DONE where FREE took 35); the value came from the gate.
  gate: {
    id: 'gate',
    system: (root) => configs.free.system(root),
    mechanisms: ['done_gate', 'independent_qa', 'qa_regression'],
    gate: true,
  },
  // PIPELINE (lib/pipeline.js): a brief becomes spec.md, design.md and plan.json in
  // three small checked steps, then one conversation per slice, each ending at the gate.
  pipeline: {
    id: 'pipeline',
    system: (root) => require('./pipeline').SYSTEM(root),
    mechanisms: ['plan_artifacts', 'slices', 'done_gate', 'independent_qa', 'qa_regression'],
    gate: true,
    pipeline: true,
  },
  senior: {
    id: 'senior',
    system: (root) => senior.SYSTEM(root),
    mechanisms: ['done_gate', 'independent_qa', 'qa_regression'],
    gate: true,
  },
};

const PENDING = {
  eccode: 'ECCODE (the toolkit itself, installed into the repository) is not wired into this runner; SENIOR is its mechanisms as the harness enforces them',
};

class UnsupportedError extends Error {
  constructor(message) {
    super(message);
    this.code = 'UNSUPPORTED';
  }
}

function getConfig(id) {
  if (configs[id]) return configs[id];
  if (PENDING[id]) throw new UnsupportedError(PENDING[id]);
  throw new UnsupportedError(`unknown configuration ${JSON.stringify(id)}: one of ${Object.keys(configs).join(', ')}`);
}

/** The model's final message counts as finished when it says DONE (as a word). */
function saysDone(text) {
  return /\bDONE\b/.test(text || '');
}

module.exports = { getConfig, configs, AUTO_REPLY, saysDone, UnsupportedError };
