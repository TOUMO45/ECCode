'use strict';
const { COLS, KEYS, ROWS, ALL, big, bigIds, opts, bigOpts } = require('./data.js');

const edit = async (t, row, col, text, key = 'Enter') => {
  await t.at(row, col);
  await t.press('Enter');
  await t.retype(text);
  await t.press(key);
};
const headerKeys = (t, row = 'header') => t.page.evaluate((r) => [...document.querySelectorAll(`#host [data-row="${r}"] [role][data-col]`)].map((c) => [c.getAttribute('data-col'), c.getAttribute('aria-colindex')]), row);

module.exports = (test) => {
  // ---- live (SPEC 19 and the announcements of 9.7, 10.5, 12.9, 13.8) ----
  test('live: the live region has role status, aria-live polite, aria-atomic true, and is empty after mount', async (t) => {
    await t.mount(opts());
    const s = '#host [data-grid-live]';
    t.eq([await t.attr(s, 'role'), await t.attr(s, 'aria-live'), await t.attr(s, 'aria-atomic'), await t.text(s)], ['status', 'polite', 'true', '']);
  });
  test('live: sorting announces "Sorted by <label>, ascending" then "..., descending"', async (t) => {
    await t.mount(opts());
    await t.at('header', 'age');
    await t.press('Enter');
    t.eq(await t.live(), 'Sorted by Age, ascending');
    await t.press('Space');
    t.eq(await t.live(), 'Sorted by Age, descending');
  });
  test('live: returning to none announces "Not sorted"', async (t) => {
    await t.mount(opts());
    await t.at('header', 'age');
    await t.press('Enter', 'Enter', 'Enter');
    t.eq(await t.live(), 'Not sorted');
  });
  test('live: api.sort announces as the header does', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'joined', 'descending');
    t.eq(await t.live(), 'Sorted by Joined, descending');
    await t.api('sort', 'joined', 'none');
    t.eq(await t.live(), 'Not sorted');
  });
  test('live: a filter change announces "Showing <N> of <T> rows"', async (t) => {
    await t.mount(opts());
    await t.at('filter', 'city');
    await t.press('Enter');
    await t.type('rom');
    t.eq(await t.live(), 'Showing 2 of 8 rows');
    await t.type('x');
    t.eq(await t.live(), 'Showing 0 of 8 rows');
  });
  test('live: with one row in the grid the word is "row"', async (t) => {
    await t.mount(opts({ rows: ROWS.slice(0, 1) }));
    await t.api('setFilter', 'name', 'han');
    t.eq(await t.live(), 'Showing 1 of 1 row');
    await t.api('setFilter', 'name', 'x');
    t.eq(await t.live(), 'Showing 0 of 1 row');
  });
  test('live: one row shown of several keeps the word "rows"', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'city', 'bern');
    t.eq(await t.live(), 'Showing 1 of 8 rows');
  });
  test('live: Escape in a filter input and clearFilters announce the full count', async (t) => {
    await t.mount(opts());
    await t.at('filter', 'city');
    await t.press('Enter');
    await t.type('rome');
    await t.press('Escape');
    t.eq(await t.live(), 'Showing 8 of 8 rows');
    await t.api('setFilter', 'city', 'lima');
    await t.api('clearFilters');
    t.eq(await t.live(), 'Showing 8 of 8 rows');
  });
  test('live: selection announces "1 row selected", "<k> rows selected", "No rows selected"', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'name');
    await t.press('Space');
    t.eq(await t.live(), '1 row selected');
    await t.press('ArrowDown', 'Space');
    t.eq(await t.live(), '2 rows selected');
    await t.press('Space', 'ArrowUp', 'Space');
    t.eq(await t.live(), 'No rows selected');
  });
  test('live: a range and Ctrl+A announce the count', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'name');
    await t.press('Shift+ArrowDown', 'Shift+ArrowDown');
    t.eq(await t.live(), '3 rows selected');
    await t.press('Control+a');
    t.eq(await t.live(), '7 rows selected');
  });
  test('live: the count includes the selected rows hidden by a filter', async (t) => {
    await t.mount(opts());
    await t.at('r5', 'name');
    await t.press('Space');
    await t.api('setFilter', 'city', 'lima');
    await t.press('Space');
    t.eq(await t.live(), '2 rows selected');
    t.eq((await t.state()).selected, ['r5', 'r6']);
  });
  test('live: Escape that clears the selection announces "No rows selected"; with nothing selected it announces nothing', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'name');
    await t.press('Space', 'Escape');
    t.eq(await t.live(), 'No rows selected');
    await t.api('sort', 'age', 'ascending');
    await t.press('Escape');
    t.eq(await t.live(), 'Sorted by Age, ascending');
  });
  test('live: a commit announces "<label> set to <display text>"', async (t) => {
    await t.mount(opts());
    await edit(t, 'r1', 'age', ' 42.50 ');
    t.eq(await t.live(), 'Age set to 42.5');
  });
  test('live: a commit to an empty value announces "<label> cleared"', async (t) => {
    await t.mount(opts());
    await edit(t, 'r1', 'note', '  ');
    t.eq(await t.live(), 'Note cleared');
  });
  test('live: a commit that leaves the value unchanged announces nothing ("34.0" for 34)', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'city', 'ascending');
    await edit(t, 'r1', 'age', '34.0');
    t.eq((await t.state()).editing, null);
    t.eq(await t.live(), 'Sorted by City, ascending');
    await edit(t, 'r1', 'name', ' Hannah ', 'Tab');
    t.eq(await t.live(), 'Sorted by City, ascending');
  });
  test('live: navigation announces nothing', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'age', 'ascending');
    await t.at('r1', 'name');
    await t.press('ArrowDown', 'End', 'PageUp', 'Control+Home');
    t.eq(await t.live(), 'Sorted by Age, ascending');
  });
  test('live: an edit that also changes the view announces only the edit', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'age', '<10');
    await edit(t, 'r5', 'age', '50');
    t.eq(await t.live(), 'Age set to 50');
  });
  test('live: setRows announces nothing', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'city', 'rome');
    await t.api('setRows', ROWS.slice(0, 5));
    t.eq(await t.live(), 'Showing 2 of 8 rows');
  });

  // ---- reorder (SPEC 16) ----
  test('reorder: Ctrl+Shift+ArrowRight on a header cell moves the column one place later', async (t) => {
    await t.mount(opts());
    await t.at('header', 'age');
    await t.press('Control+Shift+ArrowRight');
    t.eq((await t.state()).columns, ['name', 'joined', 'age', 'active', 'city', 'note']);
    t.eq(await headerKeys(t), [['name', '1'], ['joined', '2'], ['age', '3'], ['active', '4'], ['city', '5'], ['note', '6']]);
  });
  test('reorder: the cells of the filter row and of every data row are reordered, with aria-colindex', async (t) => {
    await t.mount(opts());
    await t.at('header', 'age');
    await t.press('Control+Shift+ArrowRight');
    t.eq(await headerKeys(t, 'filter'), [['name', '1'], ['joined', '2'], ['age', '3'], ['active', '4'], ['city', '5'], ['note', '6']]);
    const r1 = (await t.rows())[0];
    t.eq(r1.cells.map((c) => [c.col, c.colindex, c.text]), [['name', '1', 'Hannah'], ['joined', '2', '2024-03-15'], ['age', '3', '34'], ['active', '4', 'Yes'], ['city', '5', 'Oslo'], ['note', '6', 'first']]);
  });
  test('reorder: the moved header cell stays active and focused', async (t) => {
    await t.mount(opts());
    await t.at('header', 'age');
    await t.press('Control+Shift+ArrowRight');
    await t.focusIs('header', 'age');
    t.eq(await t.tab0(), [{ role: 'columnheader', row: 'header', col: 'age' }]);
  });
  test('reorder: Ctrl+Shift+ArrowLeft moves the column one place earlier', async (t) => {
    await t.mount(opts());
    await t.at('header', 'note');
    await t.press('Control+Shift+ArrowLeft', 'Control+Shift+ArrowLeft');
    t.eq((await t.state()).columns, ['name', 'age', 'joined', 'note', 'active', 'city']);
  });
  test('reorder: the announcement is "<label> moved to position <p> of <n>"', async (t) => {
    await t.mount(opts());
    await t.at('header', 'name');
    await t.press('Control+Shift+ArrowRight');
    t.eq(await t.live(), 'Name moved to position 2 of 6');
  });
  test('reorder: at the end of the order it is a no-op without announcement', async (t) => {
    await t.mount(opts());
    await t.at('header', 'note');
    await t.press('Control+Shift+ArrowRight');
    await t.at('header', 'name');
    await t.press('Control+Shift+ArrowLeft');
    t.eq((await t.state()).columns, KEYS);
    t.eq(await t.live(), '');
  });
  test('reorder: on a data cell the keys are no-ops', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'age');
    await t.press('Control+Shift+ArrowRight', 'Control+Shift+ArrowLeft');
    t.eq((await t.state()).columns, KEYS);
    await t.focusIs('r2', 'age');
  });
  test('reorder: arrow keys follow the new column order', async (t) => {
    await t.mount(opts());
    await t.at('header', 'name');
    await t.press('Control+Shift+ArrowRight', 'ArrowLeft');
    await t.focusIs('header', 'age');
    await t.press('ArrowDown', 'ArrowDown', 'End', 'Home');
    await t.focusIs('r1', 'age');
  });
  test('reorder: sort, filters and their inputs survive a reorder', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'age', 'descending');
    await t.api('setFilter', 'city', 'o');
    await t.at('header', 'city');
    await t.press('Control+Shift+ArrowLeft');
    t.eq(await t.attr(t.sel('header', 'age'), 'aria-sort'), 'descending');
    t.eq(await t.value('filter', 'city'), 'o');
    t.eq(await t.view(), ['r3', 'r1', 'r5', 'r8']);
  });
  test('reorder: Tab after an edit goes to the next column of the new order', async (t) => {
    await t.mount(opts());
    await t.at('header', 'city');
    await t.press('Control+Shift+ArrowLeft', 'Control+Shift+ArrowLeft');
    await edit(t, 'r1', 'age', '35', 'Tab');
    await t.focusIs('r1', 'city');
  });

  // ---- disabled (SPEC 18) ----
  test('disabled: Space on a disabled row selects nothing and announces nothing', async (t) => {
    await t.mount(opts());
    await t.at('r7', 'name');
    await t.press('Space');
    t.eq((await t.state()).selected, []);
    t.eq(await t.live(), '');
  });
  test('disabled: Enter and F2 on a disabled row open no editor', async (t) => {
    await t.mount(opts());
    await t.at('r7', 'name');
    await t.press('Enter', 'F2');
    t.eq(await t.count('#host [data-row="data"] input'), 0);
    await t.focusIs('r7', 'name');
  });
  test('disabled: Enter on a boolean cell of a disabled row does not toggle', async (t) => {
    await t.mount(opts());
    await t.at('r7', 'active');
    await t.press('Enter');
    t.eq(await t.field('r7', 'active'), false);
  });
  test('disabled: Delete on a disabled row deletes nothing', async (t) => {
    await t.mount(opts({ deletable: true }));
    await t.at('r7', 'name');
    await t.press('Delete');
    t.eq((await t.state()).totalCount, 8);
    await t.focusIs('r7', 'name');
  });
  test('disabled: a Ctrl click on a disabled row makes the cell active and selects nothing', async (t) => {
    await t.mount(opts());
    await t.click('r7', 'city', ['Control'], true);
    await t.focusIs('r7', 'city');
    t.eq((await t.state()).selected, []);
  });
  test('disabled: a disabled row is sorted and filtered like any other', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'age', '=28');
    await t.api('sort', 'name', 'ascending');
    t.eq(await t.view(), ['r7', 'r2']);
  });
  test('disabled: getRows reports disabled: true for disabled rows only', async (t) => {
    await t.mount(opts());
    const rows = await t.api('getRows');
    t.eq(rows.map((r) => r.disabled === true), [false, false, false, false, false, false, true, false]);
  });
  test('disabled: api.deleteRow deletes a disabled row', async (t) => {
    await t.mount(opts());
    t.eq(await t.api('deleteRow', 'r7'), true);
    t.eq(await t.view(), ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r8']);
  });

  // ---- delete (SPEC 15) ----
  test('delete: the Delete key deletes the row of the active cell', async (t) => {
    await t.mount(opts({ deletable: true }));
    await t.at('r3', 'age');
    await t.press('Delete');
    t.eq(await t.ids(), ['r1', 'r2', 'r4', 'r5', 'r6', 'r7', 'r8']);
    t.eq((await t.state()).totalCount, 7);
    t.eq(await t.attr('#host [role="grid"]', 'aria-rowcount'), '9');
  });
  test('delete: the active cell moves to the next row and keeps the focus', async (t) => {
    await t.mount(opts({ deletable: true }));
    await t.at('r3', 'age');
    await t.press('Delete');
    await t.focusIs('r4', 'age');
    t.eq(await t.attr('#host [data-row-id="r4"]', 'aria-rowindex'), '5');
  });
  test('delete: deleting the last row moves to the new last row', async (t) => {
    await t.mount(opts({ deletable: true }));
    await t.at('r8', 'age');
    await t.press('Delete');
    await t.focusIs('r7', 'age');
  });
  test('delete: without the deletable option Delete is a no-op', async (t) => {
    await t.mount(opts());
    await t.at('r3', 'age');
    await t.press('Delete');
    t.eq((await t.state()).totalCount, 8);
    await t.focusIs('r3', 'age');
  });
  test('delete: the row leaves the selection and the anchor is cleared', async (t) => {
    await t.mount(opts({ deletable: true }));
    await t.at('r2', 'age');
    await t.press('Space', 'ArrowDown', 'Space', 'Delete');
    const s = await t.state();
    t.eq([s.selected, s.anchor], [['r2'], null]);
  });
  test('delete: the announcement is "Row deleted", also when the selection changes', async (t) => {
    await t.mount(opts({ deletable: true }));
    await t.at('r3', 'age');
    await t.press('Space', 'Delete');
    t.eq(await t.live(), 'Row deleted');
  });
  test('delete: deleting the only row shows "No rows" and focuses the filter cell', async (t) => {
    await t.mount(opts({ deletable: true, rows: ROWS.slice(0, 1) }));
    await t.at('r1', 'city');
    await t.press('Delete');
    t.eq(await t.text('#host [data-row="empty"] [role="gridcell"]'), 'No rows');
    await t.focusIs('filter', 'city');
  });
  test('delete: in a sorted view the next row is the next of the view', async (t) => {
    await t.mount(opts({ deletable: true }));
    await t.api('sort', 'age', 'ascending');
    await t.at('r5', 'name');
    await t.press('Delete');
    await t.focusIs('r2', 'name');
    t.eq(await t.view(), ['r8', 'r2', 'r7', 'r1', 'r3', 'r6', 'r4']);
  });
  test('delete: deleteRow returns false for an unknown id and changes nothing', async (t) => {
    await t.mount(opts());
    t.eq(await t.api('deleteRow', 'nope'), false);
    t.eq((await t.state()).totalCount, 8);
    t.eq(await t.live(), '');
  });
  test('delete: deleteRow on another row leaves the active cell and updates the row indexes', async (t) => {
    await t.mount(opts());
    await t.at('r5', 'age');
    t.eq(await t.api('deleteRow', 'r2'), true);
    await t.focusIs('r5', 'age');
    t.eq(await t.attr('#host [data-row-id="r5"]', 'aria-rowindex'), '6');
    t.eq(await t.live(), 'Row deleted');
  });
  test('delete: at the edge of the window the next row is brought into the DOM and focused', async (t) => {
    await t.mount(bigOpts({ deletable: true }));
    await t.at('k030', 'name');
    await t.press('Delete', 'Delete', 'Delete');
    await t.focusIs('k033', 'name');
    t.eq(await t.attr('#host [data-row-id="k033"]', 'aria-rowindex'), '32');
    t.eq(await t.attr('#host [role="grid"]', 'aria-rowcount'), '199');
  });

  // ---- api (SPEC 20, 1.6) ----
  test('api: getState after mount', async (t) => {
    await t.mount(opts());
    t.eq(await t.state(), { active: { kind: 'header', id: null, col: 'name' }, sort: null, filters: {}, selected: [], anchor: null, editing: null, columns: KEYS, viewCount: 8, totalCount: 8 });
  });
  test('api: getViewIds returns the whole view, not the window', async (t) => {
    await t.mount(bigOpts());
    t.eq(await t.view(), bigIds());
  });
  test('api: getRows returns the rows in the original order with their current values', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'age', 'descending');
    await edit(t, 'r2', 'age', '77');
    const rows = await t.api('getRows');
    t.eq(rows.map((r) => r.id), ALL);
    t.eq(rows.map((r) => r.age), [34, 77, 41, null, 9, 100, 28, 5]);
    t.eq([rows[0].name, rows[0].joined, rows[0].active, rows[0].city, rows[0].note], ['Hannah', '2024-03-15', true, 'Oslo', 'first']);
  });
  test('api: changing what getRows and getState return does not change the grid', async (t) => {
    await t.mount(opts());
    await t.page.evaluate(() => {
      const api = window.__apis.host;
      const rows = api.getRows();
      rows[0].name = 'HACK';
      rows.pop();
      const s = api.getState();
      s.selected.push('r1');
      s.columns.reverse();
      s.active.col = 'note';
      api.getViewIds().length = 0;
    });
    t.eq(await t.state(), { active: { kind: 'header', id: null, col: 'name' }, sort: null, filters: {}, selected: [], anchor: null, editing: null, columns: KEYS, viewCount: 8, totalCount: 8 });
    t.eq(await t.field('r1', 'name'), 'Hannah');
    t.eq((await t.view()).length, 8);
  });
  test('api: the grid never changes the options, columns and rows it was given', async (t) => {
    await t.mount(opts({ deletable: true }));
    const before = await t.page.evaluate(() => JSON.stringify(window.__opts.host));
    await t.api('sort', 'age', 'descending');
    await edit(t, 'r2', 'age', '77');
    await t.press('Delete');
    await t.at('header', 'name');
    await t.press('Control+Shift+ArrowRight');
    t.eq(await t.page.evaluate(() => JSON.stringify(window.__opts.host)), before);
  });
  test('api: a later change of the rows array given to mount does not change the grid', async (t) => {
    await t.mount(opts());
    await t.page.evaluate(() => {
      window.__opts.host.rows[0].name = 'HACK';
      window.__opts.host.rows.length = 2;
      window.__opts.host.columns[0].label = 'HACK';
    });
    await t.api('sort', 'name', 'ascending');
    t.eq(await t.view(), ['r5', 'r4', 'r8', 'r7', 'r2', 'r1', 'r6', 'r3']);
    t.eq(await t.cellText('r1', 'name'), 'Hannah');
  });
  test('api: setRows keeps the sort and the filters and applies them to the new rows', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'age', 'descending');
    await t.api('setFilter', 'city', 'o');
    await t.api('setRows', [{ id: 'a', name: 'A', age: 1, city: 'Porto' }, { id: 'b', name: 'B', age: 2, city: 'Lima' }, { id: 'c', name: 'C', age: 3, city: 'Como' }]);
    t.eq(await t.view(), ['c', 'a']);
    const s = await t.state();
    t.eq([s.sort, s.filters, s.viewCount, s.totalCount], [{ col: 'age', dir: 'descending' }, { city: 'o' }, 2, 3]);
    t.eq(await t.value('filter', 'city'), 'o');
  });
  test('api: setRows drops the selected ids that no longer exist and keeps the others', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'name');
    await t.press('Space', 'ArrowDown', 'Space', 'ArrowDown', 'ArrowDown', 'Space');
    await t.api('setRows', [ROWS[4], ROWS[2], ROWS[0]]);
    t.eq((await t.state()).selected, ['r5', 'r3']);
    t.eq((await t.rows()).map((r) => [r.id, r.selected]), [['r5', 'true'], ['r3', 'true'], ['r1', 'false']]);
  });
  test('api: setRows clears the anchor unless its row is in the new view', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'name');
    await t.press('Space');
    await t.api('setRows', ROWS.slice(0, 4));
    t.eq((await t.state()).anchor, 'r2');
    await t.api('setRows', ROWS.slice(2, 6));
    t.eq((await t.state()).anchor, null);
  });
  test('api: setRows keeps the active cell on its row when the id is in the new view', async (t) => {
    await t.mount(opts());
    await t.at('r5', 'city');
    await t.api('setRows', [ROWS[6], ROWS[4], ROWS[0]]);
    await t.focusIs('r5', 'city');
    t.eq(await t.attr('#host [data-row-id="r5"]', 'aria-rowindex'), '4');
  });
  test('api: setRows uses the new values', async (t) => {
    await t.mount(opts());
    await t.api('setRows', [{ ...ROWS[0], name: 'Renamed', age: 1 }]);
    t.eq((await t.rows())[0].cells.slice(0, 2).map((c) => c.text), ['Renamed', '1']);
    t.eq((await t.state()).totalCount, 1);
  });
  test('api: setActive with the focus outside the grid changes the active cell and leaves the focus', async (t) => {
    await t.mount(opts());
    await t.page.focus('#after');
    await t.api('setActive', { id: 'r4' }, 'joined');
    t.eq(await t.focus(), { where: 'after' });
    t.eq(await t.active(), ['r4', 'joined']);
    t.eq(await t.tab0(), [{ role: 'gridcell', row: 'r4', col: 'joined' }]);
  });
  test('api: setActive with the focus inside the grid moves the focus to the new active cell', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'name');
    await t.api('setActive', 'filter', 'city');
    await t.focusIs('filter', 'city');
    await t.api('setActive', 'header', 'note');
    await t.focusIs('header', 'note');
  });
  test('api: setActive does nothing for an unknown id, a hidden row or an unknown column', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'city', 'rome');
    await t.api('setActive', { id: 'r5' }, 'age');
    await t.api('setActive', { id: 'nope' }, 'age');
    await t.api('setActive', { id: 'r1' }, 'age');
    await t.api('setActive', { id: 'r8' }, 'nope');
    t.eq(await t.active(), ['r5', 'age']);
  });
  test('api: focus() moves the focus to the active cell', async (t) => {
    await t.mount(opts());
    await t.page.focus('#after');
    await t.api('focus');
    await t.focusIs('header', 'name');
  });
  test('api: destroy removes everything from the container', async (t) => {
    await t.mount(opts());
    await t.api('destroy');
    t.eq(await t.page.evaluate(() => document.getElementById('host').childNodes.length), 0);
  });
  test('api: mount removes the previous content of the container', async (t) => {
    await t.page.evaluate(() => {
      document.getElementById('host').innerHTML = '<p id="old">old</p><input id="oldinput">';
    });
    await t.mount(opts());
    t.eq(await t.count('#old, #oldinput'), 0);
    t.eq(await t.count('#host [role="grid"]'), 1);
  });

  // ---- multi (SPEC 1.2) ----
  test('multi: keys in one grid do not change another grid', async (t) => {
    await t.mount(opts());
    await t.mount(opts({ label: 'Second' }), 'host2');
    await t.at('r1', 'name');
    await t.press('ArrowDown', 'Space', 'Control+a');
    await t.press('Control+Home');
    const s2 = await t.api2('getState');
    t.eq([s2.active, s2.selected], [{ kind: 'header', id: null, col: 'name' }, []]);
    t.eq(await t.tab0('host2'), [{ role: 'columnheader', row: 'header', col: 'name' }]);
  });
  test('multi: each grid announces in its own live region', async (t) => {
    await t.mount(opts());
    await t.mount(opts({ label: 'Second' }), 'host2');
    await t.api2('sort', 'age', 'ascending');
    t.eq([await t.live('host'), await t.live('host2')], ['', 'Sorted by Age, ascending']);
    t.eq(await t.count('[data-grid-live]'), 2);
  });
  test('multi: each grid is one tab stop: Tab goes from one grid, through the button between, to the other', async (t) => {
    await t.mount(opts());
    await t.mount(opts({ label: 'Second' }), 'host2');
    await t.api2('setActive', { id: 'r3' }, 'city');
    await t.at('r2', 'age');
    await t.press('Tab', 'Tab');
    await t.focusIs('r3', 'city', 'cell', 'host2');
    await t.press('ArrowDown');
    await t.focusIs('r4', 'city', 'cell', 'host2');
    t.eq(await t.active(), ['r2', 'age']);
  });
  test('multi: error element ids are unique in a page with two grids', async (t) => {
    await t.mount(opts());
    await t.mount(opts({ label: 'Second' }), 'host2');
    await edit(t, 'r1', 'age', 'x');
    const id = await t.attr(t.input('r1', 'age'), 'aria-describedby');
    await t.page.evaluate(() => document.activeElement.blur());
    await t.page.evaluate(() => {
      window.__apis.host2.setActive({ id: 'r1' }, 'age');
      window.__apis.host2.focus();
    });
    await t.press('Enter');
    await t.retype('y');
    await t.press('Enter');
    const id2 = await t.attr(t.input('r1', 'age', 'host2'), 'aria-describedby');
    t.ok(id && id2, 'both editors had aria-describedby');
    t.eq(await t.page.evaluate((i) => document.querySelectorAll(`[id="${i}"]`).length, id2), 1);
    t.eq(await t.text(`#host2 [id="${id2}"]`), 'Age must be a number');
  });

  // ---- mix (rules that meet) ----
  test('mix: sort, filter and range together: the range follows the sorted, filtered view', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'age', 'descending');
    await t.api('setFilter', 'active', 'yes');
    t.eq(await t.view(), ['r3', 'r1', 'r5', 'r8']);
    await t.at('r1', 'name');
    await t.press('Shift+ArrowDown', 'Shift+ArrowDown');
    const s = await t.state();
    t.eq([s.selected, s.anchor], [['r1', 'r5', 'r8'], 'r1']);
  });
  test('mix: Ctrl+End in a filtered windowed grid goes to the last row of the view', async (t) => {
    await t.mount(bigOpts());
    await t.api('setFilter', 'city', 'kyiv');
    await t.at('header', 'name');
    await t.press('Control+End');
    await t.focusIs('k199', 'note');
    t.eq(await t.attr('#host [data-row-id="k199"]', 'aria-rowindex'), '42');
    t.eq(await t.attr('#host [role="grid"]', 'aria-rowcount'), '42');
  });
  test('mix: PageDown from the header of a sorted windowed grid goes to the 10th row of the sorted view', async (t) => {
    await t.mount(bigOpts());
    await t.at('header', 'age');
    await t.press('Enter', 'Enter', 'PageDown');
    const order = big().map((r, i) => [r, i]).sort((a, b) => b[0].age - a[0].age || a[1] - b[1]).map((x) => x[0].id);
    await t.focusIs(order[9], 'age');
    t.eq(await t.attr(`#host [data-row-id="${order[9]}"]`, 'aria-rowindex'), '12');
  });
  test('mix: an edit far down a windowed grid: Escape returns the focus to the cell', async (t) => {
    await t.mount(bigOpts());
    await t.at('k003', 'note');
    await t.press('Control+End', 'Enter');
    await t.focusIs('k200', 'note', 'input');
    await t.type('abc');
    await t.press('Escape');
    await t.focusIs('k200', 'note');
    t.eq(await t.cellText('k200', 'note'), '');
  });
  test('mix: typing a filter while sorted, then Enter and ArrowDown, lands on the first row of the sorted filtered view', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'name', 'descending');
    await t.at('filter', 'active');
    await t.press('Enter');
    await t.type('no');
    await t.press('Enter', 'ArrowDown');
    await t.focusIs('r2', 'active');
    t.eq(await t.view(), ['r2', 'r7', 'r4']);
  });
  test('mix: Delete in a filtered view moves to the next view row; the hidden rows are untouched', async (t) => {
    await t.mount(opts({ deletable: true }));
    await t.api('setFilter', 'city', 'o');
    await t.at('r3', 'name');
    await t.press('Delete');
    await t.focusIs('r5', 'name');
    await t.api('clearFilters');
    t.eq(await t.view(), ['r1', 'r2', 'r4', 'r5', 'r6', 'r7', 'r8']);
  });
  test('mix: a click on a filter input while editing commits the edit and focuses the input', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'name');
    await t.press('Enter');
    await t.retype('Zoe');
    await t.page.click(t.input('filter', 'city'));
    await t.focusIs('filter', 'city', 'input');
    t.eq(await t.field('r1', 'name'), 'Zoe');
    t.eq(await t.cellText('r1', 'name'), 'Zoe');
    await t.type('os');
    t.eq(await t.view(), ['r1', 'r3']);
  });
  test('mix: api.sort during an edit cancels the edit; the cell follows its row', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'age');
    await t.press('Enter');
    await t.retype('1');
    await t.api('sort', 'age', 'ascending');
    t.eq(await t.field('r1', 'age'), 34);
    t.eq((await t.state()).editing, null);
    t.eq(await t.active(), ['r1', 'age']);
    t.eq(await t.view(), ['r8', 'r5', 'r2', 'r7', 'r1', 'r3', 'r6', 'r4']);
  });
  test('mix: an active row that stays in the filtered view of a windowed grid stays focused, with its new row index', async (t) => {
    await t.mount(bigOpts());
    await t.at('k150', 'city');
    await t.api('setFilter', 'city', 'oslo');
    await t.focusIs('k150', 'city');
    t.eq(await t.attr('#host [data-row-id="k150"]', 'aria-rowindex'), '32');
    t.ok((await t.rows()).length <= 30);
  });
  test('mix: a selected row edited so that the filter hides it stays selected; the anchor is cleared', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'name', 'an');
    await t.at('r2', 'name');
    await t.press('Space');
    await edit(t, 'r2', 'name', 'Don');
    const s = await t.state();
    t.eq([s.selected, s.anchor, s.active], [['r2'], null, { kind: 'data', id: 'r1', col: 'name' }]);
  });
  test('mix: in RTL, ArrowLeft after a reorder follows the new order', async (t) => {
    await t.mount(opts({ dir: 'rtl' }));
    await t.at('header', 'name');
    await t.press('Control+Shift+ArrowLeft', 'ArrowLeft');
    await t.focusIs('header', 'joined');
    await t.press('ArrowRight', 'ArrowRight');
    await t.focusIs('header', 'age');
  });
  test('mix: sorting by header click keeps a data selection range usable: the anchor survives', async (t) => {
    await t.mount(opts());
    await t.at('r5', 'name');
    await t.press('Space');
    await t.click('header', 'city');
    await t.click('r3', 'name', ['Shift']);
    const s = await t.state();
    t.eq([s.selected, s.anchor], [['r3', 'r5'], 'r5']);
  });
  test('mix: toggling a boolean in a windowed grid sorted by that column keeps the focus on the moved row', async (t) => {
    await t.mount(bigOpts());
    await t.api('sort', 'active', 'ascending');
    await t.at('k001', 'active');
    await t.press('Enter');
    await t.focusIs('k001', 'active');
    t.eq(await t.cellText('k001', 'active'), 'Yes');
    t.eq(await t.attr('#host [data-row-id="k001"]', 'aria-rowindex'), '102');
    t.ok((await t.rows()).length <= 30);
  });
  test('mix: Escape in the editor does not clear the selection', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'name');
    await t.press('Space', 'Enter', 'Escape');
    t.eq((await t.state()).selected, ['r1']);
    await t.focusIs('r1', 'name');
  });
};
