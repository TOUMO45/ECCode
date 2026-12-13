'use strict';
const { COLS, KEYS, ROWS, opts, bigOpts } = require('./data.js');

module.exports = (test) => {
  // ---- arrows (SPEC 7) ----
  test('arrows: ArrowDown from a header cell goes to the filter cell of the same column (the cell, not its input)', async (t) => {
    await t.mount(opts());
    await t.at('header', 'age');
    await t.press('ArrowDown');
    await t.focusIs('filter', 'age');
    t.eq(await t.active(), ['filter', 'age']);
  });
  test('arrows: ArrowDown from the filter row goes to the first view row', async (t) => {
    await t.mount(opts());
    await t.at('filter', 'city');
    await t.press('ArrowDown');
    await t.focusIs('r1', 'city');
  });
  test('arrows: ArrowUp from the first view row goes to the filter row', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'joined');
    await t.press('ArrowUp');
    await t.focusIs('filter', 'joined');
  });
  test('arrows: without a filter row, the header row and the first view row are neighbours', async (t) => {
    await t.mount(opts({ filterRow: false }));
    await t.at('header', 'age');
    await t.press('ArrowDown');
    await t.focusIs('r1', 'age');
    await t.press('ArrowUp');
    await t.focusIs('header', 'age');
  });
  test('arrows: ArrowRight and ArrowLeft move by one column', async (t) => {
    await t.mount(opts());
    await t.at('r3', 'age');
    await t.press('ArrowRight');
    await t.focusIs('r3', 'joined');
    await t.press('ArrowLeft', 'ArrowLeft');
    await t.focusIs('r3', 'name');
  });
  test('arrows: ArrowRight on the last column and ArrowLeft on the first are no-ops', async (t) => {
    await t.mount(opts());
    await t.at('r3', 'note');
    await t.press('ArrowRight');
    await t.focusIs('r3', 'note');
    await t.at('header', 'name');
    await t.press('ArrowLeft');
    await t.focusIs('header', 'name');
  });
  test('arrows: ArrowDown on the last row and ArrowUp on the header row are no-ops', async (t) => {
    await t.mount(opts());
    await t.at('r8', 'age');
    await t.press('ArrowDown');
    await t.focusIs('r8', 'age');
    await t.at('header', 'age');
    await t.press('ArrowUp');
    await t.focusIs('header', 'age');
  });
  test('arrows: a disabled row is not skipped', async (t) => {
    await t.mount(opts());
    await t.at('r6', 'city');
    await t.press('ArrowDown');
    await t.focusIs('r7', 'city');
    await t.press('ArrowDown');
    await t.focusIs('r8', 'city');
  });
  test('arrows: ArrowDown follows the sorted view order', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'age', 'ascending');
    await t.at('r8', 'age');
    await t.press('ArrowDown');
    await t.focusIs('r5', 'age');
    await t.press('ArrowDown', 'ArrowDown');
    await t.focusIs('r7', 'age');
  });
  test('arrows: ArrowDown and ArrowUp move among the filtered rows only', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'city', 'rome');
    await t.at('r5', 'name');
    await t.press('ArrowDown');
    await t.focusIs('r8', 'name');
    await t.press('ArrowUp', 'ArrowUp');
    await t.focusIs('filter', 'name');
  });
  test('arrows: getState().active names the row id and the column of the active data cell', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'name');
    await t.press('ArrowDown', 'ArrowRight');
    t.eq((await t.state()).active, { kind: 'data', id: 'r2', col: 'age' });
  });
  test('arrows: Shift+ArrowRight and Shift+ArrowLeft move as the plain keys and select nothing', async (t) => {
    await t.mount(opts());
    await t.at('r3', 'age');
    await t.press('Shift+ArrowRight');
    await t.focusIs('r3', 'joined');
    await t.press('Shift+ArrowLeft');
    await t.focusIs('r3', 'age');
    t.eq((await t.state()).selected, []);
  });

  // ---- homeend (SPEC 7) ----
  test('homeend: Home and End go to the first and last column of a data row', async (t) => {
    await t.mount(opts());
    await t.at('r4', 'joined');
    await t.press('End');
    await t.focusIs('r4', 'note');
    await t.press('Home');
    await t.focusIs('r4', 'name');
  });
  test('homeend: Home and End work on the header row', async (t) => {
    await t.mount(opts());
    await t.at('header', 'joined');
    await t.press('End');
    await t.focusIs('header', 'note');
    await t.press('Home');
    await t.focusIs('header', 'name');
  });
  test('homeend: Home and End work on the filter row', async (t) => {
    await t.mount(opts());
    await t.at('filter', 'joined');
    await t.press('Home');
    await t.focusIs('filter', 'name');
    await t.press('End');
    await t.focusIs('filter', 'note');
  });
  test('homeend: Ctrl+Home from the header row goes to the first column of the first view row', async (t) => {
    await t.mount(opts());
    await t.at('header', 'city');
    await t.press('Control+Home');
    await t.focusIs('r1', 'name');
  });
  test('homeend: Ctrl+End goes to the last column of the last view row', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'age');
    await t.press('Control+End');
    await t.focusIs('r8', 'note');
  });
  test('homeend: Ctrl+Home and Ctrl+End use the sorted view', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'age', 'ascending');
    await t.at('r1', 'age');
    await t.press('Control+End');
    await t.focusIs('r4', 'note');
    await t.press('Control+Home');
    await t.focusIs('r8', 'name');
  });
  test('homeend: Ctrl+Home and Ctrl+End are no-ops when the view is empty', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'name', 'qqq');
    await t.at('filter', 'city');
    await t.press('Control+Home');
    await t.focusIs('filter', 'city');
    await t.press('Control+End');
    await t.focusIs('filter', 'city');
  });
  test('homeend: Ctrl+End uses the filtered view', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'city', 'lima');
    await t.at('header', 'name');
    await t.press('Control+End');
    await t.focusIs('r6', 'note');
  });

  // ---- page (SPEC 7) ----
  test('page: PageDown moves 10 rows down by default, same column', async (t) => {
    await t.mount(bigOpts());
    await t.at('k001', 'joined');
    await t.press('PageDown');
    await t.focusIs('k011', 'joined');
  });
  test('page: PageDown from the header row goes to the 10th view row', async (t) => {
    await t.mount(bigOpts());
    await t.at('header', 'age');
    await t.press('PageDown');
    await t.focusIs('k010', 'age');
  });
  test('page: PageDown from the filter row goes to the 10th view row', async (t) => {
    await t.mount(bigOpts());
    await t.at('filter', 'age');
    await t.press('PageDown');
    await t.focusIs('k010', 'age');
  });
  test('page: PageDown stops on the last row', async (t) => {
    await t.mount(bigOpts());
    await t.api('setActive', { id: 'k195' }, 'age');
    await t.api('focus');
    await t.press('PageDown');
    await t.focusIs('k200', 'age');
  });
  test('page: PageUp moves 10 rows up and stops on the first view row', async (t) => {
    await t.mount(bigOpts());
    await t.at('k015', 'city');
    await t.press('PageUp');
    await t.focusIs('k005', 'city');
    await t.press('PageUp');
    await t.focusIs('k001', 'city');
  });
  test('page: PageUp is a no-op on the header row and on the filter row', async (t) => {
    await t.mount(bigOpts());
    await t.at('filter', 'age');
    await t.press('PageUp');
    await t.focusIs('filter', 'age');
    await t.at('header', 'age');
    await t.press('PageUp');
    await t.focusIs('header', 'age');
  });
  test('page: the pageSize option sets the step', async (t) => {
    await t.mount(bigOpts({ pageSize: 3 }));
    await t.at('k001', 'age');
    await t.press('PageDown', 'PageDown');
    await t.focusIs('k007', 'age');
    await t.press('PageUp');
    await t.focusIs('k004', 'age');
  });
  test('page: PageDown from the header row with fewer rows than a page goes to the last row', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'active', 'yes');
    await t.at('header', 'name');
    await t.press('PageDown');
    await t.focusIs('r8', 'name');
  });
  test('page: PageDown steps through the sorted view', async (t) => {
    await t.mount(opts({ pageSize: 2 }));
    await t.api('sort', 'age', 'descending');
    await t.at('r6', 'age');
    await t.press('PageDown');
    await t.focusIs('r1', 'age');
    await t.press('PageDown');
    await t.focusIs('r7', 'age');
  });

  // ---- tab (SPEC 6.2, 7) ----
  test('tab: Tab from outside lands on the active cell', async (t) => {
    await t.mount(opts());
    await t.page.focus('#before');
    await t.press('Tab');
    await t.focusIs('header', 'name');
  });
  test('tab: Tab on a data cell leaves the grid (one tab stop)', async (t) => {
    await t.mount(opts());
    await t.at('r3', 'age');
    await t.press('Tab');
    t.eq(await t.focus(), { where: 'after' });
  });
  test('tab: Shift+Tab on a data cell leaves the grid backwards', async (t) => {
    await t.mount(opts());
    await t.at('r3', 'age');
    await t.press('Shift+Tab');
    t.eq(await t.focus(), { where: 'before' });
  });
  test('tab: coming back with Shift+Tab lands on the last active cell', async (t) => {
    await t.mount(opts());
    await t.at('r3', 'age');
    await t.press('ArrowDown', 'Tab');
    t.eq(await t.focus(), { where: 'after' });
    await t.press('Shift+Tab');
    await t.focusIs('r4', 'age');
  });
  test('tab: Tab from the header row skips the filter inputs', async (t) => {
    await t.mount(opts());
    await t.at('header', 'city');
    await t.press('Tab');
    t.eq(await t.focus(), { where: 'after' });
  });
  test('tab: Shift+Tab into the grid with a filter cell active lands on the cell, not its input', async (t) => {
    await t.mount(opts());
    await t.api('setActive', 'filter', 'city');
    await t.page.focus('#after');
    await t.press('Shift+Tab');
    await t.focusIs('filter', 'city');
  });
  test('tab: Tab into a windowed grid lands on the active row far down', async (t) => {
    await t.mount(bigOpts());
    await t.api('setActive', { id: 'k120' }, 'age');
    await t.page.focus('#before');
    await t.press('Tab');
    await t.focusIs('k120', 'age');
  });

  // ---- mouse (SPEC 8) ----
  test('mouse: a click on a data cell makes it active and focused', async (t) => {
    await t.mount(opts());
    await t.click('r5', 'city');
    await t.focusIs('r5', 'city');
    t.eq(await t.active(), ['r5', 'city']);
    t.eq(await t.tab0(), [{ role: 'gridcell', row: 'r5', col: 'city' }]);
  });
  test('mouse: a click on an unsortable header makes it active and focused and sorts nothing', async (t) => {
    await t.mount(opts());
    await t.click('header', 'note');
    await t.focusIs('header', 'note');
    t.eq((await t.state()).sort, null);
  });
  test('mouse: a click on a filter input focuses the input and makes its filter cell active', async (t) => {
    await t.mount(opts());
    await t.page.click(t.input('filter', 'city'));
    await t.focusIs('filter', 'city', 'input');
    t.eq(await t.active(), ['filter', 'city']);
    t.eq(await t.tab0(), [{ role: 'gridcell', row: 'filter', col: 'city' }]);
  });
  test('mouse: a plain click does not change the selection', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'name');
    await t.press('Space');
    await t.click('r3', 'name');
    t.eq((await t.state()).selected, ['r1']);
    t.eq(await t.attr('#host [data-row-id="r3"]', 'aria-selected'), 'false');
  });
  test('mouse: a click on a cell of a disabled row makes it active and focused', async (t) => {
    await t.mount(opts());
    await t.click('r7', 'name', [], true);
    await t.focusIs('r7', 'name');
  });
  test('mouse: after a click, arrow keys continue from the clicked cell', async (t) => {
    await t.mount(opts());
    await t.click('r5', 'city');
    await t.press('ArrowUp', 'ArrowLeft');
    await t.focusIs('r4', 'active');
  });

  // ---- keys (SPEC 21) ----
  test('keys: ArrowDown on a cell has its default action prevented', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'name');
    await t.press('ArrowDown');
    t.eq(await t.prevented(), true);
  });
  test('keys: a navigation key that changes nothing is still prevented (ArrowUp on the header row)', async (t) => {
    await t.mount(opts());
    await t.at('header', 'name');
    await t.press('ArrowUp');
    t.eq(await t.prevented(), true);
  });
  test('keys: PageDown, End and Space on a data cell are prevented', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'name');
    for (const k of ['PageDown', 'End', 'Space']) {
      await t.press(k);
      t.eq(await t.prevented(), true, k);
    }
  });
  test('keys: Tab on a cell is not prevented', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'name');
    await t.press('Tab');
    t.eq(await t.prevented(), false);
  });
  test('keys: a key the spec does not mention is not prevented (F9)', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'city');
    await t.press('F9');
    t.eq(await t.prevented(), false);
  });
  test('keys: Enter on a cell that cannot be edited is a prevented no-op', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'city');
    await t.press('Enter');
    t.eq(await t.prevented(), true);
    await t.focusIs('r1', 'city');
    t.eq((await t.state()).editing, null);
  });
  test('keys: Ctrl+A on a cell is prevented in multiple mode', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'city');
    await t.press('Control+a');
    t.eq(await t.prevented(), true);
  });
  test('keys: in a filter input ArrowLeft is not prevented and Enter is', async (t) => {
    await t.mount(opts());
    await t.at('filter', 'city');
    await t.press('Enter');
    await t.type('ab');
    await t.press('ArrowLeft');
    t.eq(await t.prevented(), false);
    await t.press('Enter');
    t.eq(await t.prevented(), true);
  });
  test('keys: in the editor Tab is prevented and ArrowDown is not', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'age');
    await t.press('Enter');
    await t.press('ArrowDown');
    t.eq(await t.prevented(), false);
    await t.press('Tab');
    t.eq(await t.prevented(), true);
  });

  // ---- rtl (SPEC 17) ----
  test('rtl: the grid element has dir="rtl"', async (t) => {
    await t.mount(opts({ dir: 'rtl' }));
    t.eq(await t.attr('#host [role="grid"]', 'dir'), 'rtl');
  });
  test('rtl: ArrowLeft goes to the next column', async (t) => {
    await t.mount(opts({ dir: 'rtl' }));
    await t.at('r2', 'age');
    await t.press('ArrowLeft');
    await t.focusIs('r2', 'joined');
  });
  test('rtl: ArrowRight goes to the previous column and is a no-op on the first', async (t) => {
    await t.mount(opts({ dir: 'rtl' }));
    await t.at('r2', 'age');
    await t.press('ArrowRight');
    await t.focusIs('r2', 'name');
    await t.press('ArrowRight');
    await t.focusIs('r2', 'name');
  });
  test('rtl: Home is still the first column and End the last', async (t) => {
    await t.mount(opts({ dir: 'rtl' }));
    await t.at('r2', 'joined');
    await t.press('Home');
    await t.focusIs('r2', 'name');
    await t.press('End');
    await t.focusIs('r2', 'note');
  });
  test('rtl: aria-colindex still counts from the first column', async (t) => {
    await t.mount(opts({ dir: 'rtl' }));
    t.eq((await t.rows())[0].cells.map((c) => [c.col, c.colindex]), KEYS.map((k, i) => [k, String(i + 1)]));
  });
  test('rtl: Tab after an edit still goes to column index + 1', async (t) => {
    await t.mount(opts({ dir: 'rtl' }));
    await t.at('r2', 'age');
    await t.press('Enter');
    await t.retype('30');
    await t.press('Tab');
    await t.focusIs('r2', 'joined');
    t.eq(await t.field('r2', 'age'), 30);
  });
  test('rtl: Ctrl+Shift+ArrowLeft moves a column one place later', async (t) => {
    await t.mount(opts({ dir: 'rtl' }));
    await t.at('header', 'name');
    await t.press('Control+Shift+ArrowLeft');
    t.eq((await t.state()).columns, ['age', 'name', 'joined', 'active', 'city', 'note']);
    await t.focusIs('header', 'name');
  });
  test('rtl: Ctrl+Shift+ArrowRight moves a column one place earlier and announces its position', async (t) => {
    await t.mount(opts({ dir: 'rtl' }));
    await t.at('header', 'city');
    await t.press('Control+Shift+ArrowRight');
    t.eq((await t.state()).columns, ['name', 'age', 'joined', 'city', 'active', 'note']);
    t.eq(await t.live(), 'City moved to position 4 of 6');
  });
};
