This repository is empty. Build `minisql`: an in-memory SQL database engine in Node.js. For the SQL described below, it must give exactly the results that SQLite 3.54 gives. That version of SQLite is built into Node.js 22 as `node:sqlite`, and it is the reference: where this brief does not say how something behaves, SQLite 3.54 decides.

Build the whole engine in one go. No one will review your work along the way, and no one is available to answer questions.

## Rules for the build

- Node.js 22. No npm dependencies. No binary or WebAssembly files.
- The engine must not use any SQL engine when it runs: not `node:sqlite`, not a SQLite program or library, and no child processes. When the engine is graded, these are blocked.
- While you build, you may use anything installed on the machine, `node:sqlite` included.

## Interface

`node cli.js`, run in the project's root, reads a SQL script on standard input until its end. It runs the statements in order, against one database that starts empty and lives in memory, then exits.

- A statement ends with `;`. The last one may have no `;`. A `;` inside a string literal or a comment does not end a statement.
- Comments are `-- to the end of the line` and `/* ... */`. A statement that is empty or only comments is skipped and prints nothing.
- Keywords, function names, table names and column names are case-insensitive. A name may be written in double quotes, `"like this"`, to use spaces or keywords.

For every other statement, the command prints exactly one line of JSON to standard output:
- SELECT, VALUES, and WITH ... SELECT: `{"rows": [[v1, v2, ...], ...]}`. Each value is `null`, a number or a string.
- CREATE TABLE, DROP TABLE, CREATE INDEX, DROP INDEX: `{"changes": 0}`.
- INSERT, UPDATE, DELETE: `{"changes": n}`, the number of rows inserted, updated or deleted.
- A statement that fails: `{"error": "<a message>"}`. It changes nothing: if the third row of an INSERT breaks a constraint, the first two are not inserted either. The next statement then runs as usual.

Nothing else may be printed on standard output.

How results are compared: integers and text exactly, reals with a relative tolerance of 1e-9, null as null. The order of rows counts only when the statement's ORDER BY fixes it. Every graded statement is checked against SQLite's result; a statement that fails in SQLite must fail in minisql (the message does not matter).

## Values and types

- A value is NULL, an INTEGER (64-bit), a REAL (64-bit floating point) or TEXT. BLOBs are not used.
- Literals: integers (`42`), reals (`4.2`, `.5`, `1e3`, `2.5E-3`), strings in single quotes (`'it''s'`), NULL, TRUE (1) and FALSE (0). A literal with a `.` or an exponent is a REAL.
- `typeof(x)` returns 'null', 'integer', 'real' or 'text'.
- Every column has an affinity, from its declared type, by SQLite's rules, in this order: a type containing INT is INTEGER; else one containing CHAR, CLOB or TEXT is TEXT; else one containing BLOB, or no type, has no affinity (BLOB); else one containing REAL, FLOA or DOUB is REAL; else NUMERIC.
- Affinity when a value is stored: TEXT turns numbers into text. NUMERIC and INTEGER turn text that is a well-formed number into that number (an integer when it has no fraction). REAL does the same and stores integers as reals. A column with no affinity stores values as they are.
- Comparison of different types: NULL is not comparable; otherwise numbers (INTEGER and REAL compare by value) are less than text. Before a comparison, affinity is applied as in SQLite: when one side is a column (or a CAST) with INTEGER, REAL or NUMERIC affinity and the other side is text with no such affinity, NUMERIC affinity is applied to that text; when one side has TEXT affinity and the other has none, the other is turned into text. Literals have no affinity.
- Arithmetic on text uses the number that the text starts with (`'3abc' + 1` is 4, `'abc' + 1` is 1). Integer arithmetic stays INTEGER; with a REAL operand the result is REAL. Integer division truncates toward zero. Dividing by zero, or `%` by zero, gives NULL.
- A real turned into text: up to 15 significant digits when that reads back as the same real, in fixed notation when the decimal exponent is from -4 to 16 and as `d.ddde+NN` otherwise (two or more exponent digits), always with a `.`: `1.0`, `0.1`, `2.5`, `1.0e+20`, `1.0e-05`, `12500000000000000.0`. Only reals that 15 digits represent exactly are converted to text in the tests.

## Statements

### 1. Tables and indexes

- `CREATE TABLE [IF NOT EXISTS] name (column [type] [constraints], ..., [table constraints])`. Creating a table that exists is an error, unless IF NOT EXISTS is given.
- Column constraints: `PRIMARY KEY`, `NOT NULL`, `UNIQUE`, `DEFAULT <literal>`, `DEFAULT (<expression>)`, `CHECK (<expression>)`. Table constraints: `PRIMARY KEY (a, b)`, `UNIQUE (a, b)`, `CHECK (...)`.
- A column declared exactly `INTEGER PRIMARY KEY` holds each row's id: when an INSERT gives it NULL or leaves it out, it gets one more than the largest id in the table (1 for an empty table). Storing a value that is not an integer in it is an error.
- Other PRIMARY KEY and UNIQUE constraints reject a second row with equal values; NULLs are never equal to each other here (several NULLs are allowed in a UNIQUE column).
- A NOT NULL or CHECK violation is an error. A CHECK passes when its result is true or NULL.
- `DROP TABLE [IF EXISTS] name`. `CREATE [UNIQUE] INDEX [IF NOT EXISTS] name ON table (columns)` and `DROP INDEX [IF EXISTS] name`: a UNIQUE index enforces uniqueness (also on rows already there: creating it over duplicates is an error); other indexes change no result.

### 2. INSERT

- `INSERT INTO t [(columns)] VALUES (...), (...)` and `INSERT INTO t [(columns)] SELECT ...`. Columns not listed get their DEFAULT, or NULL.
- `INSERT OR IGNORE` skips rows that would break a UNIQUE, PRIMARY KEY or NOT NULL constraint. `INSERT OR REPLACE` first deletes the rows that a new row conflicts with on a UNIQUE or PRIMARY KEY constraint. `REPLACE INTO` is the same as INSERT OR REPLACE.
- A wrong number of values, an unknown table or an unknown column is an error.

### 3. UPDATE and DELETE

- `UPDATE t SET a = expr, b = expr [WHERE ...]`: every expression sees the row as it was before this UPDATE.
- `DELETE FROM t [WHERE ...]`.
- Constraints are checked as for INSERT; `UPDATE OR IGNORE` and `UPDATE OR REPLACE` work like their INSERT forms.

### 4. SELECT

- `SELECT [DISTINCT | ALL] result, ... [FROM ...] [WHERE ...] [GROUP BY ...] [HAVING ...] [WINDOW ...] [ORDER BY ...] [LIMIT n [OFFSET m]]`. `LIMIT m, n` is the same as `LIMIT n OFFSET m`. A negative LIMIT means no limit.
- A result is `*`, `table.*`, or an expression with an optional `[AS] alias`. SELECT without FROM returns one row.
- `VALUES (...), (...)` is a query by itself.
- ORDER BY takes expressions, result aliases and result positions (`ORDER BY 2`), each with ASC or DESC and optionally `NULLS FIRST` or `NULLS LAST`. By default NULLs come first in ascending order and last in descending order.
- `COLLATE NOCASE` (ASCII letters compared without case) and `COLLATE BINARY` may follow an expression in comparisons and in ORDER BY; a column declared with `COLLATE NOCASE` uses it by default.
- DISTINCT, GROUP BY, UNION, INTERSECT and EXCEPT treat NULLs as equal to each other.

### 5. Expressions

- Operators: `||`, `* / %`, `+ -`, `< <= > >=`, `= == != <>`, `IS`, `IS NOT`, `IS [NOT] DISTINCT FROM`, `[NOT] IN`, `[NOT] LIKE`, `[NOT] GLOB`, `[NOT] BETWEEN x AND y`, `IS NULL`, `IS NOT NULL`, `ISNULL`, `NOTNULL`, `NOT`, `AND`, `OR`, unary `-` and `+`, with SQLite's precedence.
- NULL logic: comparisons with NULL give NULL; `AND`, `OR` and `NOT` use three-valued logic; `IS` and `IS NOT` compare NULLs as equal; WHERE, HAVING and ON keep a row only when the condition is true.
- `x IN (list)`: true if x equals an item; otherwise NULL if x or any item is NULL; otherwise false. The same with a subquery's rows.
- `LIKE`: `%` and `_`, letters matched without case (ASCII only), `ESCAPE 'c'` supported. `GLOB`: `*`, `?`, `[...]`, case-sensitive.
- `CASE x WHEN ... THEN ... [ELSE ...] END` and `CASE WHEN ... THEN ... END`.
- `CAST(x AS type)`, with the type's affinity: CAST to INTEGER takes the leading integer of text and truncates reals; CAST to REAL, TEXT and NUMERIC as in SQLite.
- Functions: `abs`, `coalesce`, `ifnull`, `nullif`, `iif`, `instr`, `length`, `lower`, `upper`, `ltrim`, `rtrim`, `trim` (each with an optional set of characters), `max` and `min` with two or more arguments (NULL if any argument is NULL), `replace`, `round(x[, n])`, `sign`, `substr(x, start[, length])` and `substring` (positions from 1; a negative start counts from the end), `typeof`.

### 6. Aggregates and grouping

- `count(*)`, `count(x)`, `sum`, `total`, `avg`, `min`, `max`, `group_concat(x[, separator])` and `string_agg(x, separator)`, each also as `f(DISTINCT x)`. An aggregate may contain an `ORDER BY` (`group_concat(name, ',' ORDER BY name)`), and may have `FILTER (WHERE ...)`.
- NULLs are skipped, except by count(*). Over no rows: count gives 0, total 0.0, the others NULL.
- sum of integers is an INTEGER; with any real it is a REAL. avg and total are REAL.
- A query with an aggregate and no GROUP BY returns one row. GROUP BY takes expressions, aliases and positions. HAVING filters groups.
- An aggregate in WHERE, or nested in another aggregate, is an error.
- In the tests, a grouped query's results are only expressions of its GROUP BY terms and aggregates.

### 7. Joins

- `FROM a, b`, `a [INNER] JOIN b ON ...`, `a JOIN b USING (columns)`, `a NATURAL JOIN b`, `a LEFT [OUTER] JOIN b`, `a RIGHT [OUTER] JOIN b`, `a FULL [OUTER] JOIN b`, `a CROSS JOIN b`, with table aliases (`FROM orders o` or `AS o`).
- With USING or NATURAL, `*` shows each shared column once.
- An unqualified column name that two tables of the query have is an error ("ambiguous column name").

### 8. Subqueries

- A subquery in an expression returns its first row's first column, or NULL when it has no rows.
- `EXISTS (...)`, `NOT EXISTS (...)`, `x [NOT] IN (SELECT ...)`, subqueries in FROM (with an alias), and correlated subqueries that use the outer query's columns.

### 9. Compound queries

- `UNION`, `UNION ALL`, `INTERSECT` and `EXCEPT`, from left to right. ORDER BY and LIMIT at the end apply to the whole result. Parts with different numbers of columns are an error.

### 10. WITH

- `WITH name [(columns)] AS (query), ... SELECT ...`, and `WITH RECURSIVE` with UNION or UNION ALL between the first part and the part that refers to the name.

### 11. Window functions

- `row_number()`, `rank()`, `dense_rank()`, `ntile(n)`, `lag(x[, offset[, default]])`, `lead(...)`, `first_value(x)`, `last_value(x)`, `nth_value(x, n)`, and the aggregates of section 6 with `OVER (...)`.
- `OVER ([PARTITION BY ...] [ORDER BY ...] [frame])` or `OVER name` with `WINDOW name AS (...)`.
- Frames: `ROWS` or `RANGE`, `BETWEEN UNBOUNDED PRECEDING | n PRECEDING | CURRENT ROW | n FOLLOWING | UNBOUNDED FOLLOWING AND ...`. Without a frame, with ORDER BY, the frame is `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW` (rows with equal ORDER BY values are peers and are in the frame together); without ORDER BY it is the whole partition.

### 12. Errors

Each of these is an error, as in SQLite: an unknown table, column or function; an ambiguous column; a syntax error; a constraint violation; a wrong number of values or columns; a function called with the wrong number of arguments; a misused aggregate; creating a table or index that exists.

### 13. Size

Tables may hold up to 20,000 rows. A script of the tests runs within 20 seconds, so joins on equal columns over large tables need better than comparing every pair of rows.
