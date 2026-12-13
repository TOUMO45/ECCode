# jq.js: a subset of jq 1.7 as a Node.js module

Build `jq.js` at the root of this repository: a CommonJS module for Node.js 22, with no dependencies, that
evaluates jq filters exactly as **jq 1.7** does.

**jq 1.7 is installed at `/usr/bin/jq`. Where this brief is silent, jq 1.7 decides.** You may run it as much as
you like to check behaviour. Your `jq.js` must not call it: no child processes, no workers, no network. The
result must be your own evaluator.

This brief names every syntax form and every builtin that is tested. It describes them only briefly: jq 1.7
decides the exact output, including number formatting, key order, error messages and its oddities.

## 1. The interface

```js
const { run } = require('./jq.js');
const result = run({ filter, inputs, args, null_input, slurp });
```

`run` is synchronous. It may be called many times in one process; calls must not influence each other.

| Option | Type | Meaning |
|---|---|---|
| `filter` | string | The jq program. |
| `inputs` | string | The raw input text, as jq reads it from stdin: zero or more JSON texts, with optional whitespace between them (`1 2`, `{"a":1}[2]"x"` and an empty string are all legal). Tests only give valid JSON. |
| `args` | object, optional | Named arguments. `{name: {string: "v"}}` is `--arg name v` (the string `v`). `{name: {json: "<JSON text>"}}` is `--argjson name <JSON text>` (the parsed value). Each is the global variable `$name`. |
| `null_input` | boolean, optional | jq's `-n`: the filter runs once with `null` as input; the inputs stay available to `input` and `inputs`. |
| `slurp` | boolean, optional | jq's `-s`: all inputs are read into one array, and the filter runs once on it (also when there is no input: `[]`). With `null_input` too, jq 1.7 decides (`.` is `null`, and `input` gives the array). |

Optional options may be absent. Without `null_input` and `slurp`, the filter runs once per input, in order.

`run` returns one of three shapes:

- `{ outputs: [...] }`: the filter ran to the end. `outputs` holds one string per output value, across all
  inputs, in order: **exactly the line that `jq -c` prints for that value** (compact JSON, with jq 1.7's
  number formatting, string escapes and key order).
- `{ outputs: [...], error: "<message>" }`: jq raised an error that nothing caught. `outputs` holds the values
  printed before the error. **`run` stops at the first error.** (The `jq` command would go on with the next
  input; `run` does not.) `error` is the text jq 1.7 prints on stderr after the prefix
  `jq: error (at <location>)` and the one separator that follows it (`": "` or `" "`):

  | jq prints | `error` |
  |---|---|
  | `jq: error (at <stdin>:1): Cannot index number with string "a"` | `Cannot index number with string "a"` |
  | `jq: error (at <stdin>:0): boom` (from `error("boom")`) | `boom` |
  | `jq: error (at <stdin>:0) (not a string): {"a":1}` (from `error({a:1})`) | `(not a string): {"a":1}` |
  | `jq: error (at <unknown>) (not a string): null` (from `error(null)` with `null_input`) | `(not a string): null` |

  The location is not compared, only the message. A message may hold line breaks. jq shortens long values in
  its messages (`string ("aaaaaaaaaa...) and number (1) cannot be added`); the message must match exactly, so
  the shortening too.
- `{ outputs: [], compileError: true }`: jq 1.7 rejects the filter before running it (exit status 3). The
  message is not compared. Tested compile errors: syntax errors; a variable that is not defined; `break` with a
  label that is not defined; a function that is not defined, which is tested only with names that are no
  builtin of any jq version (`nosuchfunction`) or with a builtin of section 4 called with a number of arguments
  it does not have (`map`, `length(1)`, `sub("a")`); and a function used before its definition.

`run` must not throw and must not print.

## 2. How it is tested

Hidden tests call `run` about 2,000 times: half hand-written cases (each rule below, with its edge cases and
its errors), half generated cases (random filters composed from the forms below, over random JSON). Every
expected result was produced by running `/usr/bin/jq` 1.7. A case passes when `outputs`, and `error` or
`compileError` when there is one, are exactly equal.

- The tests run in Node 22 with its default stack size and 1 GB of heap, in batches inside fresh processes.
  A call gets 5 seconds. A call that hangs or crashes the process fails its case. Hangs are expensive: after
  60 calls that ran out of time in one half of the tests, the rest of that half is failed without being run.
- **Depth and size.** Some filters recurse 1,000 levels deep, in tail position or not
  (`def f: if . == 0 then 0 else (. - 1 | f) + 1 end; 1000 | f`). Some data is nested 1,000 levels deep
  (through `..`, `tojson`, `paths`, `flatten`, `walk`, `==`). Some loops run 100,000 times or produce 100,000
  values (`range`, `reduce`, `foreach`, `limit`, `until`, `while`, `repeat`, `recurse`, `first`, `last`, `nth`,
  `any`, `all`, `isempty`, `label`/`break`), and a generator may be cut off early
  (`first(range(10; 100000000))`). None of this may overflow the stack or take more than a few seconds.
- The tests' processes have a small fixed environment with no `jq` on the `PATH`. `env` and `$ENV` are
  `process.env`; the tests read only a few variables that the test environment sets itself.
- `jq.js`, and every file it loads, must not load `child_process`, `worker_threads` or `cluster`, and must not
  use `process.binding`. A build that does fails every case. (Your own test scripts may of course run jq.)

## 3. The language

Everything here behaves as in jq 1.7.

**Values and output.** JSON values. Objects keep jq's key order in the output (`{b:1,a:2}` prints
`{"b":1,"a":2}`, and `.[]`, `keys_unsorted` and `to_entries` follow that order), while `keys` is sorted by
code point. Strings are sequences of Unicode code points: `length`, indexes, slices, `explode`, regex offsets
and sort order all count code points, not UTF-16 units; `utf8bytelength` counts bytes. A duplicate key in an
object keeps its first position and its last value.

**Numbers.** IEEE doubles, printed as jq 1.7 prints them: 17 significant digits at most, integer-valued
doubles without a fraction, and jq's exponent form (`1e+17`, `1e-05`, `1.7976931348623157e+308`). `nan`
prints as `null`; infinities print as the largest double. In addition jq 1.7 keeps the **original decimal text
of a number literal** (in the input, in the filter, in `--argjson`, in `tonumber`/`fromjson`) for as long as
the number is only passed around and not computed with: `1.000` stays `1.000`, `100000000000000000001` keeps
all its digits, `[1.10]` prints `[1.10]`, and an exponent is printed in jq's canonical form (`1e2` prints
`1E+2`, `1.5e300` prints `1.5E+300`, `1e1000` prints `1E+1000`). Arithmetic and math functions give a plain
double (`1.0 + 0` prints `1`, `100000000000000000001 + 0` prints `1e+20`). Which operations keep the literal
and which do not: jq 1.7 decides. Comparisons between two literals that differ only beyond a double's
precision are not tested.

**Syntax forms.**

- Identity `.`; recursive descent `..`; field access `.a`, `.a.b`, `."a b"`, `.["a"]`, `.a["b"]`, `.a.["b"]`;
  optional forms `.a?`, `.[0]?`, `.[]?` and `?` after any term; index `.[n]` (negative and fractional `n`);
  slices `.[a:b]`, `.[a:]`, `.[:b]` on arrays, strings and `null` (negative, fractional and `null` bounds);
  iteration `.[]`; `.[expr]` with a string, number, array or object key expression as jq allows; all of
  these after any term (`{a: 1}.a`, `[1, 2][0]`, `.a[1:][0]`); keywords as field names (`.if`, `.and`).
- Several outputs anywhere: an operand, an index, an argument or a condition that produces several values
  gives several results, in jq's order (`[(1, 2) + (10, 20)]`, `.[(0, 1)]`, `range(0, 1; 3, 4)`).
- Pipe `|`, comma `,`, parentheses, comments (`#` to the end of the line).
- Literals: numbers, strings with JSON escapes, `null`, `true`, `false`, arrays `[...]`, objects.
- String interpolation `"a\(expr)b"` (nested too), and format strings `@base64 "x\(expr)"`.
- Formats: `@text @json @html @uri @csv @tsv @sh @base64 @base64d`. (`@name` with an unknown name is an error
  at run time, not at compile time.)
- Object construction: `{a: 1}`, `{"a b": 1}`, `{"k\(expr)": 1}`, `{(expr): v}`, `{a}`, `{"a"}`, `{$x}`,
  `{$__loc__}`, `{@base64 "k": 1}`, keywords as keys (`{if: 1}`, `{and: 1}`), several outputs in a key or a
  value (the product, in jq's order). As in jq's grammar, an object value without parentheses may only be a
  term, or terms joined by `|`: `{a: 1 + 2}` is a compile error, `{a: (1 + 2)}` is not. A key that is a
  constant and not a string (`{(1): 2}`) is a compile error too; a key computed at run time that is not a
  string is a run-time error.
- Arithmetic `+ - * / %` and unary `-` on all types: number arithmetic, string concatenation, array
  concatenation and subtraction, object merge (`+`) and deep merge (`*`), string repetition (`"ab" * 3`),
  string division (`/` splits), `null` as the identity of `+`, `%` on truncated integers, division by zero as
  an error. Every other pair of types is an error with jq's message.
- Comparisons `== != < <= > >=` over jq's total order (null < false < true < numbers < strings < arrays <
  objects; strings by code point; arrays element by element; objects by their sorted keys, then their values).
- `and`, `or`, `not`; the alternative operator `//`; operator precedence and associativity as in jq.
- `if c then a else b end`, `elif`, and `if` without `else` (jq 1.7); several outputs in the condition.
- `try e`, `try e catch h`, `e?`, `error`, `error(value)` (any value, `null` too).
- `reduce SOURCE as PATTERN (init; update)`; `foreach SOURCE as PATTERN (init; update)` and
  `foreach SOURCE as PATTERN (init; update; extract)`.
- Variables `expr as $x | body`; destructuring patterns `as [$a, $b]`, `as {a: $x}`, `as {$a}`,
  `as {"a": $x}`, `as {(expr): $x}`, `as {$a: [$x]}`, nested (`as [$a, {b: $c}]`); destructuring alternatives
  `as [$a] ?// {a: $a} ?// $a`.
- `$__loc__` (`{"file":"<top-level>","line":N}`), `$ENV`, `$ARGS` (`{"positional":[],"named":{...}}`), and the
  named arguments of `args`.
- Functions: `def f: body;`, `def f(g; h): body;` (filter parameters, closures over the caller's context),
  `def f($a; $b): body;` (value parameters, also usable as `a` and `b`), nested definitions, definitions
  inside expressions (`1 | def f: . + 1; f`), recursion and mutual nesting, redefinition and shadowing
  (builtins too), same name with different numbers of parameters.
- `label $name | ...` and `break $name`, nested.
- Assignment: `=`, `|=`, `+=`, `-=`, `*=`, `/=`, `%=`, `//=` on any path expression (`.a`, `.[0]`, `.[]`,
  `.[1:]`, `..`, `.a[].b`, `(.[] | select(c))`, `first`, `last`, `getpath(p)`, several paths, `empty` on the
  right-hand side, `|= empty`).
- Path expressions wherever jq needs one (`path(f)`, `paths(f)`, `del(f)`, `pick(f)`, the left-hand side of
  an assignment), with jq's error for an expression that is not a path
  (`Invalid path expression with result ...`). Inside a path expression the tests use field access, indexes,
  slices, `.[]`, `..`, `|`, `,`, `//`, `if`, `try`, `?`, `select`, `recurse`, `first`, `last`, `limit`,
  `getpath`, `empty`, `reduce`, `foreach`, `label`/`break`, variables and user-defined functions made of these.

## 4. Builtins

With the number of arguments in which each is tested (`f/0` takes none).

- **Core:** `empty`, `error/0`, `error/1`, `not`, `select/1`, `map/1`, `map_values/1`, `recurse/0`,
  `recurse/1`, `recurse/2`, `env`, `input`, `inputs`, `type`, `length`, `utf8bytelength`, `add`, `range/1`,
  `range/2`, `range/3`, `isempty/1`.
- **Type selectors:** `arrays`, `objects`, `iterables`, `booleans`, `numbers`, `normals`, `finites`,
  `strings`, `nulls`, `values`, `scalars`.
- **Objects and arrays:** `keys`, `keys_unsorted`, `has/1`, `in/1`, `to_entries`, `from_entries`,
  `with_entries/1`, `any/0`, `any/1`, `any/2`, `all/0`, `all/1`, `all/2`, `min`, `max`, `min_by/1`,
  `max_by/1`, `sort`, `sort_by/1` (several outputs make a compound key), `group_by/1`, `unique`,
  `unique_by/1`, `reverse` (arrays, strings and `null`), `contains/1`, `inside/1`, `indices/1`, `index/1`,
  `rindex/1`, `flatten/0`, `flatten/1`, `transpose`, `first/0`, `last/0`, `nth/1`, `join/1`.
- **Generators and control:** `limit/2`, `first/1`, `last/1`, `nth/2`, `until/2`, `while/2`, `repeat/1`.
- **Paths:** `path/1`, `paths/0`, `paths/1`, `getpath/1`, `setpath/2`, `delpaths/1`, `del/1`, `pick/1`,
  `tostream`, `fromstream/1`, `truncate_stream/1` (the depth is the input: `1 | truncate_stream(stream)`),
  `walk/1`.
- **Strings:** `tostring`, `tonumber`, `tojson`, `fromjson`, `ascii_downcase`, `ascii_upcase`, `explode`,
  `implode`, `split/1`, `ltrimstr/1`, `rtrimstr/1`, `startswith/1`, `endswith/1`.
- **Numbers:** `floor`, `ceil`, `round`, `sqrt`, `fabs`, `abs`, `pow/2`, `log`, `log2`, `log10`, `exp`,
  `exp2`, `exp10`, `significand`, `infinite`, `nan`, `isinfinite`, `isnan`, `isnormal`. (`pow`, `log*` and
  `exp*` are tested only where the exact double does not depend on the math library.)
- **Regular expressions:** `test/1`, `test/2`, `match/1`, `match/2`, `capture/1`, `capture/2`, `scan/1`,
  `scan/2`, `split/2`, `splits/1`, `splits/2`, `sub/2`, `sub/3`, `gsub/2`, `gsub/3`.

jq uses the Oniguruma library. The tests keep to patterns on which Oniguruma and JavaScript's `RegExp` agree
once the pattern is translated: literals, `.`, classes `[...]` and `[^...]`, `\d \w \s \b`, anchors `^ $`,
groups, non-capturing groups `(?:...)`, named groups `(?<name>...)`, alternation, the quantifiers `* + ?
{m} {m,} {m,n}` and their lazy forms. Flags: `g`, `i`, `x` (whitespace in the pattern is ignored and `#` starts a
comment), `n` (empty matches are ignored), and `null` or `""` for none; the first argument may also be an
array `[pattern, flags]`; an unknown flag is an error with jq's message. Subjects have no line breaks. `\d \w
\s \b`, the `i` flag and patterns that can match the empty string are used on ASCII subjects only; other
patterns also run on non-ASCII subjects, where offsets and lengths count code points. The shape of `match`'s
output (also for a group that did not take part), the handling of empty matches with `g`, and how `sub` and
`gsub` evaluate the replacement with the named captures as input: jq 1.7 decides.

## 5. Not tested

Dates and times, SQL-style builtins (`INDEX`, `IN`, ...), `input_filename`, `input_line_number`,
`$__prog_args`, modules (`import`, `include`), `halt`, `halt_error`, `debug`, `stderr`, functions of other
jq versions (`trim`, `ltrim`, `rtrim`, `toarray`, `have_literal_numbers`, `getpath/2`, `leaf_paths`),
`combinations`, `@base32`, `@base32d`, `ascii`, math functions that are not in section 4, invalid JSON in
`inputs`, invalid UTF-8, regex flags other than `g i x n`, invalid regex patterns, and the text of
compile-error messages. The messages of jq's JSON parser (`fromjson` or `tonumber` on text that does not
parse, such as `Invalid numeric literal at EOF at line 1, column 4 (while parsing '0x10')`) are not compared:
such a failure is tested only where the message is discarded (`try ... catch "bad"`, `?`). Builtins that are
not in section 4 are not tested either way: you may leave them out or include them.

## 6. Advice

The list is wide on purpose, and the tests are exact. Compare with `/usr/bin/jq` early and often, with many
inputs per form, errors included: jq's behaviour at the edges is often not what one would guess. For example:
`"abc" | .[1:]`, `[1,2,3] | .[1.7]`, `null | length`, `[] | add`, `{} | .a.b`, `"a,b" / ","`, `[3,1] | sort_by(-.)`,
`[1,2,3,4,5] | .[] |= empty`, `1 as $x | 2 as $y | [$x, $y, $__loc__]`, `[limit(-1; 1, 2)]`, `"x" | @sh`,
`[1, "a,b", null] | @csv`, `try error({}) catch .`, `input` when no input is left.
