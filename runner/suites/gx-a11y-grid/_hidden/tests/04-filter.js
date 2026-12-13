'use strict';
const { COLS, ROWS, ALL, opts, bigOpts } = require('./data.js');

module.exports = (test) => {
  // ---- filter (SPEC 10.1-10.3) ----
  const viaApi = (name, key, text, expected) =>
    test(name, async (t) => {
      await t.mount(opts());
      await t.api('setFilter', key, text);
      t.eq(await t.view(), expected);
      t.eq(await t.ids(), expected);
    });
  test('filter: typing in a filter input filters on every input event', async (t) => {
    await t.mount(opts());
    await t.page.click(t.input('filter', 'city'));
    await t.type('o');
    t.eq(await t.ids(), ['r1', 'r3', 'r5', 'r8']);
    await t.type('s');
    t.eq(await t.ids(), ['r1', 'r3']);
    await t.press('Backspace', 'Backspace');
    t.eq(await t.ids(), ALL);
  });
  viaApi('filter: the text is trimmed and the match ignores case ("  AN " passes Hannah and dan)', 'name', '  AN ', ['r1', 'r2']);
  viaApi('filter: a row with an empty value fails a text filter', 'city', 'o', ['r1', 'r3', 'r5', 'r8']);
  viaApi('filter: a comparison in a number column (>= 34), empty values fail', 'age', '>= 34', ['r1', 'r3', 'r6']);
  viaApi('filter: a comparison without space (<10)', 'age', '<10', ['r5', 'r8']);
  viaApi('filter: an equality comparison (=28)', 'age', '=28', ['r2', 'r7']);
  viaApi('filter: a comparison with a decimal (<= 9.5) and outer spaces', 'age', '  <= 9.5 ', ['r5', 'r8']);
  viaApi('filter: a strict comparison (> 28) leaves out equal values', 'age', '> 28', ['r1', 'r3', 'r6']);
  viaApi('filter: plain text in a number column matches the display text ("1" passes 41 and 100)', 'age', '1', ['r3', 'r6']);
  viaApi('filter: text that is not a comparison in a number column matches display text only (">x" passes nothing)', 'age', '>x', []);
  viaApi('filter: a boolean column matches Yes and No ("y")', 'active', 'y', ['r1', 'r3', 'r5', 'r8']);
  viaApi('filter: a boolean column, "NO" passes false and not the empty value', 'active', 'NO', ['r2', 'r4', 'r7']);
  viaApi('filter: a date column matches a part of the date (2024-03)', 'joined', '2024-03', ['r1', 'r3']);
  viaApi('filter: a filter of spaces only passes every row', 'name', '   ', ALL);
  test('filter: rows must pass the filters of every column', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'city', 'rome');
    await t.api('setFilter', 'age', '>8');
    t.eq(await t.view(), ['r5']);
  });
  test('filter: getState().filters holds the trimmed text of the non-empty filters only', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'name', '  An ');
    await t.api('setFilter', 'city', '  ');
    t.eq((await t.state()).filters, { name: 'An' });
  });
  test('filter: setFilter writes the text into the filter input', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'city', 'Rome');
    t.eq(await t.value('filter', 'city'), 'Rome');
  });
  test('filter: clearFilters empties every filter and input', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'city', 'rome');
    await t.api('setFilter', 'age', '>8');
    await t.api('clearFilters');
    t.eq([await t.value('filter', 'city'), await t.value('filter', 'age')], ['', '']);
    t.eq((await t.state()).filters, {});
    t.eq(await t.view(), ALL);
  });
  test('filter: a filtered view keeps the sort order', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'age', 'descending');
    await t.api('setFilter', 'city', 'lima');
    t.eq(await t.view(), ['r6', 'r2']);
    t.eq((await t.state()).sort, { col: 'age', dir: 'descending' });
  });
  test('filter: hidden rows stay selected and come back selected', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'name');
    await t.press('Space');
    await t.api('setFilter', 'city', 'rome');
    t.eq((await t.state()).selected, ['r2']);
    await t.api('clearFilters');
    t.eq(await t.attr('#host [data-row-id="r2"]', 'aria-selected'), 'true');
  });
  test('filter: without a filter row, setFilter still filters', async (t) => {
    await t.mount(opts({ filterRow: false }));
    await t.api('setFilter', 'city', 'bern');
    t.eq(await t.ids(), ['r7']);
    t.eq(await t.attr('#host [role="grid"]', 'aria-rowcount'), '2');
  });
  test('filter: the counts of getState follow the view (viewCount) and the rows (totalCount)', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'active', 'yes');
    const s = await t.state();
    t.eq([s.viewCount, s.totalCount], [4, 8]);
  });
  test('filter: the view follows an edit: a row whose new value fails the filter leaves it', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'name', 'an');
    await t.at('r2', 'name');
    await t.press('Enter');
    await t.retype('Don');
    await t.press('Enter');
    t.eq(await t.view(), ['r1']);
    t.eq(await t.field('r2', 'name'), 'Don');
  });

  // ---- filterrow (SPEC 10.4) ----
  test('filterrow: Enter on a filter cell moves the focus into its input', async (t) => {
    await t.mount(opts());
    await t.at('filter', 'city');
    await t.press('Enter');
    await t.focusIs('filter', 'city', 'input');
  });
  test('filterrow: F2 on a filter cell moves the focus into its input', async (t) => {
    await t.mount(opts());
    await t.at('filter', 'age');
    await t.press('F2');
    await t.focusIs('filter', 'age', 'input');
  });
  test('filterrow: Enter in the input moves the focus back to the filter cell and keeps the filter', async (t) => {
    await t.mount(opts());
    await t.at('filter', 'city');
    await t.press('Enter');
    await t.type('rome');
    await t.press('Enter');
    await t.focusIs('filter', 'city');
    t.eq(await t.view(), ['r5', 'r8']);
    t.eq(await t.value('filter', 'city'), 'rome');
  });
  test('filterrow: Escape in a non-empty input empties it, applies the empty filter and stays in the input', async (t) => {
    await t.mount(opts());
    await t.at('filter', 'city');
    await t.press('Enter');
    await t.type('rome');
    await t.press('Escape');
    await t.focusIs('filter', 'city', 'input');
    t.eq(await t.value('filter', 'city'), '');
    t.eq(await t.view(), ALL);
    t.eq((await t.state()).filters, {});
  });
  test('filterrow: Escape in an empty input moves the focus back to the filter cell', async (t) => {
    await t.mount(opts());
    await t.at('filter', 'city');
    await t.press('Enter', 'Escape');
    await t.focusIs('filter', 'city');
  });
  test('filterrow: arrow keys in the input do not move the active cell', async (t) => {
    await t.mount(opts());
    await t.at('filter', 'city');
    await t.press('Enter');
    await t.type('o');
    await t.press('ArrowDown', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'Home', 'End', 'PageDown');
    await t.focusIs('filter', 'city', 'input');
    t.eq(await t.active(), ['filter', 'city']);
  });
  test('filterrow: Space types a space in the input', async (t) => {
    await t.mount(opts());
    await t.at('filter', 'name');
    await t.press('Enter');
    await t.type('a b');
    t.eq(await t.value('filter', 'name'), 'a b');
    t.eq((await t.state()).filters, { name: 'a b' });
  });
  test('filterrow: Ctrl+A in the input selects no row', async (t) => {
    await t.mount(opts());
    await t.at('filter', 'name');
    await t.press('Enter');
    await t.type('a');
    await t.press('Control+a');
    t.eq((await t.state()).selected, []);
    t.eq(await t.prevented(), false);
  });
  test('filterrow: Delete in the input deletes no row', async (t) => {
    await t.mount(opts({ deletable: true }));
    await t.at('filter', 'name');
    await t.press('Enter');
    await t.type('a');
    await t.press('Home', 'Delete');
    t.eq((await t.state()).totalCount, 8);
    t.eq(await t.value('filter', 'name'), '');
  });
  test('filterrow: the focus stays in the input when the view becomes empty', async (t) => {
    await t.mount(opts());
    await t.at('filter', 'name');
    await t.press('Enter');
    await t.type('qq');
    await t.focusIs('filter', 'name', 'input');
    t.eq(await t.count('#host [data-row="empty"]'), 1);
    await t.press('Backspace', 'Backspace');
    await t.focusIs('filter', 'name', 'input');
    t.eq((await t.state()).viewCount, 8);
  });
  test('filterrow: Space and letters on a filter cell (not its input) are no-ops', async (t) => {
    await t.mount(opts());
    await t.at('filter', 'name');
    await t.press('Space', 'a');
    await t.focusIs('filter', 'name');
    t.eq(await t.value('filter', 'name'), '');
    t.eq((await t.state()).selected, []);
  });
  test('filterrow: after Enter returned the focus to the cell, ArrowDown goes to the first row of the filtered view', async (t) => {
    await t.mount(opts());
    await t.at('filter', 'city');
    await t.press('Enter');
    await t.type('lima');
    await t.press('Enter', 'ArrowDown');
    await t.focusIs('r2', 'city');
    await t.press('ArrowDown');
    await t.focusIs('r6', 'city');
  });
  test('filterrow: typing keeps a windowed grid consistent: rows, aria-rowcount and focus', async (t) => {
    await t.mount(bigOpts());
    await t.at('filter', 'name');
    await t.press('Enter');
    await t.type('person 1');
    await t.focusIs('filter', 'name', 'input');
    t.eq(await t.attr('#host [role="grid"]', 'aria-rowcount'), '102');
    const rows = await t.rows();
    t.eq(rows.length, 30);
    t.ok(rows.every((r) => r.id >= 'k100' && r.id <= 'k199'), 'only rows of the view are in the DOM');
  });

  // ---- vanish (SPEC 11) ----
  test('vanish: the active cell moves to the first later row of the old view that is still in the view', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'age');
    await t.api('setFilter', 'city', 'o');
    await t.focusIs('r3', 'age');
    t.eq(await t.active(), ['r3', 'age']);
  });
  test('vanish: later rows that are hidden too are passed over (r2 to r5)', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'name');
    await t.api('setFilter', 'city', 'rome');
    await t.focusIs('r5', 'name');
  });
  test('vanish: with no later row left, the last row of the new view', async (t) => {
    await t.mount(opts());
    await t.at('r8', 'city');
    await t.api('setFilter', 'city', 'lima');
    await t.focusIs('r6', 'city');
  });
  test('vanish: when the view becomes empty, the filter cell of the same column', async (t) => {
    await t.mount(opts());
    await t.at('r3', 'joined');
    await t.api('setFilter', 'name', 'qqq');
    await t.focusIs('filter', 'joined');
    t.eq(await t.tab0(), [{ role: 'gridcell', row: 'filter', col: 'joined' }]);
  });
  test('vanish: when the view becomes empty and there is no filter row, the header cell of the column', async (t) => {
    await t.mount(opts({ filterRow: false }));
    await t.at('r3', 'joined');
    await t.api('setFilter', 'name', 'qqq');
    await t.focusIs('header', 'joined');
  });
  test('vanish: an API call made with the focus outside the grid moves the active cell, not the focus', async (t) => {
    await t.mount(opts());
    await t.api('setActive', { id: 'r2' }, 'age');
    await t.page.focus('#before');
    await t.api('setFilter', 'city', 'o');
    t.eq(await t.focus(), { where: 'before' });
    t.eq(await t.active(), ['r3', 'age']);
    t.eq(await t.tab0(), [{ role: 'gridcell', row: 'r3', col: 'age' }]);
  });
  test('vanish: "after it" is measured in the old view order when the view is sorted', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'age', 'ascending');
    await t.at('r2', 'name');
    await t.api('setFilter', 'city', 'o');
    await t.focusIs('r1', 'name');
  });
  test('vanish: an active row that passes the filter stays active and focused', async (t) => {
    await t.mount(opts());
    await t.at('r5', 'city');
    await t.api('setFilter', 'city', 'rome');
    await t.focusIs('r5', 'city');
    t.eq(await t.attr('#host [data-row-id="r5"]', 'aria-rowindex'), '3');
  });
  test('vanish: clearing the filter afterwards leaves the active cell where it went', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'age');
    await t.api('setFilter', 'city', 'o');
    await t.api('clearFilters');
    await t.focusIs('r3', 'age');
  });
  test('vanish: deleteRow on the active row moves to the next row; on the last row, to the new last row', async (t) => {
    await t.mount(opts());
    await t.at('r4', 'city');
    await t.api('deleteRow', 'r4');
    await t.focusIs('r5', 'city');
    await t.at('r8', 'city');
    await t.api('deleteRow', 'r8');
    await t.focusIs('r7', 'city');
  });
  test('vanish: setRows that drops the active row moves to the first later old-view row that remains', async (t) => {
    await t.mount(opts());
    await t.at('r3', 'age');
    await t.api('setRows', [ROWS[5], ROWS[4], ROWS[0], ROWS[1]]);
    await t.focusIs('r5', 'age');
  });
  test('vanish: in a windowed grid the target row is brought into the DOM and focused', async (t) => {
    await t.mount(bigOpts());
    await t.at('k003', 'city');
    await t.api('setFilter', 'name', 'person 1');
    await t.focusIs('k100', 'city');
    t.eq(await t.attr('#host [data-row-id="k100"]', 'aria-rowindex'), '3');
    await t.at('k150', 'city');
    await t.api('setFilter', 'name', 'person 0');
    await t.focusIs('k099', 'city');
    t.eq(await t.attr('#host [data-row-id="k099"]', 'aria-rowindex'), '101');
  });
};
