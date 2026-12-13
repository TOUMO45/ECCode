'use strict';
const { COLS, KEYS, ROWS, ALL, bigIds, opts, bigOpts } = require('./data.js');

module.exports = (test) => {
  // ---- roles (SPEC 3) ----
  test('roles: the grid element has role grid and the aria-label of the label option', async (t) => {
    await t.mount(opts());
    t.eq(await t.count('#host [role="grid"]'), 1);
    t.eq(await t.attr('#host [role="grid"]', 'aria-label'), 'People');
  });
  test('roles: the default aria-label is "Data grid"', async (t) => {
    await t.mount({ columns: COLS, rows: ROWS });
    t.eq(await t.attr('#host [role="grid"]', 'aria-label'), 'Data grid');
  });
  test('roles: the grid and the live region are children of the container, the live region outside the grid', async (t) => {
    await t.mount(opts());
    t.eq(await t.count('#host > [role="grid"]'), 1);
    t.eq(await t.count('#host > [data-grid-live]'), 1);
    t.eq(await t.count('#host [role="grid"] [data-grid-live]'), 0);
  });
  test('roles: the header row holds one columnheader per column, in order, with data-col and the label as text', async (t) => {
    await t.mount(opts());
    const cells = await t.page.evaluate(() => [...document.querySelectorAll('#host [role=row][data-row=header] [role=columnheader]')].map((c) => [c.getAttribute('data-col'), c.textContent]));
    t.eq(cells, COLS.map((c) => [c.key, c.label]));
  });
  test('roles: sortable headers have aria-sort="none", an unsortable header has no aria-sort', async (t) => {
    await t.mount(opts());
    for (const c of COLS) t.eq(await t.attr(t.sel('header', c.key), 'aria-sort'), c.sortable === false ? null : 'none', c.key);
  });
  test('roles: each filter cell is a gridcell holding one text input labelled "Filter <label>"', async (t) => {
    await t.mount(opts());
    const cells = await t.page.evaluate(() =>
      [...document.querySelectorAll('#host [role=row][data-row=filter] [role=gridcell]')].map((c) => {
        const inputs = c.querySelectorAll('input');
        return [c.getAttribute('data-col'), inputs.length, inputs[0] && inputs[0].type, inputs[0] && inputs[0].getAttribute('aria-label')];
      }),
    );
    t.eq(cells, COLS.map((c) => [c.key, 1, 'text', `Filter ${c.label}`]));
  });
  test('roles: with filterRow false there is no filter row and no filter input', async (t) => {
    await t.mount(opts({ filterRow: false }));
    t.eq(await t.count('#host [data-row="filter"]'), 0);
    t.eq(await t.count('#host input'), 0);
  });
  test('roles: data rows carry data-row-id in the original order; cells are gridcells in column order', async (t) => {
    await t.mount(opts());
    const rows = await t.rows();
    t.eq(rows.map((r) => r.id), ALL);
    t.eq(rows[2].cells.map((c) => c.col), KEYS);
    t.eq(rows[2].cells.slice(1).map((c) => c.role), ['gridcell', 'gridcell', 'gridcell', 'gridcell', 'gridcell']);
  });
  test('roles: data cells of a rowHeader column have role rowheader', async (t) => {
    await t.mount(opts());
    const rows = await t.rows();
    t.eq(rows.map((r) => r.cells[0].role), ALL.map(() => 'rowheader'));
  });
  test('roles: aria-multiselectable is "true" in multiple mode and absent in single and none modes', async (t) => {
    await t.mount(opts());
    t.eq(await t.attr('#host [role="grid"]', 'aria-multiselectable'), 'true');
    await t.mount(opts({ selection: 'single' }));
    t.eq(await t.attr('#host [role="grid"]', 'aria-multiselectable'), null);
    await t.mount(opts({ selection: 'none' }), 'host2');
    t.eq(await t.attr('#host2 [role="grid"]', 'aria-multiselectable'), null);
  });
  test('roles: the grid element always has dir, "ltr" by default', async (t) => {
    await t.mount(opts());
    t.eq(await t.attr('#host [role="grid"]', 'dir'), 'ltr');
  });
  test('roles: rows have aria-selected="false" unless disabled; a disabled row has aria-disabled and no aria-selected', async (t) => {
    await t.mount(opts());
    const rows = await t.rows();
    t.eq(rows.map((r) => r.selected), ['false', 'false', 'false', 'false', 'false', 'false', null, 'false']);
    t.eq(rows.map((r) => r.disabled), [null, null, null, null, null, null, 'true', null]);
  });
  test('roles: with selection "none" no row has aria-selected', async (t) => {
    await t.mount(opts({ selection: 'none' }));
    t.eq((await t.rows()).map((r) => r.selected), ALL.map(() => null));
  });
  test('roles: aria-readonly="true" on cells of columns that are not editable, absent on editable ones', async (t) => {
    await t.mount(opts());
    const r1 = (await t.rows())[0];
    t.eq(r1.cells.map((c) => c.readonly), [null, null, null, null, 'true', null]);
  });
  test('roles: every cell of a disabled row has aria-readonly="true"', async (t) => {
    await t.mount(opts());
    const r7 = (await t.rows())[6];
    t.eq(r7.cells.map((c) => c.readonly), KEYS.map(() => 'true'));
  });

  // ---- counts (SPEC 3.3-3.5) ----
  test('counts: aria-rowcount is header rows + view rows, aria-colcount the number of columns', async (t) => {
    await t.mount(opts());
    t.eq(await t.attr('#host [role="grid"]', 'aria-rowcount'), '10');
    t.eq(await t.attr('#host [role="grid"]', 'aria-colcount'), '6');
  });
  test('counts: aria-rowindex is 1 on the header row, 2 on the filter row, 3.. on data rows', async (t) => {
    await t.mount(opts());
    t.eq(await t.attr('#host [data-row="header"]', 'aria-rowindex'), '1');
    t.eq(await t.attr('#host [data-row="filter"]', 'aria-rowindex'), '2');
    t.eq((await t.rows()).map((r) => r.rowindex), ['3', '4', '5', '6', '7', '8', '9', '10']);
  });
  test('counts: without a filter row data rows start at aria-rowindex 2 and aria-rowcount is 1 + N', async (t) => {
    await t.mount(opts({ filterRow: false }));
    t.eq((await t.rows()).map((r) => r.rowindex), ['2', '3', '4', '5', '6', '7', '8', '9']);
    t.eq(await t.attr('#host [role="grid"]', 'aria-rowcount'), '9');
  });
  test('counts: aria-colindex counts from 1 on header, filter and data cells', async (t) => {
    await t.mount(opts());
    const idx = await t.page.evaluate(() => ['header', 'filter'].map((r) => [...document.querySelectorAll(`#host [data-row=${r}] [role][data-col]`)].map((c) => c.getAttribute('aria-colindex'))));
    t.eq(idx, [['1', '2', '3', '4', '5', '6'], ['1', '2', '3', '4', '5', '6']]);
    t.eq((await t.rows())[4].cells.map((c) => c.colindex), ['1', '2', '3', '4', '5', '6']);
  });
  test('counts: aria-rowcount follows the filtered view', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'city', 'rome');
    t.eq(await t.attr('#host [role="grid"]', 'aria-rowcount'), '4');
    t.eq((await t.rows()).map((r) => [r.id, r.rowindex]), [['r5', '3'], ['r8', '4']]);
  });
  test('counts: aria-rowindex follows the sorted view', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'age', 'ascending');
    const rows = await t.rows();
    t.eq(rows.map((r) => r.rowindex), ['3', '4', '5', '6', '7', '8', '9', '10']);
    t.eq(rows[0].id, 'r8');
  });
  test('counts: aria-rowcount is updated after deleteRow and setRows', async (t) => {
    await t.mount(opts());
    await t.api('deleteRow', 'r3');
    t.eq(await t.attr('#host [role="grid"]', 'aria-rowcount'), '9');
    await t.api('setRows', ROWS.slice(0, 3));
    t.eq(await t.attr('#host [role="grid"]', 'aria-rowcount'), '5');
  });

  // ---- text (SPEC 1.5, 2) ----
  test('text: display text of numbers, booleans, dates and empty values', async (t) => {
    await t.mount(opts());
    const rows = await t.rows();
    t.eq(rows[0].cells.map((c) => c.text), ['Hannah', '34', '2024-03-15', 'Yes', 'Oslo', 'first']);
    t.eq(rows[1].cells[3].text, 'No');
    t.eq([rows[3].cells[1].text, rows[4].cells[2].text, rows[5].cells[3].text, rows[3].cells[4].text], ['', '', '', '']);
  });
  test('text: 0 and false are values, not empty: shown as "0" and "No"', async (t) => {
    await t.mount(opts({ rows: [{ id: 'a', name: 'A', age: 0, active: false }, { id: 'b', name: 'B', age: -1.5 }] }));
    const rows = await t.rows();
    t.eq([rows[0].cells[1].text, rows[0].cells[3].text, rows[1].cells[1].text, rows[1].cells[3].text], ['0', 'No', '-1.5', '']);
  });
  test('text: a value with markup is shown as text and creates no element', async (t) => {
    await t.mount(opts({ rows: [{ id: 'a', name: '<b>x</b>', city: '<img src=x onerror="window.__hit=1">' }] }));
    t.eq(await t.cellText('a', 'name'), '<b>x</b>');
    t.eq(await t.count('#host [data-row-id="a"] b, #host [data-row-id="a"] img'), 0);
  });
  test('text: a label with markup is shown as text, in the header and in the filter aria-label', async (t) => {
    await t.mount({ columns: [{ key: 'a', label: '<i>A&B</i>' }], rows: [{ id: '1', a: 'x' }] });
    t.eq(await t.text(t.sel('header', 'a')), '<i>A&B</i>');
    t.eq(await t.count('#host i'), 0);
    t.eq(await t.attr(t.input('filter', 'a'), 'aria-label'), 'Filter <i>A&B</i>');
  });
  test('text: a missing property is an empty value', async (t) => {
    await t.mount(opts({ rows: [{ id: 'a', name: 'A' }] }));
    t.eq((await t.rows())[0].cells.map((c) => c.text), ['A', '', '', '', '', '']);
  });

  // ---- virtual (SPEC 5) ----
  test('virtual: after mount the DOM holds the first 30 of 200 rows, with their view aria-rowindex', async (t) => {
    await t.mount(bigOpts());
    const rows = await t.rows();
    t.eq(rows.map((r) => r.id), bigIds().slice(0, 30));
    t.eq([rows[0].rowindex, rows[29].rowindex], ['3', '32']);
  });
  test('virtual: aria-rowcount counts the whole view, not the DOM rows', async (t) => {
    await t.mount(bigOpts());
    t.eq(await t.attr('#host [role="grid"]', 'aria-rowcount'), '202');
  });
  test('virtual: Ctrl+End focuses the last row (aria-rowindex 202) and the DOM holds at most 30 rows', async (t) => {
    await t.mount(bigOpts());
    await t.at('k001', 'name');
    await t.press('Control+End');
    await t.focusIs('k200', 'note');
    const rows = await t.rows();
    t.ok(rows.length <= 30 && rows.length >= 1, `${rows.length} rows in the DOM`);
    t.eq(rows[rows.length - 1].rowindex, '202');
  });
  test('virtual: the DOM rows are a contiguous run of the view, in view order', async (t) => {
    await t.mount(bigOpts());
    await t.at('k001', 'age');
    await t.times('PageDown', 7);
    const rows = await t.rows();
    const first = Number(rows[0].rowindex);
    t.eq(rows.map((r) => Number(r.rowindex)), rows.map((_, i) => first + i));
    t.eq(rows.map((r) => r.id), bigIds().slice(first - 3, first - 3 + rows.length));
    t.ok(rows.some((r) => r.id === 'k071'), 'the active row is in the DOM');
  });
  test('virtual: the focus is kept on the active cell while the window moves', async (t) => {
    await t.mount(bigOpts());
    await t.at('k001', 'city');
    await t.times('PageDown', 5);
    await t.focusIs('k051', 'city');
    t.eq(await t.attr(t.sel('k051', 'city'), 'tabindex'), '0');
    t.eq(await t.attr('#host [data-row-id="k051"]', 'aria-rowindex'), '53');
  });
  test('virtual: windowSize 10 keeps at most 10 data rows while moving down row by row', async (t) => {
    await t.mount(bigOpts({ windowSize: 10 }));
    t.eq((await t.rows()).length, 10);
    await t.at('k001', 'name');
    for (let i = 0; i < 15; i++) {
      await t.press('ArrowDown');
      t.ok((await t.count('#host [data-row="data"]')) <= 10, 'more than 10 rows');
    }
    await t.focusIs('k016', 'name');
  });
  test('virtual: when N is at most W every view row is in the DOM', async (t) => {
    await t.mount(bigOpts());
    await t.api('setFilter', 'name', 'person 19');
    t.eq(await t.ids(), ['k190', 'k191', 'k192', 'k193', 'k194', 'k195', 'k196', 'k197', 'k198', 'k199']);
    await t.mount(opts({ windowSize: 8 }), 'host2');
    t.eq((await t.rows('host2')).map((r) => r.id), ALL);
  });
  test('virtual: the window moves back: Ctrl+End then Ctrl+Home', async (t) => {
    await t.mount(bigOpts());
    await t.at('k003', 'age');
    await t.press('Control+End', 'Control+Home');
    await t.focusIs('k001', 'name');
    t.eq((await t.rows())[0].rowindex, '3');
  });
  test('virtual: PageUp from the end moves the window up with the focus', async (t) => {
    await t.mount(bigOpts());
    await t.at('k001', 'age');
    await t.press('Control+End');
    await t.times('PageUp', 4);
    await t.focusIs('k160', 'note');
    t.ok((await t.rows()).length <= 30);
  });
  test('virtual: the header and filter rows stay in the DOM whatever the window', async (t) => {
    await t.mount(bigOpts());
    await t.at('k001', 'age');
    await t.press('Control+End');
    t.eq(await t.count('#host [data-row="header"]'), 1);
    t.eq(await t.count('#host [data-row="filter"]'), 1);
    t.eq(await t.count('#host [data-row="filter"] input'), 6);
  });
  test('virtual: setActive on a row outside the window brings it into the DOM', async (t) => {
    await t.mount(bigOpts());
    await t.api('setActive', { id: 'k150' }, 'city');
    t.eq(await t.tab0(), [{ role: 'gridcell', row: 'k150', col: 'city' }]);
    t.eq(await t.attr('#host [data-row-id="k150"]', 'aria-rowindex'), '152');
    t.ok((await t.rows()).length <= 30);
  });

  // ---- tabindex (SPEC 6) ----
  test('tabindex: after mount the active cell is the first header cell, the only element with tabindex 0', async (t) => {
    await t.mount(opts());
    t.eq(await t.tab0(), [{ role: 'columnheader', row: 'header', col: 'name' }]);
    t.eq((await t.state()).active, { kind: 'header', id: null, col: 'name' });
  });
  test('tabindex: every other cell and every filter input has tabindex -1', async (t) => {
    await t.mount(opts());
    const cells = 6 + 6 + 48;
    t.eq(await t.count('#host [role=row] [role][data-col][tabindex="-1"]'), cells - 1);
    t.eq(await t.count('#host [data-row=filter] input[tabindex="-1"]'), 6);
  });
  test('tabindex: mounting does not move the focus', async (t) => {
    await t.page.focus('#before');
    await t.mount(opts());
    t.eq(await t.focus(), { where: 'before' });
  });
  test('tabindex: tabindex 0 follows the active cell on arrow keys', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'age');
    await t.press('ArrowRight', 'ArrowDown');
    t.eq(await t.tab0(), [{ role: 'gridcell', row: 'r3', col: 'joined' }]);
  });
  test('tabindex: exactly one tabindex 0 after a sort and a filter redraw the rows', async (t) => {
    await t.mount(opts());
    await t.at('r5', 'city');
    await t.api('sort', 'name', 'descending');
    await t.api('setFilter', 'city', 'rome');
    t.eq(await t.tab0(), [{ role: 'gridcell', row: 'r5', col: 'city' }]);
  });
  test('tabindex: while editing, the cell keeps tabindex 0 and the editor has tabindex -1', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'age');
    await t.press('Enter');
    t.eq(await t.tab0(), [{ role: 'gridcell', row: 'r2', col: 'age' }]);
    t.eq(await t.attr(t.input('r2', 'age'), 'tabindex'), '-1');
  });
  test('tabindex: exactly one tabindex 0 after the window moved', async (t) => {
    await t.mount(bigOpts());
    await t.at('k002', 'age');
    await t.press('Control+End');
    await t.times('ArrowUp', 3);
    t.eq(await t.tab0(), [{ role: 'gridcell', row: 'k197', col: 'note' }]);
  });
  test('tabindex: a cell that receives focus by script becomes the active cell', async (t) => {
    await t.mount(opts());
    await t.page.evaluate((s) => document.querySelector(s).focus(), t.sel('r4', 'city'));
    t.eq(await t.active(), ['r4', 'city']);
    t.eq(await t.tab0(), [{ role: 'gridcell', row: 'r4', col: 'city' }]);
  });

  // ---- empty (SPEC 3.8) ----
  test('empty: a grid without rows shows the empty row "No rows" with aria-colspan', async (t) => {
    await t.mount(opts({ rows: [] }));
    t.eq(await t.count('#host [role="row"][data-row="empty"]'), 1);
    t.eq(await t.count('#host [data-row="empty"] [role="gridcell"]'), 1);
    t.eq(await t.text('#host [data-row="empty"] [role="gridcell"]'), 'No rows');
    t.eq(await t.attr('#host [data-row="empty"] [role="gridcell"]', 'aria-colspan'), '6');
    t.eq(await t.attr('#host [role="grid"]', 'aria-rowcount'), '2');
  });
  test('empty: the rows option may be omitted', async (t) => {
    await t.mount({ columns: COLS });
    t.eq(await t.text('#host [data-row="empty"] [role="gridcell"]'), 'No rows');
    t.eq((await t.state()).totalCount, 0);
  });
  test('empty: when filters hide every row the text is "No matching rows"', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'name', 'qqq');
    t.eq(await t.text('#host [data-row="empty"] [role="gridcell"]'), 'No matching rows');
    t.eq(await t.count('#host [data-row="data"]'), 0);
    t.eq(await t.attr('#host [role="grid"]', 'aria-rowcount'), '2');
  });
  test('empty: the empty row has no aria-rowindex and its cell no tabindex', async (t) => {
    await t.mount(opts({ rows: [] }));
    t.eq(await t.attr('#host [data-row="empty"]', 'aria-rowindex'), null);
    t.eq(await t.attr('#host [data-row="empty"] [role="gridcell"]', 'tabindex'), null);
  });
  test('empty: keys skip the empty row: ArrowDown on the filter row and PageDown are no-ops', async (t) => {
    await t.mount(opts({ rows: [] }));
    await t.at('filter', 'age');
    await t.press('ArrowDown', 'PageDown', 'Control+End');
    await t.focusIs('filter', 'age');
  });
  test('empty: the empty row goes away when rows are in the view again', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'name', 'qqq');
    await t.api('clearFilters');
    t.eq(await t.count('#host [data-row="empty"]'), 0);
    t.eq(await t.ids(), ALL);
    await t.mount(opts({ rows: [] }), 'host2');
    await t.api2('setRows', ROWS.slice(0, 2));
    t.eq(await t.count('#host2 [data-row="empty"]'), 0);
    t.eq((await t.rows('host2')).map((r) => r.id), ['r1', 'r2']);
  });
};
