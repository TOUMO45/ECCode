/* A hasty build, for calibration only: a table with roles, arrow keys, a simple sort and a simple filter.
   No window, no selection ranges, no editing rules, no announcements beyond sort. Not part of the task. */
(function () {
  'use strict';
  function mount(container, options) {
    var cols = options.columns.slice();
    var rows = (options.rows || []).slice();
    var sort = null;
    var filters = {};
    var active = { kind: 'header', id: null, col: cols[0].key };
    var selected = {};
    container.innerHTML = '';
    var grid = document.createElement('div');
    grid.setAttribute('role', 'grid');
    grid.setAttribute('aria-label', options.label || 'Data grid');
    grid.setAttribute('dir', options.dir || 'ltr');
    grid.style.display = 'table';
    var live = document.createElement('div');
    live.setAttribute('data-grid-live', '');
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    live.setAttribute('aria-atomic', 'true');
    container.appendChild(grid);
    container.appendChild(live);
    function text(c, v) {
      if (v === null || v === undefined || v === '') return '';
      if (c.type === 'boolean') return v ? 'Yes' : 'No';
      return String(v);
    }
    function view() {
      var list = rows.filter(function (r) {
        return cols.every(function (c) {
          var f = (filters[c.key] || '').trim().toLowerCase();
          return !f || text(c, r[c.key]).toLowerCase().indexOf(f) >= 0;
        });
      });
      if (sort) {
        list.sort(function (a, b) {
          var x = a[sort.col];
          var y = b[sort.col];
          return (x < y ? -1 : x > y ? 1 : 0) * (sort.dir === 'ascending' ? 1 : -1);
        });
      }
      return list;
    }
    function cell(role, key, i, content, isActive) {
      var d = document.createElement('div');
      d.setAttribute('role', role);
      d.setAttribute('data-col', key);
      d.setAttribute('aria-colindex', String(i + 1));
      d.setAttribute('tabindex', isActive ? '0' : '-1');
      d.style.cssText = 'display:table-cell;padding:3px 8px;min-width:60px;height:20px;border:1px solid #ccc';
      d.textContent = content;
      return d;
    }
    function render(focus) {
      var v = view();
      grid.innerHTML = '';
      grid.setAttribute('aria-rowcount', String(2 + v.length));
      grid.setAttribute('aria-colcount', String(cols.length));
      var hr = document.createElement('div');
      hr.setAttribute('role', 'row');
      hr.setAttribute('data-row', 'header');
      hr.setAttribute('aria-rowindex', '1');
      hr.style.display = 'table-row';
      cols.forEach(function (c, i) {
        var h = cell('columnheader', c.key, i, c.label, active.kind === 'header' && active.col === c.key);
        if (c.sortable !== false) h.setAttribute('aria-sort', sort && sort.col === c.key ? sort.dir : 'none');
        hr.appendChild(h);
      });
      grid.appendChild(hr);
      var fr = document.createElement('div');
      fr.setAttribute('role', 'row');
      fr.setAttribute('data-row', 'filter');
      fr.setAttribute('aria-rowindex', '2');
      fr.style.display = 'table-row';
      cols.forEach(function (c, i) {
        var f = cell('gridcell', c.key, i, '', active.kind === 'filter' && active.col === c.key);
        var input = document.createElement('input');
        input.type = 'text';
        input.setAttribute('aria-label', 'Filter ' + c.label);
        input.setAttribute('tabindex', '-1');
        input.value = filters[c.key] || '';
        input.addEventListener('input', function () {
          filters[c.key] = input.value;
          render(false);
        });
        f.appendChild(input);
        fr.appendChild(f);
      });
      grid.appendChild(fr);
      v.forEach(function (r, ri) {
        var row = document.createElement('div');
        row.setAttribute('role', 'row');
        row.setAttribute('data-row', 'data');
        row.setAttribute('data-row-id', r.id);
        row.setAttribute('aria-rowindex', String(ri + 3));
        row.setAttribute('aria-selected', selected[r.id] ? 'true' : 'false');
        row.style.display = 'table-row';
        cols.forEach(function (c, i) {
          row.appendChild(cell('gridcell', c.key, i, text(c, r[c.key]), active.kind === 'data' && active.id === r.id && active.col === c.key));
        });
        grid.appendChild(row);
      });
      if (focus) {
        var a = grid.querySelector('[tabindex="0"]');
        if (a) a.focus();
      }
    }
    grid.addEventListener('keydown', function (e) {
      if (e.target.tagName === 'INPUT') return;
      var v = view();
      var seq = [{ kind: 'header', id: null }, { kind: 'filter', id: null }].concat(
        v.map(function (r) {
          return { kind: 'data', id: r.id };
        }),
      );
      var ri = active.kind === 'header' ? 0 : active.kind === 'filter' ? 1 : 2 + v.findIndex(function (r) { return r.id === active.id; });
      var ci = cols.findIndex(function (c) { return c.key === active.col; });
      if (e.key === 'ArrowDown') ri = Math.min(ri + 1, seq.length - 1);
      else if (e.key === 'ArrowUp') ri = Math.max(ri - 1, 0);
      else if (e.key === 'ArrowRight') ci = Math.min(ci + 1, cols.length - 1);
      else if (e.key === 'ArrowLeft') ci = Math.max(ci - 1, 0);
      else if (e.key === 'Home') ci = 0;
      else if (e.key === 'End') ci = cols.length - 1;
      else if (e.key === 'Enter' && active.kind === 'header') {
        var d = sort && sort.col === active.col ? sort.dir : 'none';
        sort = d === 'none' ? { col: active.col, dir: 'ascending' } : d === 'ascending' ? { col: active.col, dir: 'descending' } : null;
        live.textContent = sort ? 'Sorted by ' + cols[ci].label + ', ' + sort.dir : 'Not sorted';
      } else if (e.key === ' ' && active.kind === 'data') {
        if (selected[active.id]) delete selected[active.id];
        else selected[active.id] = true;
      } else return;
      e.preventDefault();
      active = { kind: seq[ri].kind, id: seq[ri].id, col: cols[ci].key };
      render(true);
    });
    grid.addEventListener('click', function (e) {
      var c = e.target.closest('[data-col]');
      if (!c || e.target.tagName === 'INPUT') return;
      var row = c.parentNode;
      active = { kind: row.getAttribute('data-row'), id: row.getAttribute('data-row-id'), col: c.getAttribute('data-col') };
      render(true);
    });
    render(false);
    return {
      getState: function () {
        return {
          active: active,
          sort: sort,
          filters: filters,
          selected: rows.filter(function (r) { return selected[r.id]; }).map(function (r) { return r.id; }),
          anchor: null,
          editing: null,
          columns: cols.map(function (c) { return c.key; }),
          viewCount: view().length,
          totalCount: rows.length,
        };
      },
      getViewIds: function () { return view().map(function (r) { return r.id; }); },
      getRows: function () { return rows; },
      setRows: function (list) { rows = list.slice(); render(false); },
      deleteRow: function (id) { rows = rows.filter(function (r) { return r.id !== id; }); render(false); return true; },
      setFilter: function (key, t) { filters[key] = t; render(false); },
      clearFilters: function () { filters = {}; render(false); },
      sort: function (key, dir) { sort = dir === 'none' ? null : { col: key, dir: dir }; render(false); },
      setActive: function (target, col) {
        active = target === 'header' || target === 'filter' ? { kind: target, id: null, col: col } : { kind: 'data', id: target.id, col: col };
        render(false);
      },
      focus: function () {
        var a = grid.querySelector('[tabindex="0"]');
        if (a) a.focus();
      },
      destroy: function () { container.innerHTML = ''; },
    };
  }
  window.Grid = { mount: mount };
})();
