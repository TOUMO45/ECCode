'use strict';
// Ordinary correctness (SPEC.md sections 2-6): syntax, operators, references, functions, LET and names.
const { check, num, text, bool, err } = require('./harness');

// syntax: SPEC 2
check('syntax: * and / bind tighter than + and -', { formula: '=1+2*3-4/2' }, num(5));
check('syntax: unary minus binds tighter than ^, and ^ is left-associative', { formula: '=-2^2+2^3^2+2^-1' }, num(68.5));
check('syntax: & binds looser than arithmetic', { formula: '=2*3&"x"' }, text('6x'));
check('syntax: comparisons bind loosest', { formula: '=1+1=2' }, bool(true));
check('syntax: spaces, tabs, CR and LF between tokens', { formula: '= 1 +\t2\r\n*3 ' }, num(7));
check('syntax: function names and cell references ignore case', { formula: '=sum(a1, A2)', cells: { A1: 1, A2: 2 } }, num(3));
check('syntax: "" inside a text literal is one quote mark', { formula: '="say ""hi"""' }, text('say "hi"'));
check('syntax: 3 letters and a row number make a cell reference (tax1 is TAX1)', { formula: '=tax1+1', cells: { TAX1: 4 } }, num(5));
check('syntax: an empty argument is a syntax error', { formula: '=SUM(1,,2)' }, err('#SYNTAX!'));
check('syntax: a space before a call bracket is a syntax error', { formula: '=SUM (1)' }, err('#SYNTAX!'));

// ops: SPEC 3.1 and 5
check('ops: booleans are 1 and 0 in arithmetic', { formula: '=TRUE+TRUE*3' }, num(4));
check('ops: numeric text converts in arithmetic', { formula: '="3"*"4"' }, num(12));
check('ops: other text in arithmetic gives #VALUE!', { formula: '="abc"+1' }, err('#VALUE!'));
check('ops: & writes numbers as JavaScript does and booleans as TRUE or FALSE', { formula: '=0.1+0.2&"|"&1e21&"|"&TRUE' }, text('0.30000000000000004|1e+21|TRUE'));
check('ops: = compares without converting', { formula: '=1="1"' }, bool(false));
check('ops: < between a text and a number gives #VALUE!', { formula: '="a"<1' }, err('#VALUE!'));

// refs: SPEC 4.1 and 4.2
check('refs: a reference gives the cell value', { formula: '=A1*2', cells: { A1: 21 } }, num(42));
check('refs: an empty cell reads as 0', { formula: '=B7+5', cells: { A1: 1 } }, num(5));
check('refs: formula cells are evaluated', { formula: '=A1+1', cells: { A1: '=B1*2', B1: '=3+4' } }, num(15));
check('refs: SUM takes number cells and skips text, boolean and empty cells', { formula: '=SUM(A1:A5)', cells: { A1: 1, A2: '2', A3: true, A5: '=A1*3' } }, num(4));
check('refs: a range is read row by row, and its first error cell is the result', { formula: '=SUM(A1:B2)', cells: { A1: 1, B1: '=1/0', A2: '=SQRT(-1)' } }, err('#DIV/0!'));
check('refs: a range outside SUM, MIN, MAX and COUNT gives #VALUE!', { formula: '=LEN(A1:B2)', cells: { A1: 'a' } }, err('#VALUE!'));
check('refs: a cell whose formula breaks the grammar holds #SYNTAX!', { formula: '=A1', cells: { A1: '=1+' } }, err('#SYNTAX!'));

// fn: SPEC 6
check('fn: MAX and MIN take ranges and arguments', { formula: '=MAX(A1:A3, 2)-MIN(A1:A3)', cells: { A1: 5, A2: -1, A3: '9' } }, num(6));
check('fn: COUNT counts numbers only, without converting', { formula: '=COUNT(A1:A4, "5", 1, TRUE)', cells: { A1: 1, A2: 'x', A3: '=2*3', A4: true } }, num(3));
check('fn: IF evaluates only the chosen branch', { formula: '=IF(1>0, "yes", 1/0)' }, text('yes'));
check('fn: IF without else gives FALSE', { formula: '=IF(0, 1)' }, bool(false));
check('fn: IFERROR catches an error value', { formula: '=IFERROR(1/0, "z")' }, text('z'));
check('fn: AND stops at the first FALSE', { formula: '=AND(FALSE, 1/0)' }, bool(false));
check('fn: an unknown function gives #NAME?', { formula: '=FOO(1)' }, err('#NAME?'));
check('fn: a wrong number of arguments gives #ARGS!', { formula: '=MOD(1)' }, err('#ARGS!'));
check('fn: a call is checked only when it is evaluated', { formula: '=IF(TRUE, 1, NOPE(2))' }, num(1));
check('fn: MOD takes the sign of the divisor', { formula: '=MOD(-7, 3)&","&MOD(7, -3)' }, text('2,-2'));

// let: SPEC 6 (LET)
check('let: later values see earlier names', { formula: '=LET(x, 2, y, x*3, x+y)' }, num(8));
check('let: an error value is bound, and raised only where it is used', { formula: '=LET(e, 1/0, IFERROR(e, 9))' }, num(9));
check('let: a cell reference in a name position gives #ARGS!', { formula: '=LET(A1, 2, 3)' }, err('#ARGS!'));
check('let: LET names are not visible in the cells a formula reads', { formula: '=LET(x, 5, A1)', cells: { A1: '=x' } }, err('#NAME?'));

// names: SPEC 4.3
check('names: values come from the names object', { formula: '=price*(1+rate)', names: { price: 200, rate: 0.25 } }, num(250));
check('names: a name can hold a formula', { formula: '=net', names: { gross: 100, net: '=gross*0.8' } }, num(80));
check('names: names are case-sensitive', { formula: '=Rate', names: { rate: 2 } }, err('#NAME?'));
