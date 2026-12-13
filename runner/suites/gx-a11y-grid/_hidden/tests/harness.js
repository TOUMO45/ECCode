'use strict';
// The page every test starts from, the helpers injected into it, and the test object `t`.
const assert = require('assert');

const PAGE_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>grid test</title></head>
<body><button id="before">before</button><div id="host"></div><button id="after">after</button><div id="host2"></div><button id="end">end</button></body></html>`;

// Runs in the page. Nothing here is visible to grid.js except as globals starting with __.
const HELPERS = `
window.__apis = {};
window.__lastKey = null;
window.addEventListener('keydown', function (e) { window.__lastKey = e; }, true);
window.__rowName = function (row) { return row.getAttribute('data-row') === 'data' ? row.getAttribute('data-row-id') : row.getAttribute('data-row'); };
window.__focus = function () {
  var el = document.activeElement;
  if (!el || el === document.body) return { where: 'body' };
  if (el.id === 'before' || el.id === 'after' || el.id === 'end') return { where: el.id };
  var cell = el.closest('[role=gridcell],[role=columnheader],[role=rowheader]');
  var row = el.closest('[role=row]');
  var host = el.closest('#host,#host2');
  if (!cell || !row || !host) return { where: 'other', tag: el.tagName };
  return { where: el === cell ? 'cell' : el.tagName === 'INPUT' ? 'input' : 'inside', row: window.__rowName(row), col: cell.getAttribute('data-col'), host: host.id };
};
window.__tab0 = function (hostId) {
  return Array.prototype.map.call(document.querySelectorAll('#' + hostId + ' [tabindex="0"]'), function (el) {
    var row = el.closest('[role=row]');
    return { role: el.getAttribute('role'), row: row ? window.__rowName(row) : null, col: el.getAttribute('data-col') };
  });
};
window.__rows = function (hostId) {
  return Array.prototype.map.call(document.querySelectorAll('#' + hostId + ' [role=row][data-row=data]'), function (row) {
    return {
      id: row.getAttribute('data-row-id'), rowindex: row.getAttribute('aria-rowindex'), selected: row.getAttribute('aria-selected'), disabled: row.getAttribute('aria-disabled'),
      cells: Array.prototype.map.call(row.querySelectorAll('[role=gridcell],[role=rowheader]'), function (c) {
        return { col: c.getAttribute('data-col'), role: c.getAttribute('role'), colindex: c.getAttribute('aria-colindex'), text: c.textContent, tabindex: c.getAttribute('tabindex'), readonly: c.getAttribute('aria-readonly') };
      }),
    };
  });
};
`;

const rowSel = (row) => (row === 'header' || row === 'filter' || row === 'empty' ? `[data-row="${row}"]` : `[data-row-id="${row}"]`);

function makeT(page) {
  const t = {
    page,
    eq(actual, expected, what) {
      assert.deepStrictEqual(actual, expected, what ? `${what}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}` : undefined);
    },
    ok(v, what) {
      assert.ok(v, what);
    },
    /** Mounts the grid on #host (or #host2) with the given options, kept in the page as window.__opts[host]. */
    async mount(options, host = 'host') {
      await page.evaluate(
        ([o, h]) => {
          window.__opts = window.__opts || {};
          window.__opts[h] = o;
          window.__apis[h] = window.Grid.mount(document.getElementById(h), o);
        },
        [options, host],
      );
    },
    api(method, ...args) {
      return page.evaluate(([m, a]) => window.__apis.host[m](...a), [method, args]);
    },
    api2(method, ...args) {
      return page.evaluate(([m, a]) => window.__apis.host2[m](...a), [method, args]);
    },
    state: () => t.api('getState'),
    view: () => t.api('getViewIds'),
    async active() {
      const a = (await t.state()).active;
      return [a.kind === 'data' ? a.id : a.kind, a.col];
    },
    sel(row, col, host = 'host') {
      return `#${host} [role="row"]${rowSel(row)} [role][data-col="${col}"]`;
    },
    input(row, col, host = 'host') {
      return `${t.sel(row, col, host)} input`;
    },
    /** Makes a cell active through the API and puts the focus on it. */
    async at(row, col) {
      await t.api('setActive', row === 'header' || row === 'filter' ? row : { id: row }, col);
      await t.api('focus');
      await t.focusIs(row, col);
    },
    focus: () => page.evaluate(() => window.__focus()),
    async focusIs(row, col, where = 'cell', host = 'host') {
      t.eq(await t.focus(), { where, row, col, host }, 'document.activeElement');
    },
    async press(...keys) {
      for (const k of keys) await page.keyboard.press(k);
    },
    async times(key, n) {
      for (let i = 0; i < n; i++) await page.keyboard.press(key);
    },
    type: (text) => page.keyboard.type(text),
    /** Replaces the text of the focused input, with real key events. */
    async retype(text) {
      await page.evaluate(() => document.activeElement.select && document.activeElement.select());
      if (text === '') await page.keyboard.press('Backspace');
      else await page.keyboard.type(text);
    },
    // force: Playwright refuses to click inside an aria-disabled row otherwise; the click is still a real mouse click.
    click: (row, col, modifiers = [], force = false) => page.click(t.sel(row, col), { modifiers, force }),
    live: (host = 'host') => page.evaluate((h) => document.querySelector(`#${h} [data-grid-live]`).textContent, host),
    attr: (selector, name) => page.evaluate(([s, n]) => document.querySelector(s).getAttribute(n), [selector, name]),
    text: (selector) => page.evaluate((s) => document.querySelector(s).textContent, selector),
    count: (selector) => page.evaluate((s) => document.querySelectorAll(s).length, selector),
    rows: (host = 'host') => page.evaluate((h) => window.__rows(h), host),
    async ids() {
      return (await t.rows()).map((r) => r.id);
    },
    tab0: (host = 'host') => page.evaluate((h) => window.__tab0(h), host),
    prevented: () => page.evaluate(() => window.__lastKey && window.__lastKey.defaultPrevented),
    value: (row, col) => page.evaluate((s) => document.querySelector(s).value, t.input(row, col)),
    async cellText(row, col) {
      return t.text(t.sel(row, col));
    },
    /** The current value of one field, from getRows(). */
    async field(id, key) {
      const rows = await t.api('getRows');
      return rows.find((r) => r.id === id)[key];
    },
  };
  return t;
}

module.exports = { makeT, PAGE_HTML, HELPERS };
