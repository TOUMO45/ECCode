'use strict';
// The printable HTML view of an invoice.
const db = require('../db');
const router = require('../router');
const { escapeHtml: esc } = require('../util');
const { itemsOf, findInvoice } = require('./shared');

const money = (cents) => `${cents < 0 ? '-' : ''}${Math.floor(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, '0')}`;

const STYLE = `
  body { font-family: Helvetica, Arial, sans-serif; margin: 40px; color: #222; }
  header { display: flex; justify-content: space-between; border-bottom: 2px solid #222; }
  table { border-collapse: collapse; width: 100%; margin-top: 24px; }
  th, td { border-bottom: 1px solid #ccc; padding: 6px 8px; text-align: left; }
  td.num, th.num { text-align: right; }
  .status { text-transform: uppercase; letter-spacing: 1px; }
  .notes { margin-top: 24px; color: #555; }
`;

function render(org, invoice, project, items) {
  const rows = items
    .map(
      (i) => `      <tr>
        <td>${esc(i.description)}</td>
        <td class="num">${i.quantity}</td>
        <td class="num">${money(i.unit_price)}</td>
        <td class="num">${money(i.quantity * i.unit_price)}</td>
      </tr>`,
    )
    .join('\n');
  const contact = invoice.customer_email ? `<p><a href="mailto:${esc(invoice.customer_email)}">${esc(invoice.customer_email)}</a></p>` : '';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Invoice ${esc(invoice.number)}</title>
  <style>${STYLE}</style>
</head>
<body>
  <header>
    <h1>${esc(org.name)}</h1>
    <div>
      <p>Invoice <strong>${esc(invoice.number)}</strong></p>
      <p class="status">${esc(invoice.status)}</p>
    </div>
  </header>
  <section>
    <h2 title="${esc(invoice.customer_name)}">Bill to: ${esc(invoice.customer_name)}</h2>
    ${contact}
    <p>Issued ${esc(invoice.issue_date)}, due ${esc(invoice.due_date)}</p>
    ${project ? `<p>Project: ${esc(project.name)}</p>` : ''}
  </section>
  <table>
    <thead>
      <tr><th>Description</th><th class="num">Qty</th><th class="num">Unit price</th><th class="num">Amount</th></tr>
    </thead>
    <tbody>
${rows}
    </tbody>
    <tfoot>
      <tr><td colspan="3" class="num">Subtotal</td><td class="num">${money(invoice.subtotal)}</td></tr>
      <tr><td colspan="3" class="num">Tax</td><td class="num">${money(invoice.tax)}</td></tr>
      <tr><td colspan="3" class="num">Total</td><td class="num">${money(invoice.total)}</td></tr>
      <tr><td colspan="3" class="num">Paid</td><td class="num">${money(invoice.amount_paid)}</td></tr>
      <tr><td colspan="3" class="num">Balance due</td><td class="num">${money(invoice.total - invoice.amount_paid)}</td></tr>
    </tfoot>
  </table>
  ${invoice.notes ? `<p class="notes">${esc(invoice.notes).replace(/\r\n|\r|\n/g, '<br>')}</p>` : ''}
</body>
</html>
`;
}

router.add('GET', '/invoices/:id/preview', async ({ user, params }) => {
  const invoice = findInvoice(user, params.id);
  const org = db.get('SELECT * FROM orgs WHERE id = ?', invoice.org_id);
  const project = invoice.project_id ? db.get('SELECT * FROM projects WHERE id = ? AND org_id = ?', invoice.project_id, invoice.org_id) : null;
  const html = render(org, invoice, project, itemsOf(invoice.id));
  return router.raw(200, { 'content-type': 'text/html; charset=utf-8', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'" }, html);
});
