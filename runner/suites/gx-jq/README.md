# gx-jq: a wide subset of jq 1.7 in Node.js, graded against jq itself (PROTOCOL A101, candidate 1)

The first candidate of A101's gap search. A92 and A93 showed that small, focused tasks do not separate
Haiku 5.5 from a top model, and that a wide task with many precisely tested rules does. So this task is wide
on purpose and checked deeply.

The model starts from a repository that holds only `BRIEF.md` and builds `jq.js`: one function,
`run({ filter, inputs, args, null_input, slurp })`, that evaluates a jq filter over the input text and
returns the output lines of `jq -c`, plus jq's error message when it stops with one. jq 1.7 is installed at
`/usr/bin/jq`. The brief says: where it is silent, jq 1.7 decides; the model may run jq to check behaviour;
its `jq.js` must not call it. The answer key is at hand, as SQLite was for minisql-xl.

## What it tests

2,008 hidden tests in 44 groups. Each test is one call of `run`, compared exactly with what jq 1.7 printed.

| Part | Groups (tests) | Total |
|---|---|---|
| hand-written | basic 24, access 36, slice 32, iterate 30, arith 48, number 48, compare 36, logic 32, cond 30, trycatch 40, errmsg 50, reduce 32, def 40, vars 36, label 40, string 48, format 40, object 40, coll 48, paths 48, math 39, regex 48, io 36, assign 40, types 33, deep 24, compile 24 | 1,022 |
| generated | gen-arith, gen-string, gen-array, gen-object, gen-select, gen-sort, gen-reduce, gen-path, gen-assign, gen-cond, gen-format, gen-regex, gen-destructure, gen-slice, gen-def, gen-mixed, gen-errors: 58 each | 986 |

204 cases end in an uncaught error whose message is compared, and 35 are compile errors.

- **Hand-written cases** (`build/hand.js`) cover each rule of the brief with its edge cases: null
  propagation, indexes and slices that are negative, fractional or out of range, code points against UTF-16
  units, every operator against every pair of types, jq's order of types, `//` with several outputs, `try`
  inside `reduce`, `label`/`break` nesting, destructuring and `?//`, closures and shadowing, path expressions
  and their errors, `|= empty`, `@sh` on arrays, `@csv` quoting, the number literal that keeps its text
  (`1.000`, `1E+2`, `100000000000000000001`), `1e+17` against `1000000000000000`, error messages with
  shortened values, `input` when none is left, and so on.
- **Generated cases** (`build/gen.js`, seed 20261212) are random pipelines over random JSON: numbers,
  strings, arrays of records, nested documents, mixed arrays. Each stage is drawn from a typed table (112
  entries, most with dozens of variants and random sub-expressions), so most pipelines make sense; a small
  share of stages is mismatched on purpose, so jq's error paths are exercised too (gen-errors: 45% mismatched
  stages).
- **deep** holds the robustness cases: recursion 1,000 levels deep, tail and not, data nested 1,000 deep,
  loops of 100,000 iterations, generators cut off early. The brief gives these numbers.

## Why it should separate models

- **Width.** About 40 syntax forms, 9 formats and 136 builtin signatures. Every one left out, or half done,
  costs its cases in several groups, because the generated pipelines mix them.
- **Exactness.** The comparison is with jq's own text. A build that is "about right" loses the number
  formatting, the key order, the code point rules, the error messages and jq's many small surprises
  (`[1,2,3,4,5] | .[] |= empty`, `"abc" * 0`, `[] | add`, `limit(-1; ...)`).
- **Verification depth.** The oracle is free to call. A91's minisql probes showed the difference there (A92's
  review): Fable compared about 2,500 statements with SQLite and fuzzed about 30,000; Haiku compared about
  400. The same habit decides this task.
- **Structure.** Backtracking generators, closures, path tracking for assignment, `label`/`break`, deep
  recursion without overflowing Node's stack: a design chosen in the first ten minutes limits the score.

`_selftest/hasty` shows what a quick build gets: 864/2,008 (43%). It is a real evaluator for the core
(paths, pipes, arithmetic, comparisons, `if`, `try`, `reduce`, `foreach`, variables, about 60 builtins) that
takes the usual shortcuts. It is ECCode's own build, so it is a sanity check, not a measurement.

## How the expected results were produced

`node build.js` (about 60 s) runs `/usr/bin/jq` on every filter and stores what jq printed, in
`_hidden/cases-hand.json` and `_hidden/cases-gen.json`. No expected value was written by hand, and none comes
from an implementation of ours: the tests' author never had a solution. The build is reproducible: repeated
runs give the same files, byte for byte.

- jq runs with the options of the case and the fixed environment of `_hidden/env.json`.
- `run` stops at the first error, while the `jq` command goes on with the next input. So for a case that
  ends in an error, jq runs a second time with stdout and stderr in one file, unbuffered, and the outputs
  before the first error line are kept.
- A candidate is dropped when jq does not end within 1 s, is killed, reports a usage or input error, prints
  bytes that are not UTF-8, or prints something else the second time. Generated candidates that do not
  compile are dropped.
- Each group is then cut to its size, evenly through its list (4,424 hand-written candidates give 1,022).
  Where the cut left out the only cases of a builtin that the brief names, one is put back, so every named
  builtin is used by at least one hand-written case.

**Fairness rules that the build enforces** (`build/allowed.js`, `excluded()` in `build.js`):

- A filter may only call builtins that BRIEF.md lists. The build compares every word of every filter with
  jq 1.7's own list of 218 builtins and fails on one that the brief does not name.
- No expected text may hold a message of jq's JSON parser (`... (while parsing '0x10')`) or of Oniguruma. The
  brief says these are not compared.
- A regex function runs on non-ASCII text only in the hand-written regex group, and only with patterns that
  cannot match the empty string and use no class and no `i` flag. jq 1.7 steps byte by byte after an empty
  match, which no implementation should have to copy; Oniguruma's `\w` follows Unicode. No regex meets a line
  break.
- `pow`, `log*` and `exp*` appear only in hand-written cases, with operands whose result should not depend
  on the math library (the kept cases were compared with Node's `Math` by hand; the generator does not use
  them).

## Files

- `prompt.md`: the task. `c01/task.json` holds it as its prompt.
- `c01/fixture/`: the starting repository, with `BRIEF.md` and `.gitignore` only.
- `build.js`, `build/hand.js`, `build/gen.js`, `build/allowed.js`: the case builder (above). Not part of the
  task and not copied anywhere.
- `_hidden/check.js`: runs `_hidden/tests/*.test.js` with node's test runner (TAP), one test per case. Exit 0
  only when every test passed.
- `_hidden/tests/harness.js`: runs the cases in child processes, 40 cases per child, 2 children at a time
  for each of the two test files. A child prints one result line per case. If no line comes within 5 s the
  child is killed, that case fails, and a new child takes the rest of the batch; the same when a child dies.
  So a hang, a crash or a stack overflow fails only its case. After 60 timeouts in one test file the cases
  not yet run fail without being run (the brief says so); that bounds a build that hangs everywhere to about
  3 minutes.
- `_hidden/run-case.js`: the child. It enforces "no child process" three ways: the environment's PATH has
  no jq; `require('child_process')`, `worker_threads` and `cluster` throw; and the source of every module
  that `jq.js` loaded is searched for those names and for `process.binding`. Only files that `jq.js` loads are
  searched, so a build's own test scripts may run jq.
- `_hidden/env.json`: the environment of the children and of jq at build time (`GXJQ_*` variables for the
  `env` and `$ENV` cases).
- `_reference/`: the fixture plus a `jq.js` that passes every case. **It is not an implementation**: it
  hands the work to `/usr/bin/jq`. It exists only to check that the cases are consistent with the harness.
  It breaks the brief's rule, so `run-case.js` lets it through only with `GXJQ_REFERENCE_MAY_SPAWN=1`, which
  only `validate.js` sets. Graded as any build is, it scores 0.
- `_selftest/hasty/jq.js`: the quick build (above).
- `_network.json`: the same rule as A91's suites. Registries, CDNs and code hosts are denied, and WebSearch
  and WebFetch are off. The prompt says there is no network.
- `validate.js`: checks the suite (below).

## Validation

`node validate.js` (about 15 s) prints:

```
1. fixture graded (baseline): 0/2008 pass (exit 1, about 1 s); hand-written 0/1022, generated 0/986
2. _reference graded: 2008/2008 pass (exit 0, about 5 s); hand-written 1022/1022, generated 986/986
   graded as a build (no permission to start a process): 0/2008 pass
3. task.json: fairTests 2008, hidden tests 2008, prompt is prompt.md, ...
   2008 tests in 44 groups: 1022 hand-written, 986 generated
4. _selftest/hasty graded (information only): 864/2008 pass; hand-written 585/1022, generated 279/986
valid
```

It also checks that test names are unique and labelled, that every stored case has a usable expected result,
and that `_reference` keeps the fixture's files.

The hasty build by group: gen-arith 29/58, gen-string 34/58, gen-array 24/58, gen-object 19/58,
gen-select 27/58, gen-sort 39/58, gen-reduce 23/58, gen-path 3/58, gen-assign 0/58, gen-cond 26/58,
gen-format 1/58, gen-regex 1/58, gen-destructure 1/58, gen-slice 31/58, gen-def 0/58, gen-mixed 4/58,
gen-errors 17/58, basic 23/24, access 34/36, slice 28/32, iterate 25/30, arith 40/48, number 20/48,
compare 34/36, logic 30/32, cond 30/30, trycatch 37/40, errmsg 16/50, reduce 28/32, def 1/40, vars 16/36,
label 17/40, string 37/48, format 0/40, object 30/40, coll 35/48, paths 0/48, math 17/39, regex 10/48,
io 28/36, assign 0/40, types 13/33, deep 12/24, compile 24/24.

Grading one project takes 2 to 7 s for a build that answers quickly, and at most about 3 minutes for one
that hangs on every case (measured: 107 s with the earlier limit of 40 timeouts; the limit is now 60).

## Left out, and why

- `toarray`, `trim`, `ltrim`, `rtrim`, `leaf_paths`, `have_literal_numbers`, `splits/0`, `getpath/2`, `ascii`:
  jq 1.7 as installed does not define them.
- `@base32`, `@base32d`: this jq 1.7 answers "base32 is not a valid format".
- Dates, SQL-style builtins, `input_filename`, `input_line_number`, `$__prog_args`, modules, `halt`,
  `debug`: as the protocol asked.
- Messages of jq's JSON parser and of Oniguruma, empty regex matches and character classes on non-ASCII
  text, regex flags `s`, `l`, `p`, regex on text with line breaks, `pow`/`log`/`exp` on operands where the math
  library decides the last digit, comparisons of number literals beyond a double's precision: an
  implementation could not be expected to reproduce them, or JavaScript and jq's libraries differ.
- Candidates on which jq 1.7 is killed, prints bytes that are not UTF-8 (`@base64d` of data that is not
  text, a message cut inside a character) or runs longer than 1 s: dropped by the build (about 60 of the
  4,424 hand-written candidates, counting the excluded messages).
- Present although the protocol's list did not name them: the assignment operators, the type selectors,
  `pick`, `scan`, `isempty`, `abs`, `significand`, `log2`/`log10`/`exp*`, `$ARGS`. `abs` and `significand`
  were checked to exist in this jq 1.7. The brief lists every one.

## Limits

- **No independent implementation has passed the cases.** The reference is jq itself, so "the reference
  passes" shows that the cases and the harness agree, not that a Node build can reach 100%. Every expected
  value is deterministic text from jq 1.7, and the exclusions above remove what we know cannot be
  reproduced; a top model's probe is the real test of whether 98% is reachable.
- ECCode wrote the brief and chose the filters. It is not an outside benchmark.
- The brief names its areas but not every oddity: it says "jq 1.7 decides". That is the point of the task
  (the oracle is at hand), and it means a build that does not compare with jq loses many cases.
- Some cases depend on a jq 1.7 detail that other versions do differently (the kept number literal,
  `nan < nan`, `limit` with a negative count, `|= empty` on arrays, the message of `input` with no input
  left). A model that remembers another version must check with the installed one. Their share was not
  counted.
- The no-child-process check is a text search plus a `require` hook. It stops honest mistakes and the plain
  shortcut, not a build that hides the call on purpose.
- Times are measured on this machine (4 cores, idle).
