# Fernrow grid: specification

`grid.js` is one plain browser script. It has no dependencies, no build step and makes no network request.
Loaded with `<script src="grid.js"></script>`, it defines one global, `window.Grid`, with one function,
`Grid.mount`. The grid is an accessible data grid: it follows the WAI-ARIA grid pattern and adds sorting,
filtering, row selection, inline editing, column reordering, row deletion and live announcements.

This document is the only source of truth. Its examples are part of the rules. Words such as "exactly" mean
that a test compares the value character by character.

Contents: 1 General rules, 2 Mounting and options, 3 The DOM, 4 The view, 5 The window (virtual rows),
6 The active cell and focus, 7 Keyboard navigation, 8 Mouse, 9 Sorting, 10 Filtering, 11 When the active row
leaves the view, 12 Selection, 13 Editing, 14 Validation, 15 Deleting rows, 16 Reordering columns,
17 Right-to-left, 18 Disabled rows, 19 Announcements, 20 The API, 21 Keys and default actions.

## 1. General rules

1.1 **Synchronous.** Every effect of a key press, a mouse event or an API call (DOM, attributes, focus, state,
announcement) is complete when the event handler or the API call returns. No timer, animation frame, promise
or observer may delay an effect.

1.2 **Self-contained.** `Grid.mount` may be called several times in one page, on different containers. Each
grid is independent: its own state, its own live region. A grid reacts only to events that happen inside its
own container.

1.3 **No layout dependence.** No rule depends on pixel sizes or scrolling. You may style the grid as you like
(inline styles or a `<style>` element you add), but every cell of a rendered row must be visible and
clickable (not `display: none`, not zero-sized, not covered).

1.4 **Element types are free.** Rules name roles and attributes, never tag names, except where an `<input>`
is required. `div`, `table` or anything else is fine.

1.5 **Text, never markup.** Labels, values and messages are always put in the DOM as text. A value such as
`<b>x</b>` is shown as those 8 characters and creates no element.

1.6 The grid never changes the objects or arrays it is given (options, columns, rows), and never hands out its
own internal objects: everything the API returns is a fresh copy.

## 2. Mounting and options

`Grid.mount(container, options)` builds the grid inside `container` (an element; its previous content is
removed) and returns the API object of section 20. Mounting does not move the focus.

`options`:

| Option | Type | Default | Meaning |
|---|---|---|---|
| `columns` | array, at least one | required | the columns, in order (below) |
| `rows` | array | `[]` | the rows (below) |
| `label` | string | `"Data grid"` | the grid's `aria-label` |
| `filterRow` | boolean | `true` | whether the filter row exists (section 10) |
| `selection` | `"multiple"`, `"single"` or `"none"` | `"multiple"` | selection mode (section 12) |
| `pageSize` | integer ≥ 1 | `10` | rows moved by PageUp and PageDown |
| `windowSize` | integer ≥ 1 | `30` | the most data rows kept in the DOM (section 5) |
| `deletable` | boolean | `false` | whether the Delete key deletes a row (section 15) |
| `dir` | `"ltr"` or `"rtl"` | `"ltr"` | direction (section 17) |

A **column** is `{ key, label, type, sortable, editable, required, min, max, maxLength, rowHeader }`:

- `key`: a string, unique among the columns. `label`: a string.
- `type`: `"string"` (default), `"number"`, `"date"` or `"boolean"`.
- `sortable`: boolean, default `true`. `editable`: boolean, default `false`.
- `required`, `min`, `max`, `maxLength`: validation (section 14). Absent means no such check.
- `rowHeader`: boolean, default `false`. Data cells of this column have the role `rowheader` instead of
  `gridcell`.

A **row** is an object with `id` (a non-empty string, unique among the rows), optionally `disabled: true`
(section 18), and one property per column key holding the value:

- `string` columns: a string. `number` columns: a finite number. `date` columns: a string `YYYY-MM-DD`.
  `boolean` columns: `true` or `false`.
- In any column, `null`, `undefined` (or a missing property) and `""` are **empty** values.

The order of the `rows` array is the **original order**.

**Display text** of a value: empty → `""`; string → the string; number → `String(value)`; date → the string;
boolean → `Yes` for `true`, `No` for `false`.

## 3. The DOM

3.1 The container holds, as its children, the **grid element** and the **live region** (section 19), and
nothing else that is focusable.

3.2 The grid element has `role="grid"`, `aria-label` (the `label` option), `aria-rowcount`, `aria-colcount`,
`dir` (the `dir` option, always present: `ltr` or `rtl`) and, only when `selection` is `"multiple"`,
`aria-multiselectable="true"` (absent in the other modes).

3.3 Rows. Every row element has `role="row"` and a `data-row` attribute. In document order the grid holds:

1. the **header row**: `data-row="header"`, `aria-rowindex="1"`;
2. the **filter row**, only when `filterRow` is true: `data-row="filter"`, `aria-rowindex="2"`;
3. the **data rows** of the window (section 5), in view order: `data-row="data"`, `data-row-id` = the row's
   id, `aria-rowindex` = H + i + 1, where i is the row's index in the view (from 0) and H is the number of
   header rows (2 with a filter row, 1 without);
4. when the view is empty, the **empty row** (3.8) instead of data rows.

3.4 `aria-rowcount` = H + N, where N is the number of rows in the view (section 4), not the number in the DOM.
`aria-colcount` = the number of columns. Both are kept up to date.

3.5 Cells. Each header, filter and data row holds one cell per column, in the current column order. Every
cell has `data-col` = the column key, `aria-colindex` = its position (from 1) in the current column order and
`tabindex` (section 6).

- Header cells: `role="columnheader"`. Text content exactly the column's label (a sort indicator, if you want
  one, must be drawn with CSS, not with text). Sortable columns have `aria-sort` (`none`, `ascending` or
  `descending`); unsortable columns have no `aria-sort` attribute.
- Filter cells: `role="gridcell"`. Each holds exactly one `<input type="text">` with
  `aria-label="Filter <label>"` (for the label `Name`: `Filter Name`) and `tabindex="-1"`.
- Data cells: `role="gridcell"`, or `role="rowheader"` in a `rowHeader` column. When the cell is not being
  edited its text content is exactly the display text of its value.

3.6 Data rows: `aria-selected="true"` or `"false"` when `selection` is not `"none"` and the row is not
disabled; no `aria-selected` attribute otherwise. Disabled rows have `aria-disabled="true"`; other rows have
no `aria-disabled` attribute.

3.7 Data cells: `aria-readonly="true"` when the cell cannot be edited (its column is not `editable`, or its
row is disabled); no `aria-readonly` attribute when it can.

3.8 The empty row: `role="row"`, `data-row="empty"`, no `aria-rowindex`. It holds exactly one element with
`role="gridcell"`, `aria-colspan` = the number of columns, no `tabindex` attribute, and the text `No rows`
when the grid has no rows at all, or `No matching rows` when it has rows but the filters hide them all. The
empty row is never active and keys skip it.

## 4. The view

The **view** is the list of rows shown, in order: the grid's rows, minus those that fail a filter
(section 10), in the sort order (section 9). T is the number of rows the grid holds; N is the number in the
view. The view is recomputed after every change (rows, values, filters, sort), so it is always consistent
with the current values: an edit can move the edited row or remove it from the view.

## 5. The window (virtual rows)

Only a window of the view is in the DOM: at most W = `windowSize` data rows, a contiguous run of the view, in
view order.

- When N ≤ W, every view row is in the DOM.
- After `mount`, after `setRows` and whenever the active cell is not on a data row, the window may be any
  contiguous run of min(N, W) rows; just after `mount` it starts at view index 0.
- The row of the active cell (section 6), when it is a data row, is always in the DOM.
- The header and filter rows are always in the DOM.
- When the window changes while the focus is on a cell, the focus is not lost: after the change
  `document.activeElement` is the active cell (6.3).

`aria-rowindex` always tells the row's place in the whole view (3.3), whatever the window.

Example: 200 rows, default options. `aria-rowcount` is `202`. Ctrl+End from any cell puts the focus on the
last cell of the row with `aria-rowindex="202"`, and the DOM holds at most 30 data rows.

## 6. The active cell and focus

6.1 The grid always has exactly one **active cell**: a header cell, a filter cell or a data cell. It is named
by a row and a column key. The row is the header row, the filter row, or a data row named by its id (so the
active cell follows its row when the view is reordered). After `mount` the active cell is the header cell of
the first column.

6.2 Roving tabindex. The active cell has `tabindex="0"`. Every other cell, every filter input and the editor
input have `tabindex="-1"`. So at any time exactly one element inside the container has `tabindex="0"`, and
the Tab key enters the grid on the active cell and leaves it from any cell.

6.3 "The focus moves to the active cell" means the cell element itself receives DOM focus
(`document.activeElement` is the cell, not something inside it).

6.4 When a rule changes the active cell because of a key or a mouse event in the grid, the focus moves to the
new active cell. When the active cell changes because of an API call, the focus moves to the new active cell
if the focus was inside the grid element before the call, and is left alone otherwise.

6.5 When any cell, or an input inside a cell, receives focus by any means, that cell becomes the active cell.

## 7. Keyboard navigation

These keys apply when the focus is on a cell (not in a filter input, not in the editor). The **row sequence**
is: the header row, the filter row (if any), then the view's rows in order. Each key is described without
modifiers unless one is named; "no-op" means nothing changes.

| Key | Effect |
|---|---|
| ArrowDown / ArrowUp | next / previous row of the row sequence, same column. No-op at the ends. |
| ArrowRight / ArrowLeft | next / previous column, same row. No-op at the ends. Swapped in RTL (section 17). |
| Home / End | first / last column of the same row (not swapped in RTL). |
| Ctrl+Home | first column of the first view row. No-op when N = 0. |
| Ctrl+End | last column of the last view row. No-op when N = 0. |
| PageDown | from the view row at index i: the row at index min(i + P, N − 1), same column. From the header or filter row, i is −1 (so with P = 10 it goes to the 10th view row). No-op when N = 0. |
| PageUp | from the view row at index i: the row at index max(i − P, 0), same column. No-op from the header or filter row. |

P is the `pageSize` option. ArrowUp from the first view row goes to the filter row, or to the header row when
there is no filter row. Shift+ArrowUp/Down behave as ArrowUp/Down and may also select (12.4);
Shift+ArrowLeft/Right behave as ArrowLeft/Right.

Tab and Shift+Tab are not handled on a cell: the browser moves the focus out of the grid. When the focus
comes back with Tab or Shift+Tab, it lands on the active cell (6.2).

## 8. Mouse

8.1 A click (primary button) on a header, filter or data cell makes it the active cell and moves the focus to
it. Exception: a click on a filter input or on the editor input leaves the focus in that input (the filter
cell becomes active, 6.5).

8.2 A click on a sortable header cell also sorts (9.1). A click on a data cell with Ctrl or Shift held also
selects (12.5). A plain click never changes the selection.

8.3 A click elsewhere while a cell is being edited ends the edit first (13.7); the click then has its normal
effect. Example: while editing a cell, a click on a sortable header commits a valid edit, then sorts by that
column, and the header cell is active and focused.

## 9. Sorting

9.1 At most one column is sorted. On the header cell of a sortable column, Enter, Space or a click advance
that column's state: `none` → `ascending` → `descending` → `none`. When another column was sorted, it goes
back to `none` and the newly chosen column starts at `ascending`. On an unsortable column's header these keys
and the click sort nothing and announce nothing.

9.2 `aria-sort` of every sortable header cell always tells its state.

9.3 With no sorted column the view is in the original order.

9.4 Ascending order of a column's values:

- **Empty values come last**, in ascending and in descending order alike.
- `number`: by numeric value. `boolean`: `false` before `true`. `date`: chronological.
- `string`: compare the two strings lower-cased with `toLowerCase()`, by UTF-16 code units (JavaScript's `<`
  on strings). When the lower-cased strings are equal, compare the strings as they are, by code units. No
  locale is used: `"z"` comes before `"é"`.
- Rows whose values are equal keep their original order (a stable sort).

9.5 Descending order reverses the order of the non-empty, unequal values only: empty values still come last
and equal values still keep their original order.

Example (a string column; original order `b`, `B`, `a`, empty, `A`, `b`, the two `b` rows being rows 1 and 6):
ascending is `A`, `a`, `B`, `b` (row 1), `b` (row 6), empty; descending is `b` (row 1), `b` (row 6), `B`,
`a`, `A`, empty.

9.6 Sorting does not change the active cell, the selection, the anchor or the filters. An active data cell
stays on its row (by id) and follows it to its new place in the view; the window adjusts (section 5) and, if
the focus was on the cell, it stays on it.

9.7 Announcement (section 19): `Sorted by <label>, ascending`, `Sorted by <label>, descending`, or
`Not sorted` when the state returns to `none`.

## 10. Filtering

10.1 Each column has a filter text, initially `""`. Typing in a filter input sets it: on every `input` event
of that input, the column's filter text becomes the input's value and the view is recomputed at once.
`api.setFilter` (section 20) does the same and writes the text into the input. Without a filter row, filters
exist through the API only.

10.2 A row is in the view when it passes every column's filter. The filter text is trimmed first. A column
whose trimmed filter text is empty passes every row. Otherwise:

- In a `number` column, when the trimmed text matches `^(>=|<=|>|<|=)\s*(-?\d+(\.\d+)?)$`, the filter is a
  **comparison**: the row passes when its value is not empty and compares true with that number
  (`>= 30`, `<5`, `=12`).
- In every other case (any column type), the row passes when the display text of its value, lower-cased,
  contains the trimmed filter text, lower-cased. Examples: `  AN ` passes `Hannah` and `Dan`; in a `boolean`
  column `y` passes `true`; in a `date` column `2024-03` passes March 2024; in a `number` column `1` passes
  `10`, `21` and `1`, and `>x` passes nothing unless a display text contains `>x`.

10.3 Filtering does not change the sort, the selection or the values. Rows hidden by a filter stay selected
and are still counted as selected. If the anchor row leaves the view, the anchor is cleared (12.3). If the
active cell's row leaves the view, section 11 applies. An active data row that stays in the view stays active.

10.4 The filter row and the keyboard. When the focus is on a filter cell (the cell, not its input):

- Enter or F2 move the focus into its input.
- Space, Delete and printable characters are no-ops. Navigation keys work as in section 7.

When the focus is in a filter input:

- Enter moves the focus back to the filter cell.
- Escape, when the input is not empty: empties it and applies the empty filter (with its announcement); the
  focus stays in the input. Escape when the input is empty: moves the focus back to the filter cell.
- Every other key is left to the input: arrows move the caret (the active cell does not change), Space types a
  space, Ctrl+A selects the input's text (it does not select rows), Delete deletes a character (never a row),
  Tab leaves.
- The focus stays in the input while the view changes, even when the view becomes empty.

10.5 Announcement after every filter change (typing, Escape in 10.4, `setFilter`, `clearFilters`):
`Showing <N> of <T> rows`, with the word `row` instead of `rows` when T is 1. Examples: `Showing 3 of 8 rows`,
`Showing 0 of 8 rows`, `Showing 1 of 1 row`.

## 11. When the active row leaves the view

When the active cell is on a data row and that row leaves the view (a filter hides it, it is deleted, an edit
makes it fail a filter, or `setRows` drops or hides it), the active cell moves, in the same column, to:

1. the first row **after it in the old view** that is still in the new view; or, if there is none,
2. the last row of the new view; or, if the new view is empty,
3. the filter cell of that column, or the header cell of that column when there is no filter row.

The focus follows by 6.4: it moves to the new active cell when the change came from a key in the grid, or
from an API call made while the focus was inside the grid.

Example: the view is r1, r2, r3, r4, r5 and the active cell is on r2. A filter that keeps r1, r4, r5 makes r4
active. A filter that keeps only r1 makes r1 active. A filter that keeps nothing makes the filter cell active.

## 12. Selection

12.1 The grid keeps a set of selected row ids and an **anchor** (a row id, or none). Initially both are empty.
Disabled rows can never be selected. With `selection: "none"` nothing in this section applies: the keys below
are no-ops and nothing is announced.

12.2 Space on a data cell toggles the selection of its row and makes that row the anchor (also when the row
gets unselected). In `"single"` mode, selecting a row unselects every other row.

12.3 The anchor is cleared when its row leaves the view, is deleted, or by Escape (12.7). Sorting keeps it.

12.4 `"multiple"` mode: Shift+ArrowDown and Shift+ArrowUp on a data cell first move the active cell as the
plain key would. If the active cell is on a data row before and after the key (also when it did not move
because it was already on the last row), then: when there is no anchor, the row that was active before the
key becomes the anchor; and the selection becomes exactly the rows from the anchor to the active row,
inclusive, in the current view order, without the disabled ones. Rows outside that range are unselected.
When the key takes the active cell to the filter or header row, it only moves. In `"single"` mode these keys
only move.

12.5 Mouse, on a data cell of a row that is not disabled: a click with Ctrl held toggles the row and makes it
the anchor (as Space does). In `"multiple"` mode a click with Shift held selects the range from the anchor to
the clicked row as in 12.4 (with no anchor, the row that was active before the click becomes the anchor; if
the active cell was not on a data row, the clicked row does). In `"single"` mode a click with Shift held is
a plain click.

12.6 `"multiple"` mode: Ctrl+A on any cell selects exactly the rows of the view that are not disabled. If
exactly those rows are already the selection, it clears the selection instead. The anchor does not change.
In `"single"` mode Ctrl+A is a no-op.

12.7 Escape on a data cell, when at least one row is selected, clears the selection and the anchor. With
nothing selected it is a no-op.

12.8 Selection and the view. Sorting and filtering never change the selection. After a sort, a range (12.4)
runs from the anchor to the active row in the new order. Example: the view is r1, r2, r3, r4; Space on r2
(anchor r2); a sort makes the view r3, r1, r4, r2 and the active cell is still on r2; ArrowUp then
Shift+ArrowUp ends on r1 and selects exactly r1, r4 and r2.

12.9 Announcement after each of the gestures above that the grid handles (Space, a selecting Shift+Arrow, a
Ctrl or Shift click, Ctrl+A, a clearing Escape): `No rows selected`, `1 row selected` or `<k> rows selected`,
where k counts every selected row, including those hidden by a filter.

## 13. Editing

13.1 A data cell can be edited when its column is `editable` and its row is not disabled.

13.2 `boolean` columns have no editor: Enter or F2 on a boolean cell that can be edited toggles the value
(an empty value becomes `true`). The active cell does not move. It is announced as in 13.8.

13.3 Other columns: Enter or F2 on a cell that can be edited starts the edit. The cell then contains an
`<input type="text">` (the **editor**) with `aria-label` = the column's label, `tabindex="-1"`, its value =
the display text of the cell's value, focused, with all its text selected. On a cell that cannot be edited,
and on a header cell of an unsortable column, Enter and F2 are no-ops.

13.4 While the editor is open, keys go to the editor: arrows, Home, End, Space, Delete, Ctrl+A, PageUp,
PageDown do what they do in a text input and nothing else (no navigation, no selection, no deletion). Only
Enter, Tab, Shift+Tab and Escape are handled.

13.5 Escape cancels: the editor is removed, the value is unchanged, the cell shows its display text again, and
the focus moves to the cell. Nothing is announced.

13.6 Enter, Tab and Shift+Tab validate the editor's text (section 14). When it is invalid, the edit stays open
(14.3). When it is valid, the edit **commits**: the value is stored, the editor is removed, the view is
recomputed (section 4), and then the active cell moves, measured in the **new** view from the edited row's
new place:

- Enter: to the row below (the next view row), same column; it stays when the edited row is the last.
- Tab: to the next column (column index + 1), same row; it stays on the last column.
- Shift+Tab: to the previous column, same row; it stays on the first column.

Tab and Shift+Tab move by column index, whatever the direction (section 17), and the target need not be
editable. The focus moves to the new active cell. If the commit removes the edited row from the view (it
fails a filter now), section 11 applies instead and there is no further move.

Example: sorted by Age ascending, the view is r1 (20), r2 (30), r3 (40), r4 (50). Editing r1's age to `45`
and pressing Enter makes the view r2, r3, r1, r4, and the active cell is r4's age cell.

13.7 When the editor loses the focus in any other way (a click elsewhere, focus moved by a script): a valid
text commits, without any move of the active cell by the commit itself; an invalid text cancels as Escape
does, except that the focus is not moved. When an API call of section 20 that changes rows, filters, sort or
the active cell is made during an edit, the edit is cancelled first (the value is unchanged, the editor
removed).

13.8 A commit that changes the value announces `<label> set to <display text>`, or `<label> cleared` when the
new value is empty. A commit that leaves the value unchanged (for example `30` → `30.0` in a number column)
announces nothing and leaves the live region as it was.

## 14. Validation

14.1 The editor's text is trimmed, then checked in this order; the first failure is the error:

| # | Check | Applies to | Error message |
|---|---|---|---|
| 1 | not empty | columns with `required: true` | `<label> is required` |
| 2 | matches `^-?\d+(\.\d+)?$` | `number`, non-empty text | `<label> must be a number` |
| 3 | matches `^\d{4}-\d{2}-\d{2}$` and is a real day of the Gregorian calendar (month 01-12, day within the month, leap years) | `date`, non-empty text | `<label> must be a date (YYYY-MM-DD)` |
| 4 | value ≥ `min` | `number` with `min` | `<label> must be at least <min>` |
| 5 | value ≤ `max` | `number` with `max` | `<label> must be at most <max>` |
| 6 | length (`.length` of the trimmed text) ≤ `maxLength` | `string` with `maxLength` | `<label> must be at most <maxLength> characters` |

Examples: `2024-02-29` and `2000-02-29` are dates; `2023-02-29`, `1900-02-29`, `2024-13-01`, `2024-04-31` and
`2024-1-5` are not. `1e3`, `.5`, `5.`, `+5` and `1,5` are not numbers; ` 42 ` and `-0.5` are.

14.2 The stored value of a valid text: `string` → the trimmed text; `number` → the number (`Number(text)`), or
`null` for empty text; `date` → the trimmed text, or `null` for empty text.

14.3 When the text is invalid on Enter, Tab or Shift+Tab: the editor stays open and focused, with its text as
typed; the editor gets `aria-invalid="true"` and `aria-describedby` = the `id` of an element inside the same
cell that has the attribute `data-grid-error` and whose text content is exactly the error message; and the
message is announced (section 19). The id must be unique in the document.

14.4 On the next `input` event of the editor, the error state is removed: no `aria-invalid` attribute, no
`aria-describedby` attribute, no `data-grid-error` element. (The live region keeps its text.)

## 15. Deleting rows

When `deletable` is true, the Delete key on a data cell of a row that is not disabled deletes that row: it is
removed from the grid's rows, from the selection, and the anchor is cleared if it was that row. The active
cell moves by section 11 and the focus follows. The announcement is `Row deleted`. When `deletable` is false,
or the row is disabled, Delete is a no-op. `api.deleteRow` (section 20) deletes a row whatever `deletable`
says and whether or not it is disabled, with the same effects, the announcement included.

## 16. Reordering columns

On a header cell, Ctrl+Shift+ArrowRight moves that column one place later in the column order (index + 1) and
Ctrl+Shift+ArrowLeft one place earlier (swapped in RTL, section 17). Every row's cells are reordered and every
`aria-colindex` updated. The active cell stays the same header cell (same key) and keeps the focus. Sort,
filters, selection and values are unchanged. The announcement is
`<label> moved to position <p> of <n>` (p = the new index + 1, n = the number of columns). At the end of the
order it is a no-op with no announcement. On a filter or data cell these keys are no-ops.

## 17. Right-to-left

With `dir: "rtl"` the grid element has `dir="rtl"` and the horizontal arrows are mirrored: ArrowLeft goes to
the next column (index + 1), ArrowRight to the previous one; Ctrl+Shift+ArrowLeft moves a column one place
later, Ctrl+Shift+ArrowRight one place earlier. Nothing else changes: Home is still the first column (index
0), End the last, Tab after an edit still goes to index + 1, and `aria-colindex` still counts from the first
column.

## 18. Disabled rows

A row with `disabled: true` is shown, sorted and filtered like any other, and its cells can be active and
focused. But: it has `aria-disabled="true"` and no `aria-selected` (3.6); its cells have
`aria-readonly="true"` (3.7); Space, Enter, F2, Delete and a Ctrl click on it are no-ops; ranges and Ctrl+A
skip it (12.4, 12.6).

## 19. Announcements

The live region is an element with the attribute `data-grid-live`, `role="status"`, `aria-live="polite"` and
`aria-atomic="true"`. It is a child of the container, outside the grid element. Its text content is `""`
after `mount`. An announcement sets its text content to exactly the message. One action makes at most one
announcement: the one its own rule names (an edit that also changes the view announces only the edit; a
deletion that also changes the selection announces only `Row deleted`). Actions for which no announcement is
named leave the live region unchanged.

## 20. The API

`Grid.mount` returns an object with these methods.

- `getState()` returns
  `{ active, sort, filters, selected, anchor, editing, columns, viewCount, totalCount }`:
  - `active`: `{ kind: "header" | "filter" | "data", id, col }`; `id` is the row id for `data`, `null`
    otherwise; `col` is the column key.
  - `sort`: `null`, or `{ col, dir }` with `dir` `"ascending"` or `"descending"`.
  - `filters`: an object with one property per column whose trimmed filter text is not empty: key → the
    trimmed text. `{}` when there is none.
  - `selected`: the selected ids, in the original order of their rows.
  - `anchor`: a row id or `null`.
  - `editing`: `null`, or `{ id, col }` while an editor is open.
  - `columns`: the column keys in the current order.
  - `viewCount`: N. `totalCount`: T.
- `getViewIds()`: the ids of all the view's rows, in view order (the whole view, not the window).
- `getRows()`: the grid's rows in the original order, with their current values: each an object with `id`,
  one property per column key, and `disabled: true` for disabled rows.
- `setRows(rows)`: replaces all the rows (a new original order). Sort and filters stay and apply to the new
  rows. Selected ids that no longer exist are dropped; the others stay selected. The anchor is cleared unless
  its row is in the new view. An active data cell stays on its row if a row with that id is in the new view;
  otherwise section 11 applies (rows are matched by id). No announcement.
- `deleteRow(id)`: section 15. Returns `true`, or `false` (and does nothing) when no row has that id.
- `setFilter(key, text)`: section 10. `clearFilters()`: sets every filter text to `""`, empties the inputs,
  and announces as 10.5.
- `sort(key, dir)`: `dir` is `"ascending"`, `"descending"` or `"none"`. Sets the sorted column directly, with
  the effects and the announcement of section 9. Ignored for an unsortable column.
- `setActive(target, col)`: `target` is `"header"`, `"filter"` or `{ id }`. Makes that cell active (the
  window follows) when it exists and, for a row id, is in the view; otherwise does nothing. Focus as in 6.4.
- `focus()`: moves the focus to the active cell.
- `destroy()`: removes everything from the container.

## 21. Keys and default actions

Every key press that this document gives an effect or calls a no-op for a cell — the keys of section 7 (not
Tab), Enter, F2, Space, Escape and Delete on a cell, Ctrl+A on a cell in `"multiple"` mode, the reorder keys
on a header cell — has its default action prevented (`preventDefault`), also when it changes nothing (for
example ArrowUp on the header row). In the editor, Enter, Tab, Shift+Tab and Escape are prevented. In a
filter input, Enter and Escape are prevented. Keys left to an input, Tab on a cell, and keys this document
does not mention are not prevented.
