'use strict';
const { COLS, ROWS, ALL, big, opts, bigOpts } = require('./data.js');

/** The error state of the editor in a cell: [aria-invalid, text of the described-by element, number of error elements]. */
const errorOf = (t, row, col) =>
  t.page.evaluate((s) => {
    const cell = document.querySelector(s);
    const input = cell.querySelector('input');
    if (!input) return 'no editor';
    const id = input.getAttribute('aria-describedby');
    const el = id ? document.getElementById(id) : null;
    return [input.getAttribute('aria-invalid'), el && cell.contains(el) && el.hasAttribute('data-grid-error') ? el.textContent : null, cell.querySelectorAll('[data-grid-error]').length, id];
  }, t.sel(row, col));
const start = async (t, row, col, text, key = 'Enter') => {
  await t.at(row, col);
  await t.press('Enter');
  await t.focusIs(row, col, 'input');
  await t.retype(text);
  if (key) await t.press(key);
};

module.exports = (test) => {
  // ---- edit (SPEC 13.1-13.5) ----
  test('edit: Enter on an editable cell opens the editor: a focused text input with the value and the column label', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'name');
    await t.press('Enter');
    await t.focusIs('r1', 'name', 'input');
    t.eq(await t.value('r1', 'name'), 'Hannah');
    t.eq(await t.attr(t.input('r1', 'name'), 'aria-label'), 'Name');
    t.eq(await t.page.evaluate((s) => document.querySelector(s).type, t.input('r1', 'name')), 'text');
    t.eq((await t.state()).editing, { id: 'r1', col: 'name' });
  });
  test('edit: F2 opens the editor', async (t) => {
    await t.mount(opts());
    await t.at('r3', 'note');
    await t.press('F2');
    await t.focusIs('r3', 'note', 'input');
    t.eq(await t.value('r3', 'note'), 'x');
  });
  test('edit: all the text of the editor is selected when it opens', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'name');
    await t.press('Enter');
    t.eq(await t.page.evaluate(() => [document.activeElement.selectionStart, document.activeElement.selectionEnd]), [0, 6]);
  });
  test('edit: the editor of a number shows String(value); of an empty value, an empty text', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'age');
    await t.press('Enter');
    t.eq(await t.value('r1', 'age'), '34');
    await t.press('Escape');
    await t.at('r4', 'age');
    await t.press('Enter');
    t.eq(await t.value('r4', 'age'), '');
  });
  test('edit: Escape cancels: value and text restored, focus on the cell, nothing announced', async (t) => {
    await t.mount(opts());
    await start(t, 'r1', 'name', 'Changed', 'Escape');
    await t.focusIs('r1', 'name');
    t.eq(await t.cellText('r1', 'name'), 'Hannah');
    t.eq(await t.field('r1', 'name'), 'Hannah');
    t.eq((await t.state()).editing, null);
    t.eq(await t.count('#host [data-row="data"] input'), 0);
    t.eq(await t.live(), '');
  });
  test('edit: Enter and F2 on a cell of a column that is not editable open nothing', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'city');
    await t.press('Enter', 'F2');
    t.eq(await t.count('#host [data-row="data"] input'), 0);
    await t.focusIs('r1', 'city');
  });
  test('edit: Enter commits: the value is stored and shown', async (t) => {
    await t.mount(opts());
    await start(t, 'r1', 'name', 'Zoe');
    t.eq(await t.field('r1', 'name'), 'Zoe');
    t.eq(await t.cellText('r1', 'name'), 'Zoe');
    t.eq((await t.state()).editing, null);
    t.eq(await t.count('#host [data-row="data"] input'), 0);
  });
  test('edit: Enter moves the active cell to the row below, focused', async (t) => {
    await t.mount(opts());
    await start(t, 'r1', 'name', 'Zoe');
    await t.focusIs('r2', 'name');
    t.eq(await t.active(), ['r2', 'name']);
  });
  test('edit: Enter on the last row stays on the cell', async (t) => {
    await t.mount(opts());
    await start(t, 'r8', 'note', 'end');
    await t.focusIs('r8', 'note');
    t.eq(await t.cellText('r8', 'note'), 'end');
  });
  test('edit: Tab commits and moves to the next column; the focus stays in the grid', async (t) => {
    await t.mount(opts());
    await start(t, 'r1', 'name', 'Zoe', 'Tab');
    await t.focusIs('r1', 'age');
    t.eq(await t.field('r1', 'name'), 'Zoe');
  });
  test('edit: Shift+Tab commits and moves to the previous column, editable or not', async (t) => {
    await t.mount(opts());
    await start(t, 'r1', 'note', 'n', 'Shift+Tab');
    await t.focusIs('r1', 'city');
    t.eq(await t.field('r1', 'note'), 'n');
  });
  test('edit: Tab on the last column and Shift+Tab on the first commit and stay', async (t) => {
    await t.mount(opts());
    await start(t, 'r2', 'note', 'n', 'Tab');
    await t.focusIs('r2', 'note');
    t.eq(await t.cellText('r2', 'note'), 'n');
    await start(t, 'r2', 'name', 'Dana', 'Shift+Tab');
    await t.focusIs('r2', 'name');
    t.eq(await t.cellText('r2', 'name'), 'Dana');
  });
  test('edit: arrows, Home, End and PageDown in the editor do not navigate', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'name');
    await t.press('Enter', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageDown');
    await t.focusIs('r2', 'name', 'input');
    t.eq((await t.state()).editing, { id: 'r2', col: 'name' });
  });
  test('edit: Space in the editor types a space and selects no row', async (t) => {
    await t.mount(opts());
    await start(t, 'r2', 'note', 'a b');
    t.eq(await t.field('r2', 'note'), 'a b');
    t.eq((await t.state()).selected, []);
  });
  test('edit: Delete and Ctrl+A in the editor delete no row and select no row', async (t) => {
    await t.mount(opts({ deletable: true }));
    await t.at('r2', 'name');
    await t.press('Enter', 'Control+a', 'Delete');
    const s = await t.state();
    t.eq([s.totalCount, s.selected], [8, []]);
    t.eq(await t.value('r2', 'name'), '');
  });
  test('edit: the stored string is the trimmed text', async (t) => {
    await t.mount(opts());
    await start(t, 'r1', 'name', '  Hanna  ');
    t.eq(await t.field('r1', 'name'), 'Hanna');
    t.eq(await t.cellText('r1', 'name'), 'Hanna');
  });
  test('edit: a number is stored as a number (" 42 " is 42)', async (t) => {
    await t.mount(opts());
    await start(t, 'r1', 'age', ' 42 ');
    t.eq(await t.field('r1', 'age'), 42);
    t.eq(await t.cellText('r1', 'age'), '42');
  });
  test('edit: an empty text in a number or date column stores null', async (t) => {
    await t.mount(opts());
    await start(t, 'r1', 'age', '');
    t.eq(await t.field('r1', 'age'), null);
    t.eq(await t.cellText('r1', 'age'), '');
    await start(t, 'r3', 'joined', '  ');
    t.eq(await t.field('r3', 'joined'), null);
  });
  test('edit: a valid date is stored as its text', async (t) => {
    await t.mount(opts());
    await start(t, 'r5', 'joined', '2024-02-29');
    t.eq(await t.field('r5', 'joined'), '2024-02-29');
    t.eq(await t.cellText('r5', 'joined'), '2024-02-29');
  });
  test('edit: the row keeps its other attributes after a commit redraws it (selection, row index)', async (t) => {
    await t.mount(opts());
    await t.at('r3', 'note');
    await t.press('Space');
    await start(t, 'r3', 'note', 'new', 'Tab');
    const r3 = (await t.rows())[2];
    t.eq([r3.id, r3.selected, r3.rowindex, r3.cells[5].text], ['r3', 'true', '5', 'new']);
  });

  // ---- commit (SPEC 13.6, 13.7) ----
  test('commit: Enter moves below the edited row in the new view (the example of 13.6)', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'age', 'ascending');
    await start(t, 'r8', 'age', '45');
    t.eq(await t.view(), ['r5', 'r2', 'r7', 'r1', 'r3', 'r8', 'r6', 'r4']);
    await t.focusIs('r6', 'age');
  });
  test('commit: Tab stays on the edited row at its new place in the view', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'age', 'ascending');
    await start(t, 'r8', 'age', '45', 'Tab');
    await t.focusIs('r8', 'joined');
    t.eq(await t.attr('#host [data-row-id="r8"]', 'aria-rowindex'), '8');
  });
  test('commit: Enter when the edit makes the row the last of the view stays on it', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'age', 'descending');
    await t.api('setFilter', 'age', '>0');
    await start(t, 'r6', 'age', '1');
    t.eq(await t.view(), ['r3', 'r1', 'r2', 'r7', 'r5', 'r8', 'r6']);
    await t.focusIs('r6', 'age');
  });
  test('commit: an edit that makes the row fail a filter: section 11 applies and there is no further move', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'age', '<10');
    await start(t, 'r5', 'age', '50');
    t.eq(await t.view(), ['r8']);
    await t.focusIs('r8', 'age');
    t.eq(await t.field('r5', 'age'), 50);
  });
  test('commit: with Tab too, a row that leaves the view is handled by section 11 only', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'age', '<10');
    await start(t, 'r8', 'age', '50', 'Tab');
    t.eq(await t.view(), ['r5']);
    await t.focusIs('r5', 'age');
  });
  test('commit: when the edit empties the view, the filter cell of the column gets the focus', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'age', '=9');
    await start(t, 'r5', 'age', '50');
    t.eq(await t.view(), []);
    await t.focusIs('filter', 'age');
  });
  test('commit: Enter goes to the next row of a filtered view', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'city', 'rome');
    await start(t, 'r5', 'note', 'n');
    await t.focusIs('r8', 'note');
  });
  test('commit: edits survive sorting and filtering', async (t) => {
    await t.mount(opts());
    await start(t, 'r1', 'name', 'Zoe');
    await t.api('sort', 'name', 'descending');
    await t.api('setFilter', 'name', 'zo');
    t.eq(await t.view(), ['r1']);
    await t.api('clearFilters');
    await t.api('sort', 'name', 'none');
    t.eq(await t.cellText('r1', 'name'), 'Zoe');
  });
  test('commit: a click on another cell commits a valid edit; the clicked cell is active and focused', async (t) => {
    await t.mount(opts());
    await start(t, 'r1', 'name', 'Zoe', null);
    await t.click('r4', 'city');
    t.eq(await t.field('r1', 'name'), 'Zoe');
    t.eq(await t.cellText('r1', 'name'), 'Zoe');
    await t.focusIs('r4', 'city');
    t.eq((await t.state()).editing, null);
  });
  test('commit: a click elsewhere with an invalid text cancels the edit', async (t) => {
    await t.mount(opts());
    await start(t, 'r1', 'age', 'abc', null);
    await t.click('r4', 'city');
    t.eq(await t.field('r1', 'age'), 34);
    t.eq(await t.cellText('r1', 'age'), '34');
    t.eq(await t.count('#host [data-row="data"] input'), 0);
    await t.focusIs('r4', 'city');
  });
  test('commit: a click on a sortable header while editing commits, then sorts; the header is active and focused', async (t) => {
    await t.mount(opts());
    await start(t, 'r8', 'age', '45', null);
    await t.click('header', 'age');
    t.eq(await t.field('r8', 'age'), 45);
    t.eq((await t.state()).sort, { col: 'age', dir: 'ascending' });
    t.eq(await t.view(), ['r5', 'r2', 'r7', 'r1', 'r3', 'r8', 'r6', 'r4']);
    await t.focusIs('header', 'age');
  });
  test('commit: when the focus leaves the grid by script, a valid edit commits and the active cell does not move', async (t) => {
    await t.mount(opts());
    await start(t, 'r1', 'name', 'Zoe', null);
    await t.page.evaluate(() => document.getElementById('before').focus());
    t.eq(await t.focus(), { where: 'before' });
    t.eq(await t.field('r1', 'name'), 'Zoe');
    t.eq(await t.active(), ['r1', 'name']);
    t.eq(await t.live(), 'Name set to Zoe');
  });
  test('commit: an API call that changes filters during an edit cancels the edit first', async (t) => {
    await t.mount(opts());
    await start(t, 'r1', 'name', 'Zoe', null);
    await t.api('setFilter', 'city', 'oslo');
    t.eq(await t.field('r1', 'name'), 'Hannah');
    t.eq((await t.state()).editing, null);
    t.eq(await t.count('#host [data-row="data"] input'), 0);
    t.eq(await t.cellText('r1', 'name'), 'Hannah');
  });
  test('commit: in a windowed sorted grid, Enter follows the edited row to its far new place', async (t) => {
    await t.mount(bigOpts());
    await t.api('sort', 'age', 'ascending');
    const rows = big();
    const order = () => rows.map((r, i) => [r, i]).sort((a, b) => a[0].age - b[0].age || a[1] - b[1]).map((x) => x[0].id);
    const first = order()[0];
    await start(t, first, 'age', '99');
    rows.find((r) => r.id === first).age = 99;
    const now = order();
    t.eq(await t.view(), now);
    const below = now[now.indexOf(first) + 1];
    await t.focusIs(below, 'age');
    t.eq(await t.attr(`#host [data-row-id="${below}"]`, 'aria-rowindex'), String(now.indexOf(below) + 3));
    t.ok((await t.rows()).length <= 30);
  });

  // ---- validate (SPEC 14) ----
  const invalid = (name, col, text, message, columns = COLS) =>
    test(name, async (t) => {
      await t.mount(opts({ columns }));
      const before = await t.field('r1', col);
      await start(t, 'r1', col, text);
      await t.focusIs('r1', col, 'input');
      const e = await errorOf(t, 'r1', col);
      t.eq(e.slice(0, 3), ['true', message, 1]);
      t.eq(await t.live(), message);
      t.eq(await t.field('r1', col), before);
      t.eq((await t.state()).editing, { id: 'r1', col });
    });
  const valid = (name, col, text, stored, columns = COLS) =>
    test(name, async (t) => {
      await t.mount(opts({ columns }));
      await start(t, 'r1', col, text);
      t.eq((await t.state()).editing, null);
      t.eq(await t.field('r1', col), stored);
    });
  const SCORE = [...COLS, { key: 'score', label: 'Score', type: 'number', editable: true, required: true }, { key: 'due', label: 'Due date', type: 'date', editable: true, required: true }];
  invalid('validate: an empty text in a required column: "<label> is required"', 'name', '   ', 'Name is required');
  invalid('validate: a text that is not a number: "<label> must be a number"', 'age', 'abc', 'Age must be a number');
  invalid('validate: "1e3" is not a number', 'age', '1e3', 'Age must be a number');
  invalid('validate: ".5" is not a number', 'age', '.5', 'Age must be a number');
  invalid('validate: "5." is not a number', 'age', '5.', 'Age must be a number');
  invalid('validate: "+5" is not a number', 'age', '+5', 'Age must be a number');
  invalid('validate: "1,5" is not a number', 'age', '1,5', 'Age must be a number');
  invalid('validate: "0x10" is not a number', 'age', '0x10', 'Age must be a number');
  invalid('validate: below min: "<label> must be at least <min>"', 'age', '-1', 'Age must be at least 0');
  invalid('validate: above max: "<label> must be at most <max>"', 'age', '120.5', 'Age must be at most 120');
  valid('validate: min and max are inclusive (120)', 'age', '120', 120);
  valid('validate: a negative decimal is a number where no min forbids it (-0.5)', 'score', '-0.5', -0.5, SCORE);
  invalid('validate: required is checked before the number format', 'score', '', 'Score is required', SCORE);
  invalid('validate: required applies to date columns', 'due', ' ', 'Due date is required', SCORE);
  invalid('validate: a text that is not YYYY-MM-DD: "<label> must be a date (YYYY-MM-DD)"', 'joined', '2024-1-5', 'Joined must be a date (YYYY-MM-DD)');
  invalid('validate: 29 February of a common year is not a date (2023-02-29)', 'joined', '2023-02-29', 'Joined must be a date (YYYY-MM-DD)');
  invalid('validate: 1900 is not a leap year (1900-02-29)', 'joined', '1900-02-29', 'Joined must be a date (YYYY-MM-DD)');
  invalid('validate: month 13 is not a date', 'joined', '2024-13-01', 'Joined must be a date (YYYY-MM-DD)');
  invalid('validate: 31 April is not a date', 'joined', '2024-04-31', 'Joined must be a date (YYYY-MM-DD)');
  invalid('validate: day 00 is not a date', 'joined', '2024-05-00', 'Joined must be a date (YYYY-MM-DD)');
  valid('validate: 2000 is a leap year (2000-02-29)', 'joined', '2000-02-29', '2000-02-29');
  invalid('validate: a text longer than maxLength: "<label> must be at most <n> characters"', 'name', 'abcdefghijklm', 'Name must be at most 12 characters');
  valid('validate: maxLength counts the trimmed text (12 characters between spaces)', 'name', '  abcdefghijkl  ', 'abcdefghijkl');
  valid('validate: a column that is not required accepts an empty text (string stores "")', 'note', '', '');
  test('validate: the error element is inside the cell, has data-grid-error and an id unique in the document', async (t) => {
    await t.mount(opts());
    await start(t, 'r1', 'age', 'x');
    const e = await errorOf(t, 'r1', 'age');
    t.ok(typeof e[3] === 'string' && e[3].length > 0, 'aria-describedby');
    t.eq(await t.page.evaluate((id) => document.querySelectorAll(`[id="${id}"]`).length, e[3]), 1);
    t.eq(e[1], 'Age must be a number');
  });
  test('validate: the editor keeps the text as typed after a failed commit', async (t) => {
    await t.mount(opts());
    await start(t, 'r1', 'age', ' 12x ');
    t.eq(await t.value('r1', 'age'), ' 12x ');
  });
  test('validate: Tab with an invalid text keeps the editor open and focused', async (t) => {
    await t.mount(opts());
    await start(t, 'r1', 'age', 'x', 'Tab');
    await t.focusIs('r1', 'age', 'input');
    t.eq((await errorOf(t, 'r1', 'age')).slice(0, 2), ['true', 'Age must be a number']);
    await t.press('Shift+Tab');
    await t.focusIs('r1', 'age', 'input');
  });
  test('validate: the next input event removes the error state; the live region keeps its text', async (t) => {
    await t.mount(opts());
    await start(t, 'r1', 'age', 'x');
    await t.type('1');
    t.eq((await errorOf(t, 'r1', 'age')).slice(0, 3), [null, null, 0]);
    t.eq(await t.attr(t.input('r1', 'age'), 'aria-describedby'), null);
    t.eq(await t.live(), 'Age must be a number');
  });
  test('validate: after an error, a corrected text commits', async (t) => {
    await t.mount(opts());
    await start(t, 'r1', 'age', 'x');
    await t.retype('77');
    await t.press('Enter');
    t.eq(await t.field('r1', 'age'), 77);
    await t.focusIs('r2', 'age');
    t.eq(await t.count('#host [data-grid-error]'), 0);
  });
  test('validate: after an error, Escape cancels and restores the value', async (t) => {
    await t.mount(opts());
    await start(t, 'r1', 'age', 'x');
    await t.press('Escape');
    await t.focusIs('r1', 'age');
    t.eq(await t.cellText('r1', 'age'), '34');
    t.eq(await t.count('#host [data-grid-error]'), 0);
  });
  test('validate: a second failed commit shows the new message, with one error element', async (t) => {
    await t.mount(opts());
    await start(t, 'r1', 'age', 'x');
    await t.retype('500');
    await t.press('Enter');
    t.eq((await errorOf(t, 'r1', 'age')).slice(0, 3), ['true', 'Age must be at most 120', 1]);
  });

  // ---- boolean (SPEC 13.2) ----
  test('boolean: Enter toggles a boolean cell without an editor; the active cell does not move', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'active');
    await t.press('Enter');
    t.eq(await t.field('r1', 'active'), false);
    t.eq(await t.cellText('r1', 'active'), 'No');
    t.eq(await t.count('#host [data-row="data"] input'), 0);
    await t.focusIs('r1', 'active');
  });
  test('boolean: F2 toggles too (false to true)', async (t) => {
    await t.mount(opts());
    await t.at('r2', 'active');
    await t.press('F2');
    t.eq(await t.field('r2', 'active'), true);
    t.eq(await t.cellText('r2', 'active'), 'Yes');
  });
  test('boolean: an empty value becomes true', async (t) => {
    await t.mount(opts());
    await t.at('r6', 'active');
    await t.press('Enter');
    t.eq(await t.field('r6', 'active'), true);
  });
  test('boolean: the toggle is announced as "<label> set to <display text>"', async (t) => {
    await t.mount(opts());
    await t.at('r1', 'active');
    await t.press('Enter');
    t.eq(await t.live(), 'Active set to No');
    await t.press('Enter');
    t.eq(await t.live(), 'Active set to Yes');
  });
  test('boolean: a toggle that makes the row fail a filter moves the active cell by section 11', async (t) => {
    await t.mount(opts());
    await t.api('setFilter', 'active', 'y');
    await t.at('r1', 'active');
    await t.press('Enter');
    t.eq(await t.view(), ['r3', 'r5', 'r8']);
    await t.focusIs('r3', 'active');
  });
  test('boolean: a toggle re-sorts the view and the active cell follows its row', async (t) => {
    await t.mount(opts());
    await t.api('sort', 'active', 'ascending');
    await t.at('r2', 'active');
    await t.press('Enter');
    t.eq(await t.view(), ['r4', 'r7', 'r1', 'r2', 'r3', 'r5', 'r8', 'r6']);
    await t.focusIs('r2', 'active');
  });
  test('boolean: a boolean column that is not editable does not toggle', async (t) => {
    const columns = COLS.map((c) => (c.key === 'active' ? { ...c, editable: false } : c));
    await t.mount(opts({ columns }));
    await t.at('r1', 'active');
    await t.press('Enter', 'F2');
    t.eq(await t.field('r1', 'active'), true);
    t.eq(await t.live(), '');
  });
};
