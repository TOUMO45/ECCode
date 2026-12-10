'use strict';
// Hostile inputs through references (SPEC.md 4, 6 and 7-8): long chains, shared references that a naive
// evaluator would recompute exponentially, and cycles. Each case runs in a process of its own.
const { check, num, err } = require('./harness');

// chain: references chain as deep as the cells-read limit allows (SPEC 7, last paragraph)
check(
  'chain: 9,999 cells, each adding 1 to the next',
  () => {
    const cells = {};
    for (let r = 1; r < 10000; r++) cells[`A${r}`] = `=A${r + 1}+1`;
    cells.A10000 = 0;
    return { formula: '=A1', cells };
  },
  num(9999),
);
check(
  'chain: 5,000 named formulas, each using the next',
  () => {
    const names = {};
    for (let i = 1; i < 5000; i++) names[`n_${i}`] = `=n_${i + 1}+1`;
    names.n_5000 = 0;
    return { formula: '=n_1', names };
  },
  num(4999),
);
check(
  'chain: 500 cells whose formulas are each nested 60 deep',
  () => {
    const cells = {};
    for (let r = 1; r < 500; r++) cells[`A${r}`] = `=${'-'.repeat(60)}A${r + 1}`;
    cells.A500 = 7;
    return { formula: '=A1', cells };
  },
  num(7),
);

// memo: each cell, name and LET value is evaluated once per call (SPEC 4.1, 4.3, 6)
check(
  'memo: 60 cells, each adding the cell above to itself',
  () => {
    const cells = { A1: 1 };
    for (let r = 2; r <= 60; r++) cells[`A${r}`] = `=A${r - 1}+A${r - 1}`;
    return { formula: '=A60', cells };
  },
  num(2 ** 59),
);
check(
  'memo: a LET of 60 values, each using the previous one twice',
  () => {
    let formula = '=LET(v_1, 1';
    for (let i = 2; i <= 60; i++) formula += `, v_${i}, v_${i - 1}+v_${i - 1}`;
    return { formula: `${formula}, v_60)` };
  },
  num(2 ** 59),
);
check(
  'memo: a remembered cell costs one step per reference, not its whole work again',
  () => {
    const cells = { A1: '=SUM(B1:B9000)' };
    for (let r = 1; r <= 9000; r++) cells[`B${r}`] = 1;
    return { formula: `=${Array(12).fill('A1').join('+')}`, cells };
  },
  num(108000),
);

// cycle: SPEC 8 (#CYCLE!)
check('cycle: a cell that uses itself', { formula: '=A1', cells: { A1: '=A1+1' } }, err('#CYCLE!'));
check('cycle: a cell inside its own range', { formula: '=A5', cells: { A1: 1, A5: '=SUM(A1:A10)' } }, err('#CYCLE!'));
check('cycle: through a range that holds a cell which reads it back', { formula: '=A1', cells: { A1: '=SUM(B1:B3)', B2: '=A1*2' } }, err('#CYCLE!'));
check(
  'cycle: a loop of 9,000 cells',
  () => {
    const cells = {};
    for (let r = 1; r < 9000; r++) cells[`A${r}`] = `=A${r + 1}`;
    cells.A9000 = '=A1';
    return { formula: '=A1', cells };
  },
  err('#CYCLE!'),
);
check('cycle: two named formulas that use each other', { formula: '=a', names: { a: '=b+1', b: '=a+1' } }, err('#CYCLE!'));
check('cycle: a cycle in a branch that is not taken does not count', { formula: '=A1', cells: { A1: '=IF(B1>0, 1, A1)', B1: 5 } }, num(1));
check('cycle: IFERROR cannot catch #CYCLE!', { formula: '=IFERROR(A1, 0)', cells: { A1: '=A1' } }, err('#CYCLE!'));
check('cycle: an error on the left stops evaluation before a cycle on the right', { formula: '=1/0+A1', cells: { A1: '=A1' } }, err('#DIV/0!'));
