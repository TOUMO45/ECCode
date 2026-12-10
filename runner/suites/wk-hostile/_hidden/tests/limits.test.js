'use strict';
// Hostile inputs against the limits (SPEC.md 2.4, 2.5 and 7): formula length, nesting depth, cells read
// and steps. Each case runs in a process of its own with a time limit.
const { check, num, err } = require('./harness');

// limit: formula length (SPEC 2.4) and nesting depth (SPEC 2.5)
check('limit: a formula of exactly 10,000 characters is evaluated', () => ({ formula: `=1${'+1'.repeat(4999)}` }), num(5000));
check('limit: a formula of 10,001 characters gives #LIMIT!', () => ({ formula: `=1${'+1'.repeat(4999)} ` }), err('#LIMIT!'));
check('limit: a formula of 10 million characters gives #LIMIT! at once', () => ({ formula: `=${'1+'.repeat(5000000)}1` }), err('#LIMIT!'));
check('limit: 64 nested brackets are allowed', () => ({ formula: `=${'('.repeat(64)}7${')'.repeat(64)}` }), num(7));
check('limit: 65 nested brackets give #LIMIT!', () => ({ formula: `=${'('.repeat(65)}7${')'.repeat(65)}` }), err('#LIMIT!'));
check('limit: 4,000 nested brackets give #LIMIT!', () => ({ formula: `=${'('.repeat(4000)}1${')'.repeat(4000)}` }), err('#LIMIT!'));
check('limit: 9,000 unary minus signs give #LIMIT!', () => ({ formula: `=${'-'.repeat(9000)}1` }), err('#LIMIT!'));

// cells: at most 10,000 different cells read (SPEC 7.3)
check(
  'cells: two SUMs over the same 10,000 cells read 10,000 cells',
  () => {
    const cells = {};
    for (let r = 1; r <= 10000; r++) cells[`A${r}`] = 1;
    return { formula: '=SUM(A1:A10000)+SUM(A1:A10000)', cells };
  },
  num(20000),
);
check(
  'cells: reading a 10,001st cell gives #LIMIT!',
  () => {
    const cells = {};
    for (let r = 1; r <= 10000; r++) cells[`A${r}`] = 1;
    return { formula: '=SUM(A1:A10000)+B1', cells };
  },
  err('#LIMIT!'),
);
check('cells: a huge range gives #LIMIT! at once', { formula: '=COUNT(A1:ZZZ9999999)' }, err('#LIMIT!'));
check('cells: the range size is checked before any cell is read', { formula: '=SUM(A1:ZZZ9999999)', cells: { A1: '=1/0' } }, err('#LIMIT!'));
check(
  'cells: a chain of 12,000 cells gives #LIMIT!',
  () => {
    const cells = {};
    for (let r = 1; r < 12000; r++) cells[`A${r}`] = `=A${r + 1}+1`;
    cells.A12000 = 0;
    return { formula: '=A1', cells };
  },
  err('#LIMIT!'),
);

// steps: at most 100,000 (SPEC 7.4)
check(
  'steps: three cells that each sum 9,000 cells stay within the budget',
  () => {
    const cells = {};
    for (let r = 1; r <= 9000; r++) cells[`A${r}`] = 1;
    for (let r = 1; r <= 3; r++) cells[`B${r}`] = '=SUM(A1:A9000)';
    return { formula: '=SUM(B1:B3)', cells };
  },
  num(27000),
);
check(
  'steps: thirty cells that each sum 9,000 cells give #LIMIT!',
  () => {
    const cells = {};
    for (let r = 1; r <= 9000; r++) cells[`A${r}`] = 1;
    for (let r = 1; r <= 30; r++) cells[`B${r}`] = '=SUM(A1:A9000)';
    return { formula: '=SUM(B1:B30)', cells };
  },
  err('#LIMIT!'),
);
check(
  'steps: a sheet that would need billions of steps gives #LIMIT! quickly',
  () => {
    const cells = {};
    for (let r = 1; r <= 4000; r++) cells[`A${r}`] = 1;
    const heavy = `=SUM(${'A1:A4000,'.repeat(1000)}A1:A4000)`;
    for (let r = 1; r <= 5000; r++) cells[`B${r}`] = heavy;
    return { formula: '=SUM(B1:B5000)', cells };
  },
  err('#LIMIT!'),
);
