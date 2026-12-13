/* Fernrow grid: the reference implementation of SPEC.md. Plain browser script, no dependencies. */
(function () {
  'use strict';

  var uid = 0;
  var TYPES = { string: 1, number: 1, date: 1, boolean: 1 };
  var NUMBER = /^-?\d+(\.\d+)?$/;
  var COMPARISON = /^(>=|<=|>|<|=)\s*(-?\d+(\.\d+)?)$/;

  function isEmpty(v) {
    return v === null || v === undefined || v === '';
  }
  function displayOf(col, v) {
    if (isEmpty(v)) return '';
    if (col.type === 'boolean') return v ? 'Yes' : 'No';
    return String(v);
  }
  function isDate(text) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (!m) return false;
    var y = Number(m[1]);
    var mo = Number(m[2]);
    var d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1) return false;
    var leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    var days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return d <= days[mo - 1];
  }
  function el(tag, attrs) {
    var node = document.createElement(tag);
    for (var k in attrs) node.setAttribute(k, attrs[k]);
    return node;
  }
  function setAttr(node, name, value) {
    if (value === null) {
      if (node.hasAttribute(name)) node.removeAttribute(name);
    } else if (node.getAttribute(name) !== value) node.setAttribute(name, value);
  }

  function mount(container, options) {
    options = options || {};
    var cols = (options.columns || []).map(function (c) {
      return {
        key: c.key,
        label: String(c.label),
        type: TYPES[c.type] ? c.type : 'string',
        sortable: c.sortable !== false,
        editable: c.editable === true,
        required: c.required === true,
        min: typeof c.min === 'number' ? c.min : null,
        max: typeof c.max === 'number' ? c.max : null,
        maxLength: typeof c.maxLength === 'number' ? c.maxLength : null,
        rowHeader: c.rowHeader === true,
      };
    });
    var colByKey = {};
    cols.forEach(function (c) {
      colByKey[c.key] = c;
    });
    var hasFilterRow = options.filterRow !== false;
    var mode = options.selection === 'single' || options.selection === 'none' ? options.selection : 'multiple';
    var pageSize = options.pageSize >= 1 ? Math.floor(options.pageSize) : 10;
    var windowSize = options.windowSize >= 1 ? Math.floor(options.windowSize) : 30;
    var deletable = options.deletable === true;
    var rtl = options.dir === 'rtl';
    var H = hasFilterRow ? 2 : 1;

    var rows = [];
    var filters = {};
    var sort = null;
    var selected = {};
    var anchor = null;
    var active = { kind: 'header', id: null, col: cols[0].key };
    var editing = null;
    var view = [];
    var viewIndex = {};
    var winStart = 0;
    var mouseHandled = false;
    var destroyed = false;

    function copyRows(list) {
      return (list || []).map(function (r) {
        var v = {};
        cols.forEach(function (c) {
          v[c.key] = r[c.key];
        });
        return { id: r.id, disabled: r.disabled === true, v: v };
      });
    }
    cols.forEach(function (c) {
      filters[c.key] = '';
    });

    // ---- the fixed DOM ----
    container.textContent = '';
    var grid = el('div', { role: 'grid', 'aria-label': options.label === undefined ? 'Data grid' : String(options.label), dir: rtl ? 'rtl' : 'ltr' });
    grid.style.cssText = 'display:table;border-collapse:collapse;font:14px/1.4 sans-serif';
    if (mode === 'multiple') grid.setAttribute('aria-multiselectable', 'true');
    var live = el('div', { 'data-grid-live': '', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
    live.style.cssText = 'min-height:1.4em;font:12px sans-serif;color:#555';
    var CELL = 'display:table-cell;padding:3px 8px;border:1px solid #ccc;min-width:70px;height:22px;white-space:nowrap';
    var headerRow = el('div', { role: 'row', 'data-row': 'header', 'aria-rowindex': '1' });
    headerRow.style.cssText = 'display:table-row;font-weight:bold;background:#eee';
    var filterRow = null;
    var headerCells = {};
    var filterCells = {};
    var filterInputs = {};
    cols.forEach(function (c) {
      var h = el('div', { role: 'columnheader', 'data-col': c.key, tabindex: '-1' });
      h.style.cssText = CELL;
      h.textContent = c.label;
      headerCells[c.key] = h;
    });
    grid.appendChild(headerRow);
    if (hasFilterRow) {
      filterRow = el('div', { role: 'row', 'data-row': 'filter', 'aria-rowindex': '2' });
      filterRow.style.cssText = 'display:table-row';
      cols.forEach(function (c) {
        var f = el('div', { role: 'gridcell', 'data-col': c.key, tabindex: '-1' });
        f.style.cssText = CELL;
        var input = el('input', { type: 'text', 'aria-label': 'Filter ' + c.label, tabindex: '-1' });
        input.style.cssText = 'width:80px;box-sizing:border-box';
        input.addEventListener('input', function () {
          applyFilter(c.key, input.value, false);
        });
        f.appendChild(input);
        filterCells[c.key] = f;
        filterInputs[c.key] = input;
      });
      grid.appendChild(filterRow);
    }
    var emptyRow = el('div', { role: 'row', 'data-row': 'empty' });
    emptyRow.style.cssText = 'display:table-row';
    var emptyCell = el('div', { role: 'gridcell' });
    emptyCell.style.cssText = CELL;
    emptyRow.appendChild(emptyCell);
    var rowEls = {}; // id -> { el, cells: { key: element } }
    container.appendChild(grid);
    container.appendChild(live);

    function announce(message) {
      live.textContent = message;
    }
    function rowById(id) {
      for (var i = 0; i < rows.length; i++) if (rows[i].id === id) return rows[i];
      return null;
    }
    function colIndex(key) {
      for (var i = 0; i < cols.length; i++) if (cols[i].key === key) return i;
      return -1;
    }

    // ---- the view ----
    function passes(row) {
      for (var i = 0; i < cols.length; i++) {
        var c = cols[i];
        var f = filters[c.key].trim();
        if (f === '') continue;
        var v = row.v[c.key];
        var m = c.type === 'number' ? COMPARISON.exec(f) : null;
        if (m) {
          if (isEmpty(v)) return false;
          var n = Number(m[2]);
          var ok = m[1] === '>=' ? v >= n : m[1] === '<=' ? v <= n : m[1] === '>' ? v > n : m[1] === '<' ? v < n : v === n;
          if (!ok) return false;
        } else if (displayOf(c, v).toLowerCase().indexOf(f.toLowerCase()) < 0) return false;
      }
      return true;
    }
    function compare(c, a, b) {
      if (c.type === 'number') return a < b ? -1 : a > b ? 1 : 0;
      if (c.type === 'boolean') return (a ? 1 : 0) - (b ? 1 : 0);
      a = String(a);
      b = String(b);
      if (c.type === 'string') {
        var la = a.toLowerCase();
        var lb = b.toLowerCase();
        if (la !== lb) return la < lb ? -1 : 1;
      }
      return a < b ? -1 : a > b ? 1 : 0;
    }
    function computeView() {
      var list = rows.filter(passes);
      if (sort) {
        var c = colByKey[sort.col];
        var sign = sort.dir === 'descending' ? -1 : 1;
        list = list
          .map(function (r, i) {
            return { r: r, i: i };
          })
          .sort(function (x, y) {
            var a = x.r.v[c.key];
            var b = y.r.v[c.key];
            var ea = isEmpty(a);
            var eb = isEmpty(b);
            if (ea || eb) return ea && eb ? x.i - y.i : ea ? 1 : -1;
            return sign * compare(c, a, b) || x.i - y.i;
          })
          .map(function (x) {
            return x.r;
          });
      }
      return list;
    }
    /** Recomputes the view; moves the active cell by section 11 and clears a lost anchor. */
    function recompute() {
      var old = view;
      view = computeView();
      viewIndex = {};
      view.forEach(function (r, i) {
        viewIndex[r.id] = i;
      });
      if (active.kind === 'data' && viewIndex[active.id] === undefined) {
        var next = null;
        var at = -1;
        for (var i = 0; i < old.length; i++) if (old[i].id === active.id) at = i;
        for (var j = at + 1; at >= 0 && j < old.length && next === null; j++) if (viewIndex[old[j].id] !== undefined) next = old[j].id;
        if (next === null && view.length) next = view[view.length - 1].id;
        active = next !== null ? { kind: 'data', id: next, col: active.col } : { kind: hasFilterRow ? 'filter' : 'header', id: null, col: active.col };
      }
      if (anchor !== null && viewIndex[anchor] === undefined) anchor = null;
    }

    // ---- rendering ----
    function cellOfActive() {
      if (active.kind === 'header') return headerCells[active.col];
      if (active.kind === 'filter') return filterCells[active.col];
      var r = rowEls[active.id];
      return r ? r.cells[active.col] : null;
    }
    function placeChildren(parent, wanted, before) {
      // Puts `wanted` in order in `parent`, moving only the nodes that are out of place.
      var cursor = before;
      for (var i = wanted.length - 1; i >= 0; i--) {
        if (wanted[i].parentNode !== parent || wanted[i].nextSibling !== cursor) parent.insertBefore(wanted[i], cursor);
        cursor = wanted[i];
      }
    }
    function render() {
      var N = view.length;
      // the window
      if (N <= windowSize) winStart = 0;
      else {
        if (active.kind === 'data') {
          var ai = viewIndex[active.id];
          if (ai < winStart) winStart = ai;
          else if (ai >= winStart + windowSize) winStart = ai - windowSize + 1;
        }
        winStart = Math.max(0, Math.min(winStart, N - windowSize));
      }
      setAttr(grid, 'aria-rowcount', String(H + N));
      setAttr(grid, 'aria-colcount', String(cols.length));
      // header and filter rows
      placeChildren(headerRow, cols.map(function (c) { return headerCells[c.key]; }), null);
      if (filterRow) placeChildren(filterRow, cols.map(function (c) { return filterCells[c.key]; }), null);
      cols.forEach(function (c, i) {
        var h = headerCells[c.key];
        setAttr(h, 'aria-colindex', String(i + 1));
        setAttr(h, 'aria-sort', c.sortable ? (sort && sort.col === c.key ? sort.dir : 'none') : null);
        setAttr(h, 'tabindex', active.kind === 'header' && active.col === c.key ? '0' : '-1');
        if (filterRow) {
          setAttr(filterCells[c.key], 'aria-colindex', String(i + 1));
          setAttr(filterCells[c.key], 'tabindex', active.kind === 'filter' && active.col === c.key ? '0' : '-1');
        }
      });
      // data rows
      var wanted = [];
      var keep = {};
      for (var i = winStart; i < Math.min(N, winStart + windowSize); i++) {
        var row = view[i];
        var re = rowEls[row.id];
        if (!re) {
          re = rowEls[row.id] = { el: el('div', { role: 'row', 'data-row': 'data', 'data-row-id': row.id }), cells: {} };
          re.el.style.cssText = 'display:table-row';
        }
        keep[row.id] = true;
        setAttr(re.el, 'aria-rowindex', String(H + i + 1));
        setAttr(re.el, 'aria-selected', mode === 'none' || row.disabled ? null : selected[row.id] ? 'true' : 'false');
        setAttr(re.el, 'aria-disabled', row.disabled ? 'true' : null);
        re.el.style.background = selected[row.id] ? '#dbeafe' : '';
        re.el.style.color = row.disabled ? '#888' : '';
        var cells = [];
        for (var j = 0; j < cols.length; j++) {
          var c = cols[j];
          var cell = re.cells[c.key];
          if (!cell) {
            cell = re.cells[c.key] = el('div', { role: c.rowHeader ? 'rowheader' : 'gridcell', 'data-col': c.key });
            cell.style.cssText = CELL;
          }
          setAttr(cell, 'aria-colindex', String(j + 1));
          setAttr(cell, 'aria-readonly', c.editable && !row.disabled ? null : 'true');
          setAttr(cell, 'tabindex', active.kind === 'data' && active.id === row.id && active.col === c.key ? '0' : '-1');
          if (!(editing && editing.id === row.id && editing.col === c.key)) {
            var text = displayOf(c, row.v[c.key]);
            if (cell.textContent !== text || cell.firstElementChild) cell.textContent = text;
          }
          cells.push(cell);
        }
        placeChildren(re.el, cells, null);
        wanted.push(re.el);
      }
      for (var id in rowEls) {
        if (!keep[id]) {
          if (rowEls[id].el.parentNode) rowEls[id].el.parentNode.removeChild(rowEls[id].el);
          delete rowEls[id];
        }
      }
      if (N === 0) {
        setAttr(emptyCell, 'aria-colspan', String(cols.length));
        emptyCell.textContent = rows.length ? 'No matching rows' : 'No rows';
        if (emptyRow.parentNode !== grid) grid.appendChild(emptyRow);
      } else if (emptyRow.parentNode) emptyRow.parentNode.removeChild(emptyRow);
      placeChildren(grid, wanted, null);
    }
    function focusActive() {
      var cell = cellOfActive();
      if (cell && document.activeElement !== cell) cell.focus();
    }
    /** Recompute, render, and put the focus where the rules say. */
    function refresh(focus) {
      var before = document.activeElement;
      var inFilterInput = before && before.tagName === 'INPUT' && grid.contains(before) && !(editing && before === editing.input);
      recompute();
      render();
      if (focus && !inFilterInput) focusActive();
      else if (inFilterInput && document.activeElement !== before && grid.contains(before)) before.focus();
    }
    function hasFocus() {
      return grid.contains(document.activeElement);
    }
    function setActive(next, focus) {
      active = { kind: next.kind, id: next.kind === 'data' ? next.id : null, col: next.col };
      render();
      if (focus) focusActive();
    }

    // ---- sorting, filtering ----
    function setSort(key, dir, focus) {
      var c = colByKey[key];
      if (!c || !c.sortable) return;
      sort = dir === 'none' ? null : { col: key, dir: dir };
      announce(sort ? 'Sorted by ' + c.label + ', ' + dir : 'Not sorted');
      refresh(focus);
    }
    function cycleSort(key) {
      var c = colByKey[key];
      if (!c.sortable) return;
      var now = sort && sort.col === key ? sort.dir : 'none';
      setSort(key, now === 'none' ? 'ascending' : now === 'ascending' ? 'descending' : 'none', true);
    }
    function announceFilter() {
      announce('Showing ' + view.length + ' of ' + rows.length + (rows.length === 1 ? ' row' : ' rows'));
    }
    function applyFilter(key, text, focus) {
      filters[key] = String(text);
      refresh(focus);
      announceFilter();
    }

    // ---- selection ----
    function count() {
      var n = 0;
      for (var id in selected) n++;
      return n;
    }
    function announceSelection() {
      var n = count();
      announce(n === 0 ? 'No rows selected' : n === 1 ? '1 row selected' : n + ' rows selected');
    }
    function toggleRow(row) {
      if (selected[row.id]) delete selected[row.id];
      else {
        if (mode === 'single') selected = {};
        selected[row.id] = true;
      }
      anchor = row.id;
      render();
      announceSelection();
    }
    function selectRange(fromId) {
      if (anchor === null) anchor = fromId;
      var a = viewIndex[anchor];
      var b = viewIndex[active.id];
      selected = {};
      for (var i = Math.min(a, b); i <= Math.max(a, b); i++) if (!view[i].disabled) selected[view[i].id] = true;
      render();
      announceSelection();
    }
    function selectAll() {
      var ids = view
        .filter(function (r) {
          return !r.disabled;
        })
        .map(function (r) {
          return r.id;
        });
      var same =
        ids.length === count() &&
        ids.every(function (id) {
          return selected[id];
        });
      selected = {};
      if (!same)
        ids.forEach(function (id) {
          selected[id] = true;
        });
      render();
      announceSelection();
    }

    // ---- editing ----
    function validate(c, raw) {
      var text = raw.trim();
      if (c.required && text === '') return { error: c.label + ' is required' };
      if (c.type === 'number') {
        if (text === '') return { value: null };
        if (!NUMBER.test(text)) return { error: c.label + ' must be a number' };
        var n = Number(text);
        if (c.min !== null && n < c.min) return { error: c.label + ' must be at least ' + c.min };
        if (c.max !== null && n > c.max) return { error: c.label + ' must be at most ' + c.max };
        return { value: n };
      }
      if (c.type === 'date') {
        if (text === '') return { value: null };
        if (!isDate(text)) return { error: c.label + ' must be a date (YYYY-MM-DD)' };
        return { value: text };
      }
      if (c.maxLength !== null && text.length > c.maxLength) return { error: c.label + ' must be at most ' + c.maxLength + ' characters' };
      return { value: text };
    }
    function sameValue(a, b) {
      return isEmpty(a) && isEmpty(b) ? true : a === b;
    }
    function store(row, c, value) {
      var changed = !sameValue(row.v[c.key], value);
      row.v[c.key] = value;
      if (changed) announce(isEmpty(value) ? c.label + ' cleared' : c.label + ' set to ' + displayOf(c, value));
    }
    function clearError() {
      if (!editing || !editing.error) return;
      editing.error.parentNode.removeChild(editing.error);
      editing.error = null;
      editing.input.removeAttribute('aria-invalid');
      editing.input.removeAttribute('aria-describedby');
    }
    function startEdit() {
      var row = rowById(active.id);
      var c = colByKey[active.col];
      var cell = cellOfActive();
      var input = el('input', { type: 'text', 'aria-label': c.label, tabindex: '-1' });
      input.style.cssText = 'width:90px;box-sizing:border-box';
      input.value = displayOf(c, row.v[c.key]);
      editing = { id: row.id, col: c.key, input: input, error: null };
      cell.textContent = '';
      cell.appendChild(input);
      input.addEventListener('input', clearError);
      input.addEventListener('blur', function () {
        if (!editing || editing.input !== input) return;
        var r = validate(c, input.value);
        closeEditor();
        if (!('error' in r)) store(row, c, r.value);
        refresh(false);
      });
      input.focus();
      input.select();
    }
    function closeEditor() {
      var e = editing;
      editing = null; // first: removing the focused input may fire blur
      if (e.error && e.error.parentNode) e.error.parentNode.removeChild(e.error);
      if (e.input.parentNode) e.input.parentNode.removeChild(e.input);
    }
    function cancelEdit() {
      if (editing) closeEditor();
    }
    /** Ends an edit as a loss of focus does (13.7): commit when valid, cancel otherwise. */
    function endEditQuietly() {
      if (!editing) return;
      var row = rowById(editing.id);
      var c = colByKey[editing.col];
      var r = validate(c, editing.input.value);
      closeEditor();
      if (!('error' in r)) store(row, c, r.value);
      refresh(false);
    }
    function commitEdit(move) {
      var row = rowById(editing.id);
      var c = colByKey[editing.col];
      var r = validate(c, editing.input.value);
      if ('error' in r) {
        clearError();
        var id;
        do id = 'fernrow-error-' + ++uid;
        while (document.getElementById(id));
        var box = el('span', { 'data-grid-error': '', id: id });
        box.style.cssText = 'color:#b00020;font-size:12px;margin-left:6px';
        box.textContent = r.error;
        editing.input.parentNode.appendChild(box);
        editing.error = box;
        editing.input.setAttribute('aria-invalid', 'true');
        editing.input.setAttribute('aria-describedby', id);
        announce(r.error);
        return;
      }
      closeEditor();
      store(row, c, r.value);
      recompute();
      if (active.kind === 'data' && active.id === row.id) {
        if (move === 'down') {
          var i = viewIndex[row.id];
          if (i + 1 < view.length) active = { kind: 'data', id: view[i + 1].id, col: active.col };
        } else {
          var j = colIndex(active.col) + (move === 'next' ? 1 : -1);
          if (j >= 0 && j < cols.length) active = { kind: 'data', id: row.id, col: cols[j].key };
        }
      }
      render();
      focusActive();
    }

    // ---- deleting, reordering ----
    function removeRow(id, focus) {
      var row = rowById(id);
      if (!row) return false;
      rows.splice(rows.indexOf(row), 1);
      delete selected[id];
      if (anchor === id) anchor = null;
      announce('Row deleted');
      refresh(focus);
      return true;
    }
    function moveColumn(delta) {
      var i = colIndex(active.col);
      var j = i + delta;
      if (j < 0 || j >= cols.length) return;
      var c = cols.splice(i, 1)[0];
      cols.splice(j, 0, c);
      render();
      focusActive();
      announce(c.label + ' moved to position ' + (j + 1) + ' of ' + cols.length);
    }

    // ---- keyboard ----
    function rowSeqIndex() {
      // header = -H, filter = -1 (when present), data rows 0..N-1
      if (active.kind === 'header') return -H;
      if (active.kind === 'filter') return -1;
      return viewIndex[active.id];
    }
    function goSeq(s) {
      if (s < -H || s >= view.length) return;
      if (s >= 0) setActive({ kind: 'data', id: view[s].id, col: active.col }, true);
      else setActive({ kind: s === -H ? 'header' : 'filter', col: active.col }, true);
    }
    function goCol(j) {
      if (j < 0 || j >= cols.length) return;
      setActive({ kind: active.kind, id: active.id, col: cols[j].key }, true);
    }
    function cellKey(e) {
      var key = e.key;
      var ctrl = e.ctrlKey || e.metaKey;
      var onData = active.kind === 'data';
      var row = onData ? rowById(active.id) : null;
      if (e.altKey) return;
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        if (ctrl) return;
        e.preventDefault();
        var before = active;
        goSeq(rowSeqIndex() + (key === 'ArrowDown' ? 1 : -1));
        if (e.shiftKey && mode === 'multiple' && before.kind === 'data' && active.kind === 'data') selectRange(before.id);
      } else if (key === 'ArrowLeft' || key === 'ArrowRight') {
        var delta = (key === 'ArrowRight' ? 1 : -1) * (rtl ? -1 : 1);
        if (ctrl && e.shiftKey) {
          e.preventDefault();
          if (active.kind === 'header') moveColumn(delta);
        } else if (!ctrl) {
          e.preventDefault();
          goCol(colIndex(active.col) + delta);
        }
      } else if (key === 'Home' || key === 'End') {
        e.preventDefault();
        if (!ctrl) goCol(key === 'Home' ? 0 : cols.length - 1);
        else if (view.length) setActive({ kind: 'data', id: view[key === 'Home' ? 0 : view.length - 1].id, col: cols[key === 'Home' ? 0 : cols.length - 1].key }, true);
      } else if (key === 'PageDown' || key === 'PageUp') {
        e.preventDefault();
        if (!view.length) return;
        var i = onData ? viewIndex[active.id] : -1;
        if (key === 'PageDown') goSeq(Math.min(i + pageSize, view.length - 1));
        else if (onData) goSeq(Math.max(i - pageSize, 0));
      } else if (key === 'Enter' || key === 'F2') {
        e.preventDefault();
        if (active.kind === 'header') {
          if (key === 'Enter') cycleSort(active.col);
        } else if (active.kind === 'filter') filterInputs[active.col].focus();
        else {
          var c = colByKey[active.col];
          if (!c.editable || row.disabled) return;
          if (c.type === 'boolean') {
            store(row, c, !(row.v[c.key] === true));
            refresh(true);
          } else startEdit();
        }
      } else if (key === ' ' || key === 'Spacebar') {
        e.preventDefault();
        if (active.kind === 'header') cycleSort(active.col);
        else if (onData && mode !== 'none' && !row.disabled) toggleRow(row);
      } else if (key === 'Escape') {
        e.preventDefault();
        if (onData && mode !== 'none' && count() > 0) {
          selected = {};
          anchor = null;
          render();
          announceSelection();
        }
      } else if (key === 'Delete') {
        e.preventDefault();
        if (onData && deletable && !row.disabled) removeRow(row.id, true);
      } else if ((key === 'a' || key === 'A') && ctrl && !e.shiftKey) {
        if (mode !== 'multiple') return;
        e.preventDefault();
        selectAll();
      }
    }
    function editorKey(e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitEdit('down');
      } else if (e.key === 'Tab') {
        e.preventDefault();
        commitEdit(e.shiftKey ? 'previous' : 'next');
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeEditor();
        render();
        focusActive();
      }
    }
    function filterKey(e, input) {
      var key = input.parentNode.getAttribute('data-col');
      if (e.key === 'Enter') {
        e.preventDefault();
        filterCells[key].focus();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (input.value !== '') {
          input.value = '';
          applyFilter(key, '', false);
        } else filterCells[key].focus();
      }
    }
    function cellOf(node) {
      while (node && node !== grid) {
        if (node.nodeType === 1 && node.hasAttribute('data-col') && node.parentNode && node.parentNode.hasAttribute('data-row')) return node;
        node = node.parentNode;
      }
      return null;
    }
    function nameOf(cell) {
      var kind = cell.parentNode.getAttribute('data-row');
      return { kind: kind, id: kind === 'data' ? cell.parentNode.getAttribute('data-row-id') : null, col: cell.getAttribute('data-col') };
    }
    grid.addEventListener('keydown', function (e) {
      if (destroyed) return;
      var t = e.target;
      if (t.tagName === 'INPUT') {
        if (editing && t === editing.input) editorKey(e);
        else filterKey(e, t);
        return;
      }
      if (cellOf(t) === t) cellKey(e);
    });
    grid.addEventListener('focusin', function (e) {
      var cell = cellOf(e.target);
      if (!cell) return;
      var n = nameOf(cell);
      if (n.kind === active.kind && n.id === active.id && n.col === active.col) return;
      if (n.kind === 'data' && viewIndex[n.id] === undefined) return;
      active = n;
      render();
    });
    function pointer(e) {
      var t = e.target;
      var cell = cellOf(t);
      if (!cell) return false;
      var inEditor = editing && cell === (rowEls[editing.id] && rowEls[editing.id].cells[editing.col]);
      if (inEditor) return false;
      var n = nameOf(cell);
      endEditQuietly();
      if (t.tagName === 'INPUT') return false; // a filter input: the browser focuses it, focusin makes its cell active
      if (n.kind === 'data' && viewIndex[n.id] === undefined) return true;
      var previous = active;
      setActive(n, true);
      if (n.kind === 'header') cycleSort(n.col);
      else if (n.kind === 'data' && mode !== 'none') {
        var row = rowById(n.id);
        if (row.disabled) return true;
        if (e.ctrlKey || e.metaKey) toggleRow(row);
        else if (e.shiftKey && mode === 'multiple') selectRange(previous.kind === 'data' ? previous.id : n.id);
      }
      return true;
    }
    grid.addEventListener('mousedown', function (e) {
      if (destroyed || e.button !== 0) return;
      mouseHandled = true;
      if (pointer(e)) e.preventDefault(); // the focus is already where it belongs; no text selection
    });
    grid.addEventListener('click', function (e) {
      // A click without a mousedown (assistive technology, element.click()).
      if (!destroyed && !mouseHandled && e.button === 0) pointer(e);
      mouseHandled = false;
    });

    // ---- start ----
    rows = copyRows(options.rows);
    recompute();
    render();

    function apiCall(fn) {
      return function () {
        if (destroyed) return undefined;
        var had = hasFocus();
        cancelEdit();
        return fn.apply(null, [had].concat([].slice.call(arguments)));
      };
    }
    return {
      getState: function () {
        var f = {};
        cols.forEach(function (c) {
          var text = filters[c.key].trim();
          if (text !== '') f[c.key] = text;
        });
        return {
          active: { kind: active.kind, id: active.id, col: active.col },
          sort: sort ? { col: sort.col, dir: sort.dir } : null,
          filters: f,
          selected: rows
            .filter(function (r) {
              return selected[r.id];
            })
            .map(function (r) {
              return r.id;
            }),
          anchor: anchor,
          editing: editing ? { id: editing.id, col: editing.col } : null,
          columns: cols.map(function (c) {
            return c.key;
          }),
          viewCount: view.length,
          totalCount: rows.length,
        };
      },
      getViewIds: function () {
        return view.map(function (r) {
          return r.id;
        });
      },
      getRows: function () {
        return rows.map(function (r) {
          var out = { id: r.id };
          cols.forEach(function (c) {
            out[c.key] = r.v[c.key];
          });
          if (r.disabled) out.disabled = true;
          return out;
        });
      },
      setRows: apiCall(function (had, list) {
        rows = copyRows(list);
        var next = {};
        rows.forEach(function (r) {
          if (selected[r.id] && !r.disabled) next[r.id] = true;
        });
        selected = next;
        refresh(had);
      }),
      deleteRow: apiCall(function (had, id) {
        return removeRow(id, had);
      }),
      setFilter: apiCall(function (had, key, text) {
        if (!colByKey[key]) return;
        if (filterInputs[key]) filterInputs[key].value = String(text);
        applyFilter(key, text, had);
      }),
      clearFilters: apiCall(function (had) {
        cols.forEach(function (c) {
          filters[c.key] = '';
          if (filterInputs[c.key]) filterInputs[c.key].value = '';
        });
        refresh(had);
        announceFilter();
      }),
      sort: apiCall(function (had, key, dir) {
        if (dir !== 'ascending' && dir !== 'descending' && dir !== 'none') return;
        setSort(key, dir, had);
      }),
      setActive: apiCall(function (had, target, col) {
        if (!colByKey[col]) return;
        if (target === 'header') setActive({ kind: 'header', col: col }, had);
        else if (target === 'filter') {
          if (hasFilterRow) setActive({ kind: 'filter', col: col }, had);
        } else if (target && viewIndex[target.id] !== undefined) setActive({ kind: 'data', id: target.id, col: col }, had);
        else if (had) {
          render();
          focusActive();
        }
      }),
      focus: function () {
        if (!destroyed) focusActive();
      },
      destroy: function () {
        destroyed = true;
        editing = null;
        container.textContent = '';
      },
    };
  }

  window.Grid = { mount: mount };
})();
