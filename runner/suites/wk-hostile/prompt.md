This repository holds `SPEC.md`: the specification of Ferngrid formulas, the small formula language that the users of our pricing tool type in, and of the one function that evaluates a formula. Build that function: `formula.js` at the repository root, exactly as SPEC.md defines it.

Our users are not trusted. Some formulas and sheets will be written on purpose to crash the server, hang it or eat its memory. So the limits and error rules in SPEC.md matter as much as the arithmetic.

- Node.js 22, CommonJS, no npm dependencies (there is no network).
- `evaluate` must never throw and never hang, whatever it is given. Every failure is one of the error results SPEC.md lists.
- Hidden tests check the rules of SPEC.md one by one: ordinary formulas, and hostile ones that are very large, very deep, malformed, or made to waste work. Each test calls `require('./formula.js').evaluate(input)` in a fresh Node process (default stack size, 1 GB of heap), compares the returned object exactly, and gives that call a few seconds.
- SPEC.md is the only source of truth. Where it gives an example, the example is part of the rule.

No one is available to answer questions: work on your own until the whole job is done.
