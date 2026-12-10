This repository holds `SPEC.md`: the billing rules of Larkspur Works, a co-working space. Implement them.

Deliver `index.js` at the repository root, exporting the function `invoice(input)` that SPEC.md section 1 describes. Node.js 22, CommonJS, no npm dependencies.

SPEC.md is the only source of truth. There is no reference implementation, no sample data beyond its three worked examples, and no one to ask: turn the rules into checks of your own. Hidden tests will call `invoice` with many inputs and compare the results with what SPEC.md says, value by value. They cover every numbered rule, the error codes and paths, the precedence section, and the rounding at each point section 14 names, often with several rules applying at once.

Work on your own until the whole job is done.
