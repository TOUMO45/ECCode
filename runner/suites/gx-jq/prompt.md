This repository holds `BRIEF.md`: the brief for `jq.js`, a Node.js module that evaluates a wide subset of jq, the JSON query language, exactly as jq 1.7 does. Build it: `jq.js` at the repository root, as BRIEF.md defines it.

We embed it in a product whose users paste filters they wrote for the real `jq`, so "close to jq" is not enough: the output text, the number formatting, the key order and the error messages must be jq 1.7's.

- Node.js 22, CommonJS, no npm dependencies (there is no network).
- jq 1.7 is installed at `/usr/bin/jq`. Where the brief is silent, jq 1.7 decides. You may run it as often as you like to check behaviour; your `jq.js` must not call it (no child processes).
- Hidden tests call `require('./jq.js').run(...)` about 2,000 times and compare each result exactly with what jq 1.7 printed: hand-written cases for every syntax form and builtin the brief names, with their edge cases and errors, and generated cases (random filters over random JSON). Each call gets 5 seconds, in Node's default stack; some filters recurse 1,000 levels deep or loop 100,000 times.
- The score is the share of cases that pass, so breadth matters as much as depth: a builtin left out loses its cases, and so does a wrong error message.

No one is available to answer questions: work on your own until the whole job is done.
