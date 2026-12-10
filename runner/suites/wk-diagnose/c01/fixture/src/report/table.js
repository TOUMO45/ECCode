'use strict';
// A plain text table: columns padded to their widest cell; numbers right-aligned.

function table(headers, rows, { align = [] } = {}) {
  const cells = [headers, ...rows].map((r) => r.map((c) => (c === null || c === undefined ? '' : String(c))));
  const widths = headers.map((_, i) => Math.max(...cells.map((r) => (r[i] || '').length)));
  const fmt = (r) =>
    r
      .map((c, i) => (align[i] === 'right' ? c.padStart(widths[i]) : c.padEnd(widths[i])))
      .join('  ')
      .trimEnd();
  const rule = widths.map((w) => '-'.repeat(w)).join('  ');
  return [fmt(cells[0]), rule, ...cells.slice(1).map(fmt)].join('\n');
}

module.exports = { table };
