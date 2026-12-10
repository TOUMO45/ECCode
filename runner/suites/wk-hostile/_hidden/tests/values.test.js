'use strict';
// Hostile values: numeric edge cases (SPEC.md 2.2, 3, 5), names that exist on JavaScript's prototypes
// (SPEC 4), pathological tokens (SPEC 2.2) and invalid input (SPEC 1). Each case runs in a process of its own;
// the runner also fails a case when evaluate changes its input or a built-in prototype.
const { check, num, text, err } = require('./harness');

// num: a number result is always finite and never -0
check('num: an overflow gives #NUM!', { formula: '=1e308*10' }, err('#NUM!'));
check('num: a 400-digit literal gives #NUM!', () => ({ formula: `=${'9'.repeat(400)}` }), err('#NUM!'));
check('num: -0 is returned as 0', { formula: '=-0' }, num(0));
check('num: 0/0 gives #DIV/0!', { formula: '=0/0' }, err('#DIV/0!'));
check('num: hexadecimal text is not a number', { formula: '="0x10"+1' }, err('#VALUE!'));
check('num: the empty text is not a number', { formula: '=""+1' }, err('#VALUE!'));
check('num: numeric text too large for a double gives #NUM!', { formula: '="1e999"+0' }, err('#NUM!'));
check('num: a cell holding NaN gives #NUM!', () => ({ formula: '=A1', cells: { A1: NaN } }), err('#NUM!'));

// proto: every word is just a name; nothing reaches JavaScript's own properties
check('proto: constructor is an unknown name, even with a names object', { formula: '=constructor', names: { rate: 1 } }, err('#NAME?'));
check('proto: toString is an unknown name', { formula: '=toString' }, err('#NAME?'));
check('proto: LET can bind constructor, __proto__ and toString', { formula: '=LET(constructor, 5, __proto__, 3, toString, "x", constructor*__proto__&toString)' }, text('15x'));
check(
  'proto: a names object can define __proto__ and constructor',
  () => ({ formula: '=constructor+1', names: JSON.parse('{"__proto__": 7, "constructor": "=__proto__*2"}') }),
  num(15),
);
check(
  'proto: a cells object with no prototype',
  () => {
    const cells = Object.create(null);
    cells.A1 = 2;
    cells.A2 = '=A1*3';
    return { formula: '=SUM(A1:A2)', cells };
  },
  num(8),
);
check(
  'proto: a "__proto__" key in cells is not a cell and pollutes nothing',
  () => ({ formula: '=B1', cells: JSON.parse('{"__proto__": {"A1": 5}, "B1": "=A1+1"}') }),
  num(1),
);

// token: inputs that make naive tokenizers slow or wrong
check('token: 9,000 quote marks make one valid text literal', () => ({ formula: `=LEN(${'"'.repeat(9000)})` }), num(4499));
check('token: 9,001 quote marks never close', () => ({ formula: `=LEN(${'"'.repeat(9001)})` }), err('#SYNTAX!'));
check('token: a 9,998-character word is one name', () => ({ formula: `=${'a1'.repeat(4999)}` }), err('#NAME?'));

// input: evaluate never throws, ignores what it never reads, and keeps no state
check('input: a missing input gives #VALUE!', () => undefined, err('#VALUE!'));
check('input: cells that is not an object gives #VALUE!', { formula: '=1', cells: 'A1' }, err('#VALUE!'));
check(
  'input: cells that are never read have no effect',
  () => ({
    formula: '=A1+1',
    cells: { A1: 1, Z9: { x: 1 }, Z8: '=(((', Z7: `=${'('.repeat(200)}1${')'.repeat(200)}`, Z6: `=${'1+'.repeat(6000)}1` },
  }),
  num(2),
);
check(
  'input: evaluate keeps no state between calls',
  () => ({ __calls: [{ formula: '=A1*2', cells: { A1: 3 } }, { formula: '=A1*2', cells: { A1: 5 } }] }),
  [num(6), num(10)],
);
