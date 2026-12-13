'use strict';
const { COLS, ROWS, ALL, big, opts, bigOpts } = require('./data.js');

const sortAttrs = (t) => t.page.evaluate(() => [...document.querySelectorAll('#host [role=columnheader]')].map((c) => c.getAttribute('aria-sort')));

module.exports = (test) => {
  // ---- sort (SPEC 9.1-9.3, 9.6) ----
  test('sort: Enter on a sortable header sorts ascending', async (t) => {
    await t.mount(opts());
    await t.at('header', 'age');
    await t.press('Enter');
    t.eq(await t.attr(t.sel('header', 'age'), 'aria-sort'), 'ascending');
    t.eq((await t.state()).sort, { col: 'age', dir: 'ascending' });
    t.eq(await t.ids(), ['r8', 'r5', 'r2', 'r7', 'r1', 'r3', 'r6', 'r4']);
  });
  test('sort: Space on a sortable header sorts (and selects nothing)', async (t) => {
    await t.mount(opts());
    await t.at('header', 'city');
    await t.press('Space');
    const s = await t.state();
    t.eq(s.sort, { col: 'city', dir: 'ascending' });
    t.eq(s.selected, []);
  });
  test('sort: a click on a sortable header sorts and makes the header active and focused', async (t) => {
    await t.mount(opts());
    await t.click('header', 'joined');
    t.eq((await t.state()).sort, { col: 'joined', dir: 'ascending' });
    await t.focusIs('header', 'joined');
  });
  test('sort: the state cycles none, ascending, descending, none', async (t) => {
    await t.mount(opts());
    await t.at('header', 'age');
    await t.press('Enter', 'Enter');
    t.eq(await t.attr(t.sel('header', 'age'), 'aria-sort'), 'descending');
    t.eq((await t.state()).sort, { col: 'age', dir: 'descending' });
    await t.press('Enter');
    t.eq(await t.attr(t.sel('header', 'age'), 'aria-sort'), 'none');
    t.eq((await t.state()).sort, null);
  });
  test('sort: with no sorted column the view returns to the original order', async (t) => {
    await t.mount(opts());
    await t.at('header', 'name');
    await t.press('Enter', 'Enter', 'Enter');
    t.eq(await t.ids(), ALL);
  });
  test('sort: sorting another column resets the first to none and starts ascending', async (t) => {
    await t.mount(opts());
    await t.at('header', 'age');
    await t.press('Enter', 'Enter', 'ArrowRight', 'Enter');
    t.eq(await sortAttrs(t), ['none', 'none', 'ascending', 'none', 'none', null]);
    t.eq((await t.state()).sort, { col: 'joined', dir: 'ascending' });
  });
  test('sort: Enter, Space and a click on an unsortable header sort nothing and announce nothing', async (t) => {
    await t.mount(opts());
    await t.at('header', 'note');
    await t.press('Enter', 'Space');
    await t.click('header', 'note');
    t.eq((await t.state()).sort, null);
    t.eq(await t.ids(), ALL);
    t.eq(await t.live(), '');
  });
  test('sort: the header cell stays active and focused after Enter sorts', async (t) => {
    await t.mount(opts());
    await t.at('header', 'name');
    await t.press('Enter');
    await t.focusIs('header', 'name');
    t.eq(await t.tab0(), [{ role: 'columnheader', row: 'header', col: 'name' }]);
  });
  test('sort: api.sort sets the column and direction; "none" clears', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'city', 'descending');
    t.eq(await sortAttrs(t), ['none', 'none', 'none', 'none', 'descending', null]);
    await t.api('sort', 'city', 'none');
    t.eq((await t.state()).sort, null);
    t.eq(await t.ids(), ALL);
  });
  test('sort: api.sort on an unsortable column is ignored', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'age', 'ascending');
    await t.api('sort', 'note', 'ascending');
    t.eq((await t.state()).sort, { col: 'age', dir: 'ascending' });
    t.eq(await t.attr(t.sel('header', 'note'), 'aria-sort'), null);
  });
  test('sort: sorting keeps the selection, the anchor and the filters', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'city', 'o');
    await t.at('r3', 'name');
    await t.press('Space');
    await t.api('sort', 'name', 'descending');
    const s = await t.state();
    t.eq([s.selected, s.anchor, s.filters], [['r3'], 'r3', { city: 'o' }]);
    t.eq(await t.attr('#host [data-row-id="r3"]', 'aria-selected'), 'true');
  });
  test('sort: an active data cell stays on its row and keeps the focus when the row moves', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'city');
    await t.api('sort', 'age', 'ascending');
    await t.focusIs('r1', 'city');
    t.eq(await t.active(), ['r1', 'city']);
    t.eq(await t.attr('#host [data-row-id="r1"]', 'aria-rowindex'), '7');
  });
  test('sort: in a windowed grid the active row is followed to its new place and stays focused', async (t) => {
    await t.mount(bigOpts());
    await t.at('k005', 'age');
    await t.api('sort', 'age', 'descending');
    const order = big().map((r, i) => [r, i]).sort((a, b) => b[0].age - a[0].age || a[1] - b[1]).map((x) => x[0].id);
    t.eq(await t.view(), order);
    await t.focusIs('k005', 'age');
    t.eq(await t.attr('#host [data-row-id="k005"]', 'aria-rowindex'), String(order.indexOf('k005') + 3));
    t.ok((await t.rows()).length <= 30);
  });
  test('sort: sorting from the header by keyboard leaves a windowed grid with at most 30 rows from the top of the new order', async (t) => {
    await t.mount(bigOpts());
    await t.at('header', 'age');
    await t.press('Enter');
    const order = big().map((r, i) => [r, i]).sort((a, b) => a[0].age - b[0].age || a[1] - b[1]).map((x) => x[0].id);
    await t.press('ArrowDown', 'ArrowDown');
    await t.focusIs(order[0], 'age');
    const rows = await t.rows();
    t.ok(rows.length <= 30);
    t.eq(rows[0].id, order[0]);
  });

  // ---- order (SPEC 9.4, 9.5) ----
  const byCol = (name, key, dir, expected) =>
    test(name, async (t) => {
      await t.mount(opts());
      await t.api('sort', key, dir);
      t.eq(await t.view(), expected);
      t.eq(await t.ids(), expected);
    });
  byCol('order: strings ascending compare lower-cased, then as they are; no locale ("Zed" before "Émile")', 'name', 'ascending', ['r5', 'r4', 'r8', 'r7', 'r2', 'r1', 'r6', 'r3']);
  byCol('order: strings descending', 'name', 'descending', ['r3', 'r6', 'r1', 'r2', 'r7', 'r8', 'r4', 'r5']);
  byCol('order: numbers ascending are numeric (5, 9, 28, 100), ties keep the original order, empty last', 'age', 'ascending', ['r8', 'r5', 'r2', 'r7', 'r1', 'r3', 'r6', 'r4']);
  byCol('order: numbers descending keep ties in the original order and the empty value last', 'age', 'descending', ['r6', 'r3', 'r1', 'r2', 'r7', 'r5', 'r8', 'r4']);
  byCol('order: dates ascending, empty last', 'joined', 'ascending', ['r7', 'r4', 'r2', 'r8', 'r3', 'r1', 'r6', 'r5']);
  byCol('order: dates descending, equal dates in the original order, empty last', 'joined', 'descending', ['r6', 'r1', 'r3', 'r2', 'r8', 'r4', 'r7', 'r5']);
  byCol('order: booleans ascending: false, true, empty', 'active', 'ascending', ['r2', 'r4', 'r7', 'r1', 'r3', 'r5', 'r8', 'r6']);
  byCol('order: booleans descending: true, false, empty', 'active', 'descending', ['r1', 'r3', 'r5', 'r8', 'r2', 'r4', 'r7', 'r6']);
  byCol('order: strings with equal lower-case forms and an empty string', 'city', 'ascending', ['r7', 'r2', 'r6', 'r1', 'r3', 'r5', 'r8', 'r4']);
  byCol('order: strings descending with ties and an empty string', 'city', 'descending', ['r5', 'r8', 'r3', 'r1', 'r2', 'r6', 'r7', 'r4']);
  const EX = [
    { id: '1', s: 'b' },
    { id: '2', s: 'B' },
    { id: '3', s: 'a' },
    { id: '4', s: '' },
    { id: '5', s: 'A' },
    { id: '6', s: 'b' },
  ];
  test('order: the example of 9.5, ascending', async (t) => {
    await t.mount({ columns: [{ key: 's', label: 'S' }], rows: EX });
    await t.api('sort', 's', 'ascending');
    t.eq(await t.view(), ['5', '3', '2', '1', '6', '4']);
  });
  test('order: the example of 9.5, descending', async (t) => {
    await t.mount({ columns: [{ key: 's', label: 'S' }], rows: EX });
    await t.api('sort', 's', 'descending');
    t.eq(await t.view(), ['1', '6', '2', '3', '5', '4']);
  });
  test('order: 0 and negative numbers are values, null and undefined are empty and last', async (t) => {
    const rows = [{ id: 'a', n: 10 }, { id: 'b' }, { id: 'c', n: 0 }, { id: 'd', n: -2 }, { id: 'e', n: null }, { id: 'f', n: 9 }];
    await t.mount({ columns: [{ key: 'n', label: 'N', type: 'number' }], rows });
    await t.api('sort', 'n', 'ascending');
    t.eq(await t.view(), ['d', 'c', 'f', 'a', 'b', 'e']);
    await t.api('sort', 'n', 'descending');
    t.eq(await t.view(), ['a', 'f', 'c', 'd', 'b', 'e']);
  });
  test('order: false is a value: it sorts before true, not with the empty values', async (t) => {
    const rows = [{ id: 'a', f: null }, { id: 'b', f: true }, { id: 'c', f: false }];
    await t.mount({ columns: [{ key: 'f', label: 'F', type: 'boolean' }], rows });
    await t.api('sort', 'f', 'ascending');
    t.eq(await t.view(), ['c', 'b', 'a']);
  });
  test('order: strings compare by code units after lower-casing (_b, a10, a9, ab, Zb)', async (t) => {
    const rows = [{ id: 'a', s: 'Zb' }, { id: 'b', s: '_b' }, { id: 'c', s: 'ab' }, { id: 'd', s: 'a10' }, { id: 'e', s: 'a9' }];
    await t.mount({ columns: [{ key: 's', label: 'S' }], rows });
    await t.api('sort', 's', 'ascending');
    t.eq(await t.view(), ['b', 'd', 'e', 'c', 'a']);
  });
  test('order: the sort is applied to the rows given to setRows', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'age', 'descending');
    await t.api('setRows', [{ id: 'x', name: 'X', age: 1 }, { id: 'y', name: 'Y', age: 50 }, { id: 'z', name: 'Z', age: 50 }]);
    t.eq(await t.view(), ['y', 'z', 'x']);
    t.eq(await t.attr(t.sel('header', 'age'), 'aria-sort'), 'descending');
  });
  test('order: the view is re-sorted when an edit changes a value of the sorted column', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'name', 'ascending');
    await t.at('r5', 'name');
    await t.press('F2');
    await t.retype('zoe');
    await t.press('Tab');
    t.eq(await t.view(), ['r4', 'r8', 'r7', 'r2', 'r1', 'r6', 'r5', 'r3']);
    t.eq(await t.ids(), ['r4', 'r8', 'r7', 'r2', 'r1', 'r6', 'r5', 'r3']);
  });
};
