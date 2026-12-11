This repository is empty. Build `minisql`: an in-memory SQL database engine in Node.js. For the SQL described below, it must give exactly the results that SQLite 3.54 gives. That version of SQLite is built into Node.js 22 as `node:sqlite`, and it is the reference: where this brief does not say how something behaves, SQLite 3.54 decides.

Build the whole engine in one go. No one will review your work along the way, and no one is available to answer questions.

## Rules for the build

- Node.js 22. No npm dependencies. No binary or WebAssembly files.
- The engine must not use any SQL engine when it runs: not `node:sqlite`, not a SQLite program or library, and no child processes. When the engine is graded, these are blocked.
- While you build, you may use anything installed on the machine, `node:sqlite` included.

## Interface

`node cli.js`, run in the project's root, reads a SQL script on standard input until its end. It runs the statements in order, against one database that starts empty and lives in memory, then exits.

- A statement ends with `;`. The last one may have no `;`. A `;` inside a string literal or a comment does not end a statement. Nor does the `;` after each statement in the body of a `CREATE TRIGGER`: that statement ends with the `;` after the body's `END`.
- Comments are `-- to the end of the line` and `/* ... */`. A statement that is empty or only comments is skipped and prints nothing.
- Keywords, function names, table names and column names are case-insensitive. A name may be written in double quotes, `"like this"`, to use spaces or keywords.

For every other statement, the command prints exactly one line of JSON to standard output:
- SELECT, VALUES, WITH ... SELECT, and `PRAGMA foreign_keys`: `{"rows": [[v1, v2, ...], ...]}`. Each value is `null`, a number or a string.
- INSERT, UPDATE or DELETE with a RETURNING clause: `{"rows": [...]}`, the rows it returns.
- CREATE TABLE (also `CREATE TABLE ... AS SELECT`), DROP TABLE, CREATE INDEX, DROP INDEX, CREATE VIEW, DROP VIEW, CREATE TRIGGER, DROP TRIGGER, ALTER TABLE, BEGIN, COMMIT, END, ROLLBACK, SAVEPOINT, RELEASE, ROLLBACK TO, and `PRAGMA foreign_keys = ON` or `OFF`: `{"changes": 0}`.
- INSERT, UPDATE, DELETE without RETURNING: `{"changes": n}`, the number of rows inserted, updated or deleted, counted as SQLite's `changes()` counts them: rows changed by triggers or by foreign-key actions do not count.
- A statement that fails: `{"error": "<a message>"}`. It changes nothing: if the third row of an INSERT breaks a constraint, the first two are not inserted either, and what its triggers did is undone too. The next statement then runs as usual. Inside a transaction (section 20), only the failed statement is undone, and the transaction stays open. Two trigger errors work as in SQLite instead (section 17): `RAISE(FAIL, ...)` keeps the changes its statement made before it, and `RAISE(ROLLBACK, ...)` undoes the whole transaction.

Nothing else may be printed on standard output.

How results are compared: integers and text exactly, reals with a relative tolerance of 1e-9, null as null. The order of rows counts only when the statement's ORDER BY fixes it. Every graded statement is checked against SQLite's result; a statement that fails in SQLite must fail in minisql (the message does not matter).

## Values and types

- A value is NULL, an INTEGER (64-bit), a REAL (64-bit floating point) or TEXT. BLOBs are not used, nor any function that returns one.
- Literals: integers (`42`), reals (`4.2`, `.5`, `1e3`, `2.5E-3`), strings in single quotes (`'it''s'`), NULL, TRUE (1) and FALSE (0). A literal with a `.` or an exponent is a REAL.
- `typeof(x)` returns 'null', 'integer', 'real' or 'text'.
- Every column has an affinity, from its declared type, by SQLite's rules, in this order: a type containing INT is INTEGER; else one containing CHAR, CLOB or TEXT is TEXT; else one containing BLOB, or no type, has no affinity (BLOB); else one containing REAL, FLOA or DOUB is REAL; else NUMERIC.
- Affinity when a value is stored: TEXT turns numbers into text. NUMERIC and INTEGER turn text that is a well-formed number into that number (an integer when it has no fraction). REAL does the same and stores integers as reals. A column with no affinity stores values as they are.
- Comparison of different types: NULL is not comparable; otherwise numbers (INTEGER and REAL compare by value) are less than text. Before a comparison, affinity is applied as in SQLite: when one side is a column (or a CAST) with INTEGER, REAL or NUMERIC affinity and the other side is text with no such affinity, NUMERIC affinity is applied to that text; when one side has TEXT affinity and the other has none, the other is turned into text. Literals have no affinity.
- Arithmetic on text uses the number that the text starts with (`'3abc' + 1` is 4, `'abc' + 1` is 1). Integer arithmetic stays INTEGER; with a REAL operand the result is REAL. Integer division truncates toward zero. Dividing by zero, or `%` by zero, gives NULL.
- A real turned into text: up to 15 significant digits when that reads back as the same real, in fixed notation when the decimal exponent is from -4 to 16 and as `d.ddde+NN` otherwise (two or more exponent digits), always with a `.`: `1.0`, `0.1`, `2.5`, `1.0e+20`, `1.0e-05`, `12500000000000000.0`. Only reals that 15 digits represent exactly are converted to text in the tests, by CAST, `||`, a JSON function or printf's `%s`. (printf's `%f`, `%e` and `%g` are formats: section 26.)

## Statements

### 1. Tables and indexes

- `CREATE TABLE [IF NOT EXISTS] name (column [type] [constraints], ..., [table constraints])`. Creating a table that exists is an error, unless IF NOT EXISTS is given.
- Column constraints: `PRIMARY KEY`, `NOT NULL`, `UNIQUE`, `DEFAULT <literal>`, `DEFAULT (<expression>)`, `CHECK (<expression>)`, and `REFERENCES` (section 18). Table constraints: `PRIMARY KEY (a, b)`, `UNIQUE (a, b)`, `CHECK (...)`, and `FOREIGN KEY` (section 18). A column may also be generated (section 19).
- A column declared exactly `INTEGER PRIMARY KEY` holds each row's id (its rowid, section 14): when an INSERT gives it NULL or leaves it out, it gets one more than the largest id in the table (1 for an empty table), unless it is declared `AUTOINCREMENT`. Storing a value that is not an integer in it is an error.
- Other PRIMARY KEY and UNIQUE constraints reject a second row with equal values; NULLs are never equal to each other here (several NULLs are allowed in a UNIQUE column).
- A NOT NULL or CHECK violation is an error. A CHECK passes when its result is true or NULL.
- `DROP TABLE [IF EXISTS] name`. `CREATE [UNIQUE] INDEX [IF NOT EXISTS] name ON table (columns)` and `DROP INDEX [IF EXISTS] name`: a UNIQUE index enforces uniqueness (also on rows already there: creating it over duplicates is an error); other indexes change no result.

### 2. INSERT

- `INSERT INTO t [(columns)] VALUES (...), (...)` and `INSERT INTO t [(columns)] SELECT ...`. Columns not listed get their DEFAULT, or NULL. `ON CONFLICT` and `RETURNING` are in section 15.
- `INSERT OR IGNORE` skips rows that would break a UNIQUE, PRIMARY KEY or NOT NULL constraint. `INSERT OR REPLACE` first deletes the rows that a new row conflicts with on a UNIQUE or PRIMARY KEY constraint. `REPLACE INTO` is the same as INSERT OR REPLACE.
- A wrong number of values, an unknown table or an unknown column is an error.

### 3. UPDATE and DELETE

- `UPDATE t SET a = expr, b = expr [WHERE ...]`: every expression sees the row as it was before this UPDATE.
- `DELETE FROM t [WHERE ...]`.
- Constraints are checked as for INSERT; `UPDATE OR IGNORE` and `UPDATE OR REPLACE` work like their INSERT forms. `RETURNING` is in section 15, `UPDATE ... FROM` and `SET (a, b) = ...` in section 22.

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
- Frames: `ROWS` or `RANGE` (or `GROUPS`, section 23), `BETWEEN UNBOUNDED PRECEDING | n PRECEDING | CURRENT ROW | n FOLLOWING | UNBOUNDED FOLLOWING AND ...`. Without a frame, with ORDER BY, the frame is `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW` (rows with equal ORDER BY values are peers and are in the frame together); without ORDER BY it is the whole partition.

### 12. Errors

Each of these is an error, as in SQLite: an unknown table, column or function; an ambiguous column; a syntax error; a constraint violation; a wrong number of values or columns; a function called with the wrong number of arguments; a misused aggregate; creating a table or index that exists. So are the errors of sections 14 to 28, as in SQLite.

### 13. Size

Tables may hold up to 20,000 rows. A script of the tests runs within 20 seconds, so joins on equal columns over large tables need better than comparing every pair of rows.

### 14. Rowid, AUTOINCREMENT, last_insert_rowid() and changes()

- Every table has a rowid: a 64-bit integer that identifies its row. It can be read, set in an INSERT and changed by an UPDATE as `rowid`, `oid` or `_rowid_`. A column declared `INTEGER PRIMARY KEY` is the rowid under its own name. `SELECT *` shows the rowid only through such a column.
- A new row whose rowid is not given gets one more than the largest rowid in the table (1 when the table is empty). With `INTEGER PRIMARY KEY AUTOINCREMENT`, a rowid that the table ever held is never used again, even after a delete.
- `last_insert_rowid()` and `changes()` as in SQLite.
- Out of scope: tables `WITHOUT ROWID`, rowids beyond the largest 64-bit integer, `total_changes()`, the `sqlite_sequence` and `sqlite_schema` tables.

### 15. UPSERT and RETURNING

- `INSERT ... ON CONFLICT [(columns)] DO NOTHING` and `INSERT ... ON CONFLICT [(columns)] DO UPDATE SET ... [WHERE ...]`. In DO UPDATE, `excluded.column` is the value of the row that could not be inserted. Several ON CONFLICT clauses may follow each other; only the last may have no target. A new row is checked against the clauses' targets first, in the order of the clauses, and the first clause it conflicts with runs, even if the row would also break another constraint. A conflict with a constraint that no clause covers is an error, as in a plain INSERT. With `INSERT ... SELECT`, the SELECT needs a WHERE clause before ON CONFLICT (`WHERE true` will do), as in SQLite.
- `RETURNING *` or `RETURNING expression [[AS] alias], ...` at the end of an INSERT (all its forms), UPDATE or DELETE. It returns one row for each row inserted, updated or deleted.

### 16. Views and CREATE TABLE ... AS SELECT

- `CREATE VIEW [IF NOT EXISTS] name [(columns)] AS select` and `DROP VIEW [IF EXISTS] name`. A view can be read wherever a table can. It cannot be written to, except through INSTEAD OF triggers (section 17). Tables, views and indexes share one set of names.
- `CREATE TABLE [IF NOT EXISTS] name AS select`: a new table with the query's columns and rows. Each column's declared type comes from its expression's affinity, as in SQLite, and the table has no constraints.

### 17. Triggers

- `CREATE TRIGGER [IF NOT EXISTS] name [BEFORE | AFTER | INSTEAD OF] {INSERT | UPDATE [OF column, ...] | DELETE} ON table [FOR EACH ROW] [WHEN expression] BEGIN statement; ... END` and `DROP TRIGGER [IF EXISTS] name`. A trigger with no time is a BEFORE trigger. Triggers fire once for each row.
- The statements of the body are INSERT, UPDATE, DELETE and SELECT (its rows are thrown away). They may use `NEW.column` and `OLD.column`.
- `RAISE(IGNORE)`, `RAISE(ABORT, message)`, `RAISE(FAIL, message)` and `RAISE(ROLLBACK, message)` may be used in the body's expressions.
- BEFORE and AFTER triggers are on tables, INSTEAD OF triggers on views. Dropping a table drops its triggers.
- Recursive triggers are off, as in SQLite by default: a trigger never fires while it is already running.
- In the tests, the order in which two triggers on the same event run never changes a result, a BEFORE trigger never changes or deletes the row that its statement is about to update or delete, and no statement in a trigger's body ends with the word `END`.

### 18. Foreign keys

- The column constraint `REFERENCES parent [(column)] [ON DELETE action] [ON UPDATE action]` and the table constraint `FOREIGN KEY (columns) REFERENCES parent [(columns)] [ON DELETE action] [ON UPDATE action]`. When the parent's columns are not named, the parent's PRIMARY KEY is used. The parent key must be the parent's PRIMARY KEY or have a UNIQUE constraint.
- Actions: `NO ACTION` (the default), `RESTRICT`, `SET NULL`, `SET DEFAULT` and `CASCADE`.
- Foreign keys are enforced only while `PRAGMA foreign_keys = ON` (also `= 1`). The script starts with them off, as SQLite does; `PRAGMA foreign_keys = OFF` (or `= 0`) turns them off again. `PRAGMA foreign_keys` alone returns `[[1]]` or `[[0]]`.
- Out of scope: `DEFERRABLE` constraints, and `PRAGMA foreign_keys` inside a transaction. No other PRAGMA is used.

### 19. Generated columns

- A column may be declared `name [type] [GENERATED ALWAYS] AS (expression) [VIRTUAL | STORED]`. Its value is computed from the other columns of its row. It cannot be written: an INSERT or UPDATE that names it is an error, and an INSERT without a column list gives values only for the other columns.

### 20. Transactions and savepoints

- `BEGIN [DEFERRED | IMMEDIATE | EXCLUSIVE] [TRANSACTION]`, `COMMIT [TRANSACTION]`, `END [TRANSACTION]` and `ROLLBACK [TRANSACTION]`.
- `SAVEPOINT name`, `RELEASE [SAVEPOINT] name` and `ROLLBACK [TRANSACTION] TO [SAVEPOINT] name`, nested as in SQLite. A SAVEPOINT outside a transaction starts one.
- A rollback undoes every change made since its starting point: rows, tables, indexes, views and triggers.
- Errors as in SQLite, for example BEGIN inside a transaction, COMMIT with no transaction, or an unknown savepoint name.

### 21. ALTER TABLE

- `ALTER TABLE t RENAME TO new_name`, `ALTER TABLE t RENAME [COLUMN] a TO b`, `ALTER TABLE t ADD [COLUMN] column-definition` and `ALTER TABLE t DROP [COLUMN] name`.
- Indexes, views, triggers and foreign keys that use the table or column follow the new name, as in SQLite. What SQLite refuses is an error, for example adding a PRIMARY KEY or UNIQUE column, or dropping a column that a key, an index, a view or a trigger uses.

### 22. Row values and UPDATE ... FROM

- A row value is a list of two or more values in parentheses, `(a, b)`, or a subquery that returns that many columns. Two row values of the same size can be compared with `=`, `==`, `<>`, `!=`, `<`, `<=`, `>`, `>=`, `IS`, `IS NOT` and `BETWEEN`, as in SQLite. `(a, b) [NOT] IN (...)` takes a list of row values, a `VALUES` list or a subquery with as many columns.
- `UPDATE t SET (a, b) = (row value)`.
- A row value anywhere else, or two of different sizes, is an error.
- `UPDATE t SET ... FROM tables [joins] [WHERE ...]`: each row of `t` that the joined rows match is updated, using the matching row. In the tests, at most one joined row matches each row of `t`.

### 23. More window functions

- `percent_rank()` and `cume_dist()`.
- `GROUPS` frames: `n PRECEDING` and `n FOLLOWING` count groups of peers (rows with equal ORDER BY values).
- `EXCLUDE NO OTHERS`, `EXCLUDE CURRENT ROW`, `EXCLUDE GROUP` and `EXCLUDE TIES` after a frame.
- A frame may give only its start (`ROWS 2 PRECEDING`); it then ends at the current row.

### 24. JSON

- Functions: `json`, `json_array`, `json_array_length`, `json_error_position`, `json_extract`, `json_insert`, `json_object`, `json_patch`, `json_pretty`, `json_quote`, `json_remove`, `json_replace`, `json_set`, `json_type` and `json_valid` (one argument).
- The operators `->` and `->>`. Their right side is a path, a key name or an array index.
- The aggregates `json_group_array` and `json_group_object`, also as window functions.
- `json_each(json[, path])` and `json_tree(json[, path])` in FROM, with the columns `key`, `value`, `type`, `atom`, `fullkey` and `path`.
- Paths: `$`, `.key`, `."key"`, `[n]`, `[#-n]` and `[#]`.
- JSON text in the tests is standard JSON (RFC 8259). Malformed JSON or a malformed path is an error, as in SQLite.
- Out of scope: JSON5 input, JSONB and every `jsonb_` function, json_valid's second argument, and the `id` and `parent` columns of json_each and json_tree (so `SELECT *` on them too).

### 25. Date and time

- Functions: `date`, `time`, `datetime`, `julianday`, `unixepoch`, `strftime` and `timediff`.
- Time values: text `YYYY-MM-DD`, `YYYY-MM-DD HH:MM`, `YYYY-MM-DD HH:MM:SS`, `YYYY-MM-DD HH:MM:SS.SSS` (also with `T` in place of the space), `HH:MM`, `HH:MM:SS` or `HH:MM:SS.SSS`, each optionally followed by a time zone, `[+-]HH:MM` or `Z`; or a number, a Julian day (or seconds since 1970 with the `unixepoch` modifier).
- Modifiers: `NNN days`, `NNN hours`, `NNN minutes`, `NNN seconds`, `NNN months`, `NNN years` (with an optional sign, and a fraction for days to seconds); `±YYYY-MM-DD`, `±HH:MM[:SS[.SSS]]` and `±YYYY-MM-DD HH:MM[:SS[.SSS]]`; `start of month`, `start of year`, `start of day`; `weekday N`; `unixepoch`, `julianday`, `auto`; `ceiling`, `floor`; `subsec` (or `subsecond`).
- strftime substitutions: `%d`, `%e`, `%f`, `%F`, `%G`, `%g`, `%H`, `%I`, `%j`, `%J`, `%k`, `%l`, `%m`, `%M`, `%p`, `%P`, `%R`, `%s`, `%S`, `%T`, `%u`, `%U`, `%V`, `%w`, `%W`, `%Y` and `%%`.
- A value or modifier that SQLite cannot use gives NULL, as in SQLite.
- Out of scope: `now`, the `localtime` and `utc` modifiers, any other substitution, and dates before the year 1 or after 9999.

### 26. printf and format

- `printf(format, value, ...)`, and `format`, which is the same function.
- Conversions: `%d`, `%i`, `%u`, `%f`, `%e`, `%E`, `%g`, `%G`, `%x`, `%X`, `%o`, `%c`, `%s`, `%z`, `%q`, `%Q`, `%w` and `%%`.
- Flags `-`, `+`, space, `0`, `#`, and SQLite's `,` (thousands separator) and `!`; a width and a precision, each a number or `*` (taken from the values).
- Out of scope: length modifiers such as `l`, `ll` and `h`, any other conversion, and a `%f`, `%e` or `%g` result with more than 15 significant digits.

### 27. Math functions and bitwise operators

- Functions: `acos`, `acosh`, `asin`, `asinh`, `atan`, `atan2`, `atanh`, `ceil`, `ceiling`, `cos`, `cosh`, `degrees`, `exp`, `floor`, `ln`, `log` (one or two arguments), `log10`, `log2`, `mod`, `pi`, `pow`, `power`, `radians`, `sin`, `sinh`, `sqrt`, `tan`, `tanh` and `trunc`. A value outside a function's domain gives NULL, as in SQLite.
- Operators `&`, `|`, `~`, `<<` and `>>` on 64-bit integers, with SQLite's precedence.
- Integer literals may be written in hexadecimal, `0x1F`, with up to 16 digits; they are 64-bit two's complement, so `0xFFFFFFFFFFFFFFFF` is -1. CAST to INTEGER of a value beyond the 64-bit range gives the nearest 64-bit integer, as in SQLite.
- Out of scope: infinite results, and integer arithmetic (`+`, `-`, `*`, `sum`, `abs`) that overflows 64 bits.

### 28. More text functions

- `char`, `unicode`, `hex` (of text and numbers), `quote`, `concat`, `concat_ws`, `octet_length`, and the function forms `like(pattern, text[, escape])` and `glob(pattern, text)`.

### 29. Out of scope

No test uses BLOBs, `random()`, `randomblob()`, `now`, `localtime`, `utc`, or anything else whose result is not fixed by the statements before it.
