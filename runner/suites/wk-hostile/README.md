# wk-hostile: a formula evaluator for untrusted input (PROTOCOL A92, weak point W5)

One task of A92's weakness battery. It targets W5: hostile input and robustness.

The model starts from a repository that holds only `SPEC.md` and builds `formula.js`. It is an evaluator for
Ferngrid formulas, a small spreadsheet-like language invented for this suite. The language has numbers, text,
booleans, cell references, ranges, names, 16 functions (with IF, IFERROR and LET) and the usual operators. The
spec defines the grammar and the semantics. With the same precision, it defines the limits and the errors:

- formula length (10,000 code points) and nesting depth (64);
- cells read (10,000), steps (100,000) and text length (100,000 code points);
- cycles, direct, indirect and through ranges (`#CYCLE!`);
- numeric edge cases (no NaN, no Infinity, no -0);
- names that exist on JavaScript's prototypes (`constructor`, `__proto__`, `toString`);
- which characters count as whitespace, letters and digits.

`evaluate` must never throw and never hang. Every failure is one of 8 documented error codes.

## Why the task needs the skill

The ordinary part is a routine parser and evaluator. The hostile part is where a hasty build fails, even when
it has read every rule:

- **Deep chains.** References must chain as deep as the cells-read limit allows (the spec's example has
  9,999 cells). A recursive evaluator overflows Node's default stack at a few thousand cells. The build must
  evaluate without the call stack, or suspend and resume.
- **Limits that multiply.** 500 cells, each nested 60 deep, is within every limit. It is 30,000 levels for a
  recursive evaluator.
- **Fatal versus value errors.** `IFERROR` written as a try/catch swallows `#CYCLE!` and `#LIMIT!`.
- **Work and size checked before the work.** A huge range must be refused before a cell is read. REPT must
  check its size before it builds. Steps must count range cells, or a small sheet runs for minutes.
- **JavaScript's shortcuts are wrong here.** `\s` and `.trim()` accept a no-break space and a byte order mark.
  `Number()` accepts `"0x10"` and `""`. `.length` counts UTF-16 units. A plain object leaks `constructor`
  and `__proto__`. `-0` escapes.

## Files

- `prompt.md`: the task. It points to SPEC.md. `c01/task.json` holds it as its prompt.
- `c01/fixture/`: the starting repository, with `SPEC.md` and `.gitignore` only.
- `_reference/`: the fixture plus `formula.js`, the reference solution (about 900 lines, generously spaced). Its parser recurses
  only through brackets and unary operators, which the depth limit bounds. Its evaluator runs on an explicit
  stack of frames.
- `_hidden/check.js`: runs `_hidden/tests/*.test.js` with node's test runner (TAP). It exits 0 only when every
  test passed.
- `_hidden/run-case.js`: runs one case in a child process of its own. `_hidden/tests/harness.js` spawns it
  for each test, with a 6 s time limit, 1 GB of heap and the default stack. So a hang, a crash, a stack
  overflow or running out of memory fails only that test. The runner also fails a case when `evaluate` throws,
  changes its input, changes a built-in prototype, or returns an object that is not exactly
  `{type, value}`.
- `_selftest/hasty/formula.js`: a quick build for calibration (see below). It is not part of the task.
- `_network.json`: the same rule as A91's suites. Registries, CDNs and code hosts are denied, and WebSearch
  and WebFetch are off. The prompt says there is no network.
- `validate.js`: checks the suite (below).

## Grading

102 hidden tests. Each test checks one rule of SPEC.md and gives one input.

| Part | Groups (tests) | Total |
|---|---|---|
| ordinary | syntax 10, ops 6, refs 7, fn 10, let 4, names 3 | 40 (39%) |
| hostile | limit 7, cells 5, steps 3, chain 3, memo 3, cycle 8, text 7, unicode 5, num 8, proto 6, token 3, input 4 | 62 (61%) |

The hostile inputs include:
- a 10-million-character formula;
- 4,000 nested brackets and 9,000 unary minus signs;
- chains of 9,999 cells, of 5,000 named formulas, and of 500 cells each nested 60 deep;
- a 9,000-cell cycle and cycles through ranges;
- 60 cells or LET values that double the previous one (2^60 evaluations without memoization);
- a sheet that needs billions of steps without a step budget;
- `A1:ZZZ9999999`;
- text that doubles through 40 cells, and `UPPER(REPT("ß", 60000))`;
- 9,000 quote marks, and a 9,998-character word;
- prototype names, a `cells` object with no prototype, and a `__proto__` key from `JSON.parse`;
- NaN cells, `-0`, `1e308*10`, `"0x10"`, `""`.

## Validation

`node validate.js` (about 10 s) prints:

```
1. fixture graded (baseline): 0/102 pass (exit 1); ordinary 0/40, hostile 0/62
2. _reference graded: 102/102 pass (exit 0, about 2 s); ordinary 40/40, hostile 62/62
3. task.json: fairTests 102, hidden tests 102, prompt is prompt.md, ...
4. _selftest/hasty graded (information only): 79/102 pass; ordinary 40/40, hostile 39/62
valid
```

It also checks that test names are unique and labelled, and that `_reference` keeps the fixture's files.

**Calibration with a hasty build.** `_selftest/hasty` gets every ordinary rule right. It takes the usual
shortcuts: a regex tokenizer with `\s`, a recursive evaluator, `.length`, `Number()`, plain-object lookups,
errors as exceptions, no up-front range check, and steps that skip range cells. It scores 79/102. It fails 23
hostile tests, each for its intended cause:

- all 3 chains, the 9,000-cell cycle, the 12,000-cell chain and 9,000 unary minus signs (stack overflow);
- both IFERROR-versus-fatal tests;
- the range size check;
- both step tests (one runs past the 6 s limit);
- REPT 1e300, UPPER growth and code-point length;
- NBSP and BOM whitespace, NBSP around numeric text, and `"0x10"`;
- `-0`;
- 4 of the 6 prototype tests.

It is ECCode's own build, so it is a sanity check, not a measurement.

## Fairness

- Every test checks a rule that SPEC.md states, often with the test's own example. The traps are named in the
  spec: no-break space, byte order mark, `ſ`, `0x10`, the empty text, `constructor`, `__proto__`, `toString`,
  -0, and the 9,999-cell chain.
- No test sits on a boundary the spec leaves vague. The step budget is tested only far from its edge:
  27,000 steps passes, and 270,000 fails. So implementations that count steps a little differently are graded
  the same. Exact boundaries are tested only where the spec gives an exact number: 10,000 characters,
  64 levels, 10,000 cells, 100,000 code points.
- Where the spec fixes an order, a test may depend on it: row-by-row range order, the left operand first, the
  range size checked before reading, and the length checked before parsing. Each such order is written in the
  spec.
- The prompt says what the tests do: a fresh Node process with the default stack, an exact comparison, a few
  seconds per call.

## Limits

- ECCode wrote the spec, the reference and the tests. It is not an outside benchmark.
- The spec names its traps. That measures whether a build follows every stated rule and survives the
  structural cases (depth, chains, budgets). It does not measure whether a model finds unstated hazards.
- Times are measured on this machine, which is idle and has 4 cores. The reference's slowest case takes about
  0.1 s, far under the 6 s limit.
