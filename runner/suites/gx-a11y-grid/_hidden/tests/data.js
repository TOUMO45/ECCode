'use strict';
// The data the tests mount. Expected orders in the tests are worked out from SPEC.md by hand.
const COLS = [
  { key: 'name', label: 'Name', type: 'string', editable: true, required: true, maxLength: 12, rowHeader: true },
  { key: 'age', label: 'Age', type: 'number', editable: true, min: 0, max: 120 },
  { key: 'joined', label: 'Joined', type: 'date', editable: true },
  { key: 'active', label: 'Active', type: 'boolean', editable: true },
  { key: 'city', label: 'City' },
  { key: 'note', label: 'Note', sortable: false, editable: true },
];
const KEYS = COLS.map((c) => c.key);
const ROWS = [
  { id: 'r1', name: 'Hannah', age: 34, joined: '2024-03-15', active: true, city: 'Oslo', note: 'first' },
  { id: 'r2', name: 'dan', age: 28, joined: '2023-11-02', active: false, city: 'Lima', note: '' },
  { id: 'r3', name: 'Émile', age: 41, joined: '2024-03-01', active: true, city: 'oslo', note: 'x' },
  { id: 'r4', name: 'Bob', age: null, joined: '2022-07-19', active: false, city: '', note: 'y' },
  { id: 'r5', name: 'alice', age: 9, joined: null, active: true, city: 'Rome', note: '' },
  { id: 'r6', name: 'Zed', age: 100, joined: '2024-12-31', active: null, city: 'Lima', note: 'z' },
  { id: 'r7', name: 'Carol', age: 28, joined: '2021-01-05', active: false, city: 'Bern', note: '', disabled: true },
  { id: 'r8', name: 'bob', age: 5, joined: '2023-11-02', active: true, city: 'Rome', note: 'w' },
];
const ALL = ROWS.map((r) => r.id);
const pad = (n) => String(n).padStart(3, '0');
/** n rows k001.. with ages that repeat, so that sorting by age needs a stable sort. */
function big(n = 200) {
  const cities = ['Oslo', 'Lima', 'Rome', 'Bern', 'Kyiv'];
  const rows = [];
  for (let i = 1; i <= n; i++) {
    rows.push({ id: `k${pad(i)}`, name: `Person ${pad(i)}`, age: (i * 37) % 101, joined: `2024-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`, active: i % 2 === 0, city: cities[i % 5], note: '' });
  }
  return rows;
}
const bigIds = (n = 200) => big(n).map((r) => r.id);
const opts = (extra = {}) => ({ columns: COLS, rows: ROWS, label: 'People', ...extra });
const bigOpts = (extra = {}) => ({ columns: COLS, rows: big(), label: 'People', ...extra });
module.exports = { COLS, KEYS, ROWS, ALL, big, bigIds, opts, bigOpts, pad };
