'use strict';
const { COLS, ROWS, ALL, bigIds, opts, bigOpts } = require('./data.js');

const selectedInDom = async (t) => (await t.rows()).filter((r) => r.selected === 'true').map((r) => r.id);
const sel = async (t) => {
  const s = await t.state();
  return [s.selected, s.anchor];
};

module.exports = (test) => {
  // ---- select (SPEC 12.1-12.3, 12.5, 12.7) ----
  test('select: Space on a data cell selects its row and makes it the anchor', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'city');
    await t.press('Space');
    t.eq(await sel(t), [['r2'], 'r2']);
    t.eq(await selectedInDom(t), ['r2']);
  });
  test('select: Space again unselects the row; it stays the anchor', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'city');
    await t.press('Space', 'Space');
    t.eq(await sel(t), [[], 'r2']);
    t.eq(await t.attr('#host [data-row-id="r2"]', 'aria-selected'), 'false');
  });
  test('select: Space does not move the active cell or the focus', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'city');
    await t.press('Space');
    await t.focusIs('r2', 'city');
  });
  test('select: getState().selected lists the ids in the original row order', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'age', 'ascending');
    await t.at('r5', 'name');
    await t.press('Space', 'ArrowDown', 'Space', 'ArrowUp', 'ArrowUp', 'Space');
    t.eq(await sel(t), [['r2', 'r5', 'r8'], 'r8']);
  });
  test('select: Escape on a data cell clears the selection and the anchor', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'city');
    await t.press('Space', 'ArrowDown', 'Space', 'Escape');
    t.eq(await sel(t), [[], null]);
    t.eq(await selectedInDom(t), []);
    await t.focusIs('r3', 'city');
  });
  test('select: a click with Ctrl held toggles the row, makes it the anchor and the active cell', async (t) => {
    await t.mount(opts());
    await t.click('r3', 'city', ['Control']);
    t.eq(await sel(t), [['r3'], 'r3']);
    await t.focusIs('r3', 'city');
    await t.click('r5', 'city', ['Control']);
    await t.click('r3', 'name', ['Control']);
    t.eq(await sel(t), [['r5'], 'r3']);
  });
  test('select: the selection follows the rows through a sort', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'name');
    await t.press('Space');
    await t.api('sort', 'age', 'ascending');
    const rows = await t.rows();
    t.eq(rows.map((r) => r.selected), ['false', 'false', 'false', null, 'true', 'false', 'false', 'false']);
  });
  test('select: selected rows keep aria-selected when they leave and re-enter the window', async (t) => {
    await t.mount(bigOpts());
    await t.at('k002', 'name');
    await t.press('Space', 'Control+End');
    t.eq((await t.state()).selected, ['k002']);
    await t.press('Control+Home');
    t.eq(await selectedInDom(t), ['k002']);
  });

  // ---- range (SPEC 12.4, 12.5, 12.8) ----
  test('range: Shift+ArrowDown with no anchor: the row that was active becomes the anchor, both rows are selected', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'age');
    await t.press('Shift+ArrowDown');
    t.eq(await sel(t), [['r2', 'r3'], 'r2']);
    await t.focusIs('r3', 'age');
  });
  test('range: the range grows and shrinks with the active row', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'age');
    await t.times('Shift+ArrowDown', 3);
    t.eq(await sel(t), [['r2', 'r3', 'r4', 'r5'], 'r2']);
    await t.press('Shift+ArrowUp');
    t.eq(await sel(t), [['r2', 'r3', 'r4'], 'r2']);
    t.eq(await selectedInDom(t), ['r2', 'r3', 'r4']);
  });
  test('range: the range can cross the anchor; rows on the other side are unselected', async (t) => {
    await t.mount(opts());
    await t.at('r4', 'age');
    await t.press('Space');
    await t.times('Shift+ArrowUp', 2);
    t.eq(await sel(t), [['r2', 'r3', 'r4'], 'r4']);
    await t.times('Shift+ArrowDown', 3);
    t.eq(await sel(t), [['r4', 'r5'], 'r4']);
  });
  test('range: rows selected before and outside the range are unselected', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'age');
    await t.press('Space');
    await t.times('ArrowDown', 4);
    await t.press('Space', 'Shift+ArrowDown');
    t.eq(await sel(t), [['r5', 'r6'], 'r5']);
  });
  test('range: disabled rows inside the range are not selected', async (t) => {
    await t.mount(opts());
    await t.at('r6', 'age');
    await t.press('Space', 'Shift+ArrowDown', 'Shift+ArrowDown');
    t.eq(await sel(t), [['r6', 'r8'], 'r6']);
    await t.focusIs('r8', 'age');
  });
  test('range: Shift+ArrowDown on the last row selects it (the cell does not move)', async (t) => {
    await t.mount(opts());
    await t.at('r8', 'age');
    await t.press('Shift+ArrowDown');
    t.eq(await sel(t), [['r8'], 'r8']);
    await t.focusIs('r8', 'age');
  });
  test('range: Shift+ArrowUp from the first row to the filter row only moves', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'age');
    await t.press('Shift+ArrowUp');
    await t.focusIs('filter', 'age');
    t.eq(await sel(t), [[], null]);
  });
  test('range: Shift+ArrowDown from the filter row only moves', async (t) => {
    await t.mount(opts());
    await t.at('filter', 'age');
    await t.press('Shift+ArrowDown');
    await t.focusIs('r1', 'age');
    t.eq(await sel(t), [[], null]);
  });
  test('range: after a sort the range runs from the anchor in the new view order', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'name');
    await t.press('Space');
    await t.api('sort', 'age', 'ascending');
    await t.focusIs('r2', 'name');
    await t.press('ArrowUp', 'Shift+ArrowUp');
    await t.focusIs('r8', 'name');
    t.eq(await sel(t), [['r2', 'r5', 'r8'], 'r2']);
  });
  test('range: the anchor is cleared when a filter hides its row; the row stays selected', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'name');
    await t.press('Space');
    await t.api('setFilter', 'city', 'rome');
    t.eq(await sel(t), [['r2'], null]);
  });
  test('range: a range made in a filtered view unselects the hidden rows', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'name');
    await t.press('Space');
    await t.api('setFilter', 'city', 'rome');
    await t.focusIs('r5', 'name');
    await t.press('Shift+ArrowDown');
    t.eq(await sel(t), [['r5', 'r8'], 'r5']);
  });
  test('range: a range covers view rows only', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'city', 'o');
    await t.at('r1', 'name');
    await t.press('Shift+ArrowDown', 'Shift+ArrowDown');
    t.eq(await sel(t), [['r1', 'r3', 'r5'], 'r1']);
  });
  test('range: a click with Shift held selects from the anchor to the clicked row', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'name');
    await t.press('Space');
    await t.click('r5', 'city', ['Shift']);
    t.eq(await sel(t), [['r2', 'r3', 'r4', 'r5'], 'r2']);
    await t.focusIs('r5', 'city');
  });
  test('range: a Shift click with no anchor starts from the row that was active', async (t) => {
    await t.mount(opts());
    await t.at('r6', 'name');
    await t.click('r3', 'city', ['Shift']);
    t.eq(await sel(t), [['r3', 'r4', 'r5', 'r6'], 'r6']);
  });
  test('range: a Shift click with no anchor and a header cell active selects the clicked row and makes it the anchor', async (t) => {
    await t.mount(opts());
    await t.click('r3', 'city', ['Shift']);
    t.eq(await sel(t), [['r3'], 'r3']);
  });
  test('range: a range longer than the window keeps the rows that left the DOM selected', async (t) => {
    await t.mount(bigOpts());
    await t.at('k001', 'name');
    await t.times('Shift+ArrowDown', 34);
    t.eq(await sel(t), [bigIds().slice(0, 35), 'k001']);
    await t.focusIs('k035', 'name');
    t.ok((await t.rows()).length <= 30);
  });

  // ---- selectall (SPEC 12.6) ----
  test('selectall: Ctrl+A selects every view row that is not disabled', async (t) => {
    await t.mount(opts());
    await t.at('r3', 'age');
    await t.press('Control+a');
    t.eq((await t.state()).selected, ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r8']);
    t.eq(await selectedInDom(t), ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r8']);
  });
  test('selectall: Ctrl+A when exactly those rows are selected clears the selection', async (t) => {
    await t.mount(opts());
    await t.at('r3', 'age');
    await t.press('Control+a', 'Control+a');
    t.eq((await t.state()).selected, []);
  });
  test('selectall: Ctrl+A with some rows selected selects all, it does not clear', async (t) => {
    await t.mount(opts());
    await t.at('r3', 'age');
    await t.press('Space', 'Control+a');
    t.eq((await t.state()).selected.length, 7);
  });
  test('selectall: Ctrl+A selects exactly the rows of the filtered view; hidden rows become unselected', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'age');
    await t.press('Space');
    await t.api('setFilter', 'city', 'lima');
    await t.press('Control+a');
    t.eq((await t.state()).selected, ['r2', 'r6']);
  });
  test('selectall: Ctrl+A does not change the anchor and does not move the active cell', async (t) => {
    await t.mount(opts());
    await t.at('r3', 'age');
    await t.press('Space', 'ArrowDown', 'Control+a');
    t.eq((await t.state()).anchor, 'r3');
    await t.focusIs('r4', 'age');
  });
  test('selectall: Ctrl+A works on a header cell', async (t) => {
    await t.mount(opts());
    await t.at('header', 'note');
    await t.press('Control+a');
    t.eq((await t.state()).selected.length, 7);
  });
  test('selectall: Ctrl+A selects the rows outside the window too', async (t) => {
    await t.mount(bigOpts());
    await t.at('k001', 'age');
    await t.press('Control+a');
    t.eq((await t.state()).selected, bigIds());
    await t.press('Control+End');
    t.eq((await selectedInDom(t)).length, (await t.rows()).length);
  });

  // ---- modes (SPEC 12.1, 12.2, 12.4-12.6) ----
  test('modes: single: selecting a row unselects the other', async (t) => {
    await t.mount(opts({ selection: 'single' }));
    await t.at('r1', 'age');
    await t.press('Space', 'ArrowDown', 'ArrowDown', 'Space');
    t.eq(await sel(t), [['r3'], 'r3']);
    t.eq(await selectedInDom(t), ['r3']);
  });
  test('modes: single: Space on the selected row unselects it', async (t) => {
    await t.mount(opts({ selection: 'single' }));
    await t.at('r1', 'age');
    await t.press('Space', 'Space');
    t.eq((await t.state()).selected, []);
  });
  test('modes: single: Shift+ArrowDown only moves', async (t) => {
    await t.mount(opts({ selection: 'single' }));
    await t.at('r1', 'age');
    await t.press('Shift+ArrowDown');
    await t.focusIs('r2', 'age');
    t.eq(await sel(t), [[], null]);
  });
  test('modes: single: Ctrl+A is a no-op', async (t) => {
    await t.mount(opts({ selection: 'single' }));
    await t.at('r1', 'age');
    await t.press('Space', 'Control+a');
    t.eq((await t.state()).selected, ['r1']);
  });
  test('modes: single: a Shift click is a plain click', async (t) => {
    await t.mount(opts({ selection: 'single' }));
    await t.at('r1', 'age');
    await t.press('Space');
    await t.click('r4', 'city', ['Shift']);
    t.eq((await t.state()).selected, ['r1']);
    await t.focusIs('r4', 'city');
  });
  test('modes: single: a Ctrl click selects the row and unselects the other', async (t) => {
    await t.mount(opts({ selection: 'single' }));
    await t.click('r1', 'city', ['Control']);
    await t.click('r4', 'city', ['Control']);
    t.eq(await sel(t), [['r4'], 'r4']);
  });
  test('modes: none: Space, Ctrl+A, Shift+ArrowDown and a Ctrl click select nothing and announce nothing', async (t) => {
    await t.mount(opts({ selection: 'none' }));
    await t.at('r1', 'age');
    await t.press('Space', 'Control+a', 'Shift+ArrowDown');
    await t.click('r4', 'city', ['Control']);
    t.eq(await sel(t), [[], null]);
    t.eq(await t.live(), '');
    t.eq((await t.rows()).map((r) => r.selected), ALL.map(() => null));
    await t.focusIs('r4', 'city');
  });
};
