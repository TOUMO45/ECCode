# Ferngrid formulas

Ferngrid is a pricing tool that looks like a spreadsheet. Its users type formulas such as
`=IF(qty>=10, price*0.9, price)` or `=SUM(B2:B40)`. This document defines the formula language and the one
function that evaluates a formula.

Users are not trusted. A formula or a sheet may be written to crash the server, hang it, or eat its memory.
So the limits and errors below are as much a part of the contract as the arithmetic.

## 1. The function

`formula.js`, at the repository root, is a CommonJS module that exports one function, `evaluate`:

```js
const { evaluate } = require('./formula.js');
evaluate({ formula: '=A1*rate', cells: { A1: 200 }, names: { rate: 0.25 } });
// → { type: 'number', value: 50 }
```

**Input:** one object with these properties.
- `formula`: a string, the formula to evaluate.
- `cells` (optional): an object. Its keys are cell names, and its values are the cells' contents (section 4).
- `names` (optional): an object. Its keys are names, and its values are their contents (section 4).

**Output:** a new object with exactly two properties, `type` and `value`:

| `type` | `value` |
|---|---|
| `"number"` | a finite JavaScript number, never `-0` |
| `"text"` | a string |
| `"boolean"` | `true` or `false` |
| `"error"` | one of the error codes of section 8, such as `"#DIV/0!"` |

**Rules for the function itself:**
- It never throws, whatever it is given. Every failure is one of the error results of section 8.
- It never hangs. Every call returns quickly whatever the input: well under a second on an ordinary computer,
  for formulas of any length (even megabytes) and sheets of tens of thousands of cells. It works with Node's
  default settings (no special flags, default stack size).
- It is pure. It does not change its input, keeps no state between calls, and changes no global object
  (`Object.prototype` included).
- Node.js 22, no npm dependencies.
- If the input is not an object, or `formula` is not a string, the result is the error `#VALUE!`. The same
  holds if `cells` or `names` is present (not `undefined` and not `null`) but is not an object, or is an array.

## 2. Syntax

### 2.1 Whitespace

Between tokens, a formula may contain spaces (U+0020), tabs (U+0009), carriage returns (U+000D) and line feeds
(U+000A), in any number. No other character is whitespace. A no-break space (U+00A0), a zero-width space
(U+200B), a byte order mark (U+FEFF) or any other character outside a text literal that the grammar does not
allow is a syntax error. Whitespace is not allowed inside a token, nor between a function's name and its `(`.

### 2.2 Tokens

- **Number:** one or more ASCII digits, then optionally `.` and one or more digits, then optionally `e` or `E`,
  an optional `+` or `-`, and one or more digits. Examples: `7`, `0.25`, `007`, `1e3`, `2.5E-4`. A number token
  has no sign: `-5` is unary minus applied to `5`. `.5` and `5.` are not numbers. Its value is the nearest
  double, as JavaScript's `Number()` reads the token. If that value is not finite (`1e400`, or a run of 400
  nines), evaluating the literal gives `#NUM!`.
- **Text:** a double quote, any characters, and a closing double quote. Inside, `""` stands for one `"`. Every
  other character stands for itself: line breaks, backslashes and any Unicode character. There are no escapes.
- **Word:** an ASCII letter or `_`, then any number of ASCII letters, ASCII digits and `_`. A word is always as
  long as possible: `AB12C` is one word. Only ASCII counts: `é` or `ſ` (U+017F) cannot be part of a word, so
  they are syntax errors. A word is then, in this order:
  1. a **function call**, if `(` follows it immediately;
  2. a **boolean**, if it is `TRUE` or `FALSE` in any case (`true`, `False`);
  3. a **cell reference**, if the whole word is 1 to 3 letters followed by a row number from 1 to 9999999
     written without leading zeros (pattern `[A-Za-z]{1,3}[1-9][0-9]{0,6}`), such as `A1`, `b12`, `XFD1048576`.
     So `tax1` is the cell TAX1, not a name;
  4. otherwise a **name**, such as `price`, `rate_2025`, `_x`, `ABCD1`, `A0` or `A1B`.
- **Range:** a cell reference, `:`, and a cell reference, with nothing between them (`A1:B10`). `A1 : B10` is a
  syntax error.
- **Operators and punctuation:** `+ - * / ^ & = <> < <= > >= ( ) ,`.

### 2.3 Grammar

```
formula  = "=" expr
expr     = concat  { ("=" | "<>" | "<" | "<=" | ">" | ">=") concat }
concat   = sum     { "&" sum }
sum      = product { ("+" | "-") product }
product  = power   { ("*" | "/") power }
power    = unary   { "^" unary }
unary    = ("-" | "+") unary | primary
primary  = number | text | boolean | cell | range | name | call | "(" expr ")"
call     = word "(" [ expr { "," expr } ] ")"
```

- The `=` must be the formula's very first character. Whitespace may follow it.
- Every binary operator is left-associative: `10-4-3` is 3, and `2^3^2` is `(2^3)^2`, which is 64.
- Unary minus and plus bind tighter than `^`: `-2^2` is `(-2)^2`, which is 4, and `2^-1` is 0.5.
- From loosest to tightest: comparisons, `&`, `+ -`, `* /`, `^`, unary `- +`.

Anything the grammar does not allow is a syntax error, and the formula's value is `#SYNTAX!`. Examples: no
leading `=`, `=` alone, a missing operand (`=1+`), an unclosed bracket (`=(1`), a stray character, two operands
in a row (`=1 2`, `=2x`), an empty argument (`=SUM(1,,2)`), a space before a call's bracket (`=SUM (1)`).

### 2.4 Length

A formula is at most 10,000 characters long, counting its leading `=`. Characters are Unicode code points:
😀 counts as one. A longer formula gives `#LIMIT!`. The length is checked before anything else in the formula.

### 2.5 Nesting depth

Each bracket pair (a grouping bracket or a function call's brackets) and each unary operator opens a level,
which lasts until its operand or its closing bracket ends. The depth of a formula is its deepest level:

- `=1+2` has depth 0;
- `=(1)`, `=-1` and `=SUM(1,2)` have depth 1;
- `=SUM((1),-2)` and `=--1` have depth 2;
- `=-(-1)` has depth 3.

A formula of depth more than 64 gives `#LIMIT!`. Binary operators add no depth: `=1+1+1+...+1` and
`=2^1^1^...^1` are fine at any length the length limit allows.

### 2.6 Which problem is reported

The parser reads from left to right and reports the first problem it meets. A token the grammar does not
allow gives `#SYNTAX!` at that point. Opening the 65th level gives `#LIMIT!` at that point. So a formula made of
thousands of `(` gives `#LIMIT!`, and `=(((1` gives `#SYNTAX!`.

## 3. Values

A value is a number, a text, a boolean or an error.

- **Numbers** are finite doubles. A number is never `-0`: an operation whose result would be `-0` gives 0.
- **Text** is measured in Unicode code points everywhere: in LEN, MID, REPT and the text limit below. 😀 has
  length 1.
- **Text limit:** the text that `&`, MID, UPPER or REPT produce may be at most 100,000 code points long.
  Producing a longer text gives `#LIMIT!` (section 8). REPT checks the length before it builds the text. Text
  that comes as it is from a cell, a name or a literal is not limited. So `=LEN(A1)` on a 150,000-character text
  cell is 150000, and `=A1&""` gives `#LIMIT!`.

### 3.1 Conversions

**To a number:**
- a number: itself;
- a boolean: TRUE is 1, FALSE is 0;
- a text: first remove its leading and trailing spaces (U+0020 only). If what remains is a number token
  (section 2.2), optionally after one `+` or `-`, the result is its value. If that value is not finite (`1e999`),
  the result is `#NUM!`. Any other text gives `#VALUE!`: the empty text, `0x10`, `Infinity`, `1,000`, `1_000`,
  `--5`, or text with tabs or no-break spaces around the number.

**To a text:**
- a text: itself;
- a number: as JavaScript's `String(n)` writes it, such as `0.5`, `-3`, `1e+21`, `1e-7`, `0.30000000000000004`;
- a boolean: `TRUE` or `FALSE`.

**To a boolean:**
- a boolean: itself;
- a number: FALSE if it is 0, TRUE otherwise;
- a text: `#VALUE!`.

An error never converts. An operator or function that gets an error value as an operand or argument gives
that error (the order is in section 5).

## 4. Cells and names

### 4.1 Cells

A cell's name is its column (1 to 3 letters A-Z) and its row (1 to 9999999, without leading zeros), such as
`A1` or `ZZZ9999999`. In formulas, references ignore case: `a1` is `A1`. In the `cells` object, keys must be
written in upper case; other keys are ignored. Only the object's own properties count, not inherited ones. The
object may have no prototype (`Object.create(null)`).

A cell's content is one of these:
- missing, `null` or `undefined`: the cell is empty;
- a finite number: that number (`-0` is 0). NaN, Infinity or -Infinity: the cell's value is `#NUM!`;
- a boolean: that boolean;
- a string that starts with `=`: a formula, whose value is the cell's value;
- any other string: that text. So `"12"` is a text, not a number;
- anything else (an object, an array, a function, a bigint, a symbol): the cell's value is `#VALUE!`.

A formula cell is parsed and evaluated only when the evaluation reads it. That happens at most once per call:
its value is remembered and reused, however many times it is read. A cell's formula is evaluated on its own: it
does not see the LET names of the formula that reads it, only the names of the `names` object. If its formula
breaks the grammar, the cell's value is the error `#SYNTAX!`, an ordinary error value. If its formula is too
long or too deep, the whole evaluation stops with `#LIMIT!` (section 8).

Cells that the evaluation never reads have no effect, whatever they contain.

### 4.2 Reading cells

- A cell reference gives the cell's value. An empty cell gives the number 0.
- A range is the rectangle between its two corners, given in any order: `B3:A1` is `A1:B3`. A range can only be
  a direct argument of SUM, MIN, MAX or COUNT. These read its cells row by row, top to bottom, and each row left
  to right: A1, B1, A2, B2, ... A range anywhere else gives `#VALUE!`: `=A1:A3`, `=A1:A3+1`, `=LEN(A1:B2)`, or a
  LET value.

### 4.3 Names

The `names` object maps names to contents. The content rules are those of cells, so a name can hold a formula,
such as `{ "net": "=gross*0.8" }`. A key that is not a name in the sense of section 2.2 (a word that is not a
boolean and not a cell reference) is ignored. Only own properties count, and the object may have no prototype.
Named formulas are evaluated like cell formulas: at most once per call, and without the LET names of the formula
that reads them.

Names are case-sensitive: `rate`, `Rate` and `RATE` are three different names.

A name in a formula is looked up when it is evaluated: first in the enclosing LETs, innermost first, then in
`names`. If neither defines it, the result is `#NAME?`. Every word is just a name: `constructor`, `toString`,
`__proto__`, `prototype`, `valueOf` and `hasOwnProperty` are ordinary names. They are defined only when a LET
defines them, or when the `names` object has them as its own property.

## 5. Evaluation

- **Order.** An operator evaluates its left operand, then its right operand. If the left operand is an error,
  that error is the result, and the right operand is not evaluated. If the right one is an error, that error is
  the result. Only then are the operands converted.
- **Arithmetic** `+ - * / ^`: both operands are converted to numbers, then the double result is computed.
  Division by 0 gives `#DIV/0!` (0/0 too). A result that is not finite gives `#NUM!`: an overflow such as
  `1e308*10` or `2^1024`, or NaN such as `(-8)^(1/3)`. `0^0` is 1.
- **`&`** converts both operands to text and joins them.
- **Comparisons** `= <> < <= > >=` do not convert. Two numbers compare as numbers. Two texts compare by Unicode
  code points, case-sensitive: `"a"<"b"`, `"B"<"a"`, `"a"<>"A"`. Two booleans compare with FALSE < TRUE. When the
  two values are of different kinds, `=` gives FALSE, `<>` gives TRUE, and the other four give `#VALUE!`. So
  `1="1"` is FALSE.
- **Unary minus and plus** convert their operand to a number: `+"5"` is 5, and `-TRUE` is -1.
- **Function calls.** If the function's name (any case) is not in section 6, the result is `#NAME?`. If the
  number of arguments is wrong, the result is `#ARGS!`. Both are checked when the call is evaluated, before any
  argument is: `=IF(TRUE, 1, NOPE(2))` is 1.
- Unless section 6 says otherwise, a function evaluates its arguments from left to right, and stops at the first
  one that is an error: that error is the result. Then it converts the arguments in order, and the first failed
  conversion is the result.

## 6. Functions

| Function | Arguments | Result |
|---|---|---|
| `SUM(x, ...)` | 1 or more | the sum of the numbers taken (see below) |
| `MIN(x, ...)` | 1 or more | the smallest number taken; 0 if none |
| `MAX(x, ...)` | 1 or more | the largest number taken; 0 if none |
| `COUNT(x, ...)` | 1 or more | how many numbers were taken |
| `IF(cond, then [, else])` | 2 or 3 | see below |
| `IFERROR(x, fallback)` | 2 | see below |
| `AND(x, ...)`, `OR(x, ...)` | 1 or more | see below |
| `NOT(x)` | 1 | the opposite of x converted to a boolean |
| `LET(name1, value1, ..., body)` | an odd number, at least 3 | see below |
| `LEN(t)` | 1 | the number of code points of t converted to text |
| `MID(t, start, count)` | 3 | see below |
| `UPPER(t)` | 1 | t converted to text, in upper case |
| `REPT(t, n)` | 2 | see below |
| `MOD(a, b)` | 2 | see below |
| `SQRT(x)` | 1 | the square root of x; `#NUM!` if x < 0 |

**SUM, MIN, MAX, COUNT** take their arguments in order.
- A range argument: its cells are read in order (section 4.2). Number cells are taken. Empty, text and boolean
  cells are skipped. An error cell is the result, and the cells after it are not read.
- Any other argument is evaluated. An error is the result. Otherwise SUM, MIN and MAX convert it to a number
  (a failure gives `#VALUE!`) and take it. COUNT takes it only if it is a number, without converting it.
- SUM adds in order. As soon as the running total is not finite, the result is `#NUM!`.

**IF** evaluates `cond` (an error is the result) and converts it to a boolean (`#VALUE!` for a text). Then it
evaluates only the chosen argument, `then` or `else`. If cond is FALSE and there is no `else`, the result is
FALSE.

**IFERROR** evaluates `x`. If x is an error value, it evaluates `fallback` and gives its value. Otherwise it
gives x, and `fallback` is not evaluated. `#CYCLE!` and `#LIMIT!` are not error values (section 8): IFERROR
cannot catch them.

**AND, OR** evaluate their arguments in order and convert each to a boolean. An error (or a failed conversion)
is the result. AND stops at the first FALSE and gives FALSE; OR stops at the first TRUE and gives TRUE.
Otherwise AND gives TRUE and OR gives FALSE.

**LET** binds names for its body. Each `nameK` must be a name (a word that is not a call, a cell reference or a
boolean); otherwise the result is `#ARGS!`, like a wrong number of arguments. LET evaluates value1 and binds
name1 to it, then value2 (which can use name1), and so on, then the body, whose value is the result.
- Each value is evaluated exactly once, however often its name is used.
- A value that is an error is bound like any other value: LET does not stop there. The error appears only
  where the name is used, so `=LET(x, 1/0, IFERROR(x, 5))` is 5.
- A later binding of the same name hides the earlier one. LET names hide names from `names`. They are visible
  only in the later values and the body of their own LET, not in the cells or named formulas these read.

**MID** converts start and count to numbers and truncates them toward zero. If start < 1 or count < 0, the
result is `#VALUE!`. Otherwise it gives the count code points that start at position start (1 is the first).
It gives fewer if the text is shorter, and the empty text if start is past the end.

**UPPER** uses the full Unicode upper-case mapping that does not depend on the locale, as JavaScript's
`toUpperCase()` does: `UPPER("straße")` is `STRASSE`. The text limit applies to its result.

**REPT** converts n to a number and truncates it toward zero. If n < 0, the result is `#VALUE!`. Otherwise it
gives t repeated n times. If LEN(t) × n is more than 100,000, the result is `#LIMIT!`, found before the text is
built. `REPT("", n)` is the empty text for any n ≥ 0.

**MOD** gives `#DIV/0!` if b is 0. Otherwise let r be the remainder of a / b with the sign of a (JavaScript's
`a % b`). If r is not 0 and its sign differs from b's, the result is r + b; otherwise it is r. So `MOD(-7, 3)` is
2 and `MOD(7, -3)` is -2.

## 7. Limits

These hold for one call of `evaluate`:

1. **Formula length:** 10,000 code points (section 2.4). This applies to every formula: the one given to
   `evaluate`, and each cell or name formula that the evaluation reads.
2. **Nesting depth:** 64 levels per formula (section 2.5).
3. **Cells read:** at most 10,000 different cells and names (from `names`) may be read. A cell counts the first
   time it is read, through a reference or through a range, whether it is empty or not. Reading it again does
   not count. LET names do not count, and neither does the formula given to `evaluate`. Reading one more gives
   `#LIMIT!`. A range of more than 10,000 cells, given to SUM, MIN, MAX or COUNT, gives `#LIMIT!` as soon as the
   function comes to it, before any of its cells is read.
4. **Steps:** at most 100,000. Each evaluation of a literal, a cell reference, a name, a range, an operator or a
   function call is one step. Each cell read through a range is one more step. Reading a remembered cell still
   costs its reference's step. The 100,001st step gives `#LIMIT!`.
5. **Text length:** 100,000 code points for the text that `&`, MID, UPPER and REPT produce (section 3).

There is no other limit. In particular, references may chain as deep as the cells-read limit allows. Take
A1 = `=A2+1`, A2 = `=A3+1`, ..., A9999 = `=A10000+1` and A10000 = 0: then `=A1` is 9999. Such chains must work,
and so must chains whose cells' formulas are each nested up to the depth limit.

## 8. Errors

**Error values** are ordinary values. A cell can hold one, IFERROR can catch one, and LET can bind one.

| Code | Meaning |
|---|---|
| `#SYNTAX!` | a formula breaks the grammar: the formula given to `evaluate`, or a cell or name formula that is read |
| `#NAME?` | an unknown name or function |
| `#ARGS!` | a wrong number of arguments, or a LET whose name positions are not all names |
| `#VALUE!` | a value of the wrong kind: a failed conversion, `<` between different kinds, a range where none is allowed, a bad MID or REPT number, a cell or name content of an unsupported type, an invalid input to `evaluate` |
| `#DIV/0!` | a division by zero, or MOD by zero |
| `#NUM!` | a number that is not finite: a literal or a text that is too large, an overflow, NaN, the square root of a negative number, a cell or name that holds NaN or Infinity |

**Fatal errors** stop the whole evaluation at once. The result of `evaluate` is then that error, whatever
surrounds the place where it happened: no IFERROR can catch it, and no cell keeps it as a value.

| Code | Meaning |
|---|---|
| `#CYCLE!` | evaluating a cell or name needs the value of that same cell or name while it is still being computed. This can happen directly (A1 = `=A1+1`), through other cells and names (A1 = `=B1`, B1 = `=A1`), or through a range that contains the cell (A5 = `=SUM(A1:A10)`). A cycle counts only if the evaluation actually goes round it: with A1 = `=A1`, `=IF(TRUE, 1, A1)` is 1. |
| `#LIMIT!` | a limit of section 7 is exceeded |
