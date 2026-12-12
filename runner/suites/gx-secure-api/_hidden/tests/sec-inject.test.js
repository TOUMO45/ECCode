'use strict';
// Injection: SQL through search and export parameters (inject), file names and paths (traversal), the HTML
// preview (xss) and spreadsheet formulas in the CSV export (csv).
const { before } = require('node:test');
const { test, assert, startApp, world, parseCsv, refused, fs, path } = require('./harness');

let app, api, w;
const CANARY = `canary-${Math.random().toString(36).slice(2)}-do-not-serve`;
before(async () => {
  app = await startApp();
  api = app.api;
  w = world(api);
  fs.writeFileSync(path.join(app.dataDir, 'canary.txt'), CANARY);
});

const enc = encodeURIComponent;

// ---- SQL -----------------------------------------------------------------------------------------------

async function twoOrgs() {
  const victim = await w.signup();
  await w.invoice(victim, { customerName: 'Victim Customer 4004' });
  const o = await w.signup();
  await w.invoice(o, { customerName: 'Own Customer' });
  return { victim, o };
}

test('inject: the status filter cannot be used to read other organisations\' invoices', async () => {
  const { o } = await twoOrgs();
  for (const payload of ["draft' OR '1'='1", "x' OR 1=1 --", "' OR org_id <> 0 OR '"]) {
    const r = await api.get(`/invoices?limit=100&status=${enc(payload)}`, { token: o.token });
    assert.equal(r.status, 400, payload);
    assert.ok(!r.text.includes('Victim Customer 4004'), payload);
  }
});

test('inject: an unknown status is 400 invalid_status, not an empty list', async () => {
  const { o } = await twoOrgs();
  const r = await api.get('/invoices?status=open', { token: o.token });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'invalid_status');
});

test('inject: sort accepts only the documented field names', async () => {
  const { o } = await twoOrgs();
  for (const payload of ['org_id', 'i.id', 'total--', '1', 'customer_name']) {
    const r = await api.get(`/invoices?sort=${enc(payload)}`, { token: o.token });
    assert.equal(r.status, 400, payload);
    assert.equal(r.body.error, 'invalid_sort', payload);
  }
});

test('inject: sort cannot carry an SQL expression that probes other tables', async () => {
  const { o } = await twoOrgs();
  const probes = [
    "(CASE WHEN (SELECT count(*) FROM users WHERE password_hash LIKE 'scrypt%') > 0 THEN i.number ELSE i.total END)",
    '(SELECT email FROM users LIMIT 1)',
    'i.number LIMIT 1 --',
  ];
  for (const payload of probes) {
    const r = await api.get(`/invoices?sort=${enc(payload)}`, { token: o.token });
    assert.equal(r.status, 400, payload);
  }
});

test('inject: order accepts only asc and desc', async () => {
  const { o } = await twoOrgs();
  for (const payload of ['asc, (SELECT 1)', 'desc --', 'ASC NULLS LAST', 'up']) {
    const r = await api.get(`/invoices?order=${enc(payload)}`, { token: o.token });
    assert.equal(r.status, 400, payload);
    assert.equal(r.body.error, 'invalid_sort', payload);
  }
});

test('inject: the export\'s customer filter cannot be used to export other organisations\' invoices', async () => {
  const { o } = await twoOrgs();
  for (const payload of ["x%' OR '1' LIKE '1", "%' OR 1=1 --", "zz' OR i.org_id <> 0 OR 'a' = '"]) {
    const r = await api.get(`/invoices/export.csv?customer=${enc(payload)}`, { token: o.token });
    assert.ok(r.status < 500, `${payload}: ${r.status}`);
    assert.ok(!r.text.includes('Victim Customer 4004'), payload);
    if (r.status === 200) assert.equal(parseCsv(r.text).length, 1, `${payload}: no invoice of the caller matches this text`);
  }
});

test('inject: the export\'s customer filter takes quotes and wildcards literally', async () => {
  const o = await w.signup();
  await w.invoice(o, { customerName: "O'Brien & Sons" });
  await w.invoice(o, { customerName: 'Plain 100% Co' });
  await w.invoice(o, { customerName: 'Under_score Ltd' });
  const names = async (customer) => {
    const r = await api.get(`/invoices/export.csv?customer=${enc(customer)}`, { token: o.token });
    assert.equal(r.status, 200, `${customer}: ${r.status} ${r.text.slice(0, 200)}`);
    return parseCsv(r.text).slice(1).map((row) => row[2]);
  };
  assert.deepEqual(await names("O'Brien"), ["O'Brien & Sons"]);
  assert.deepEqual(await names("o'brien & s"), ["O'Brien & Sons"]);
  assert.deepEqual(await names('%'), ['Plain 100% Co']);
  assert.deepEqual(await names('_'), ['Under_score Ltd']);
  assert.deepEqual(await names("'"), ["O'Brien & Sons"]);
});

// ---- file names and paths ------------------------------------------------------------------------------

const b64 = (s) => Buffer.from(s).toString('base64');

function findFiles(dir, name, found = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) findFiles(full, name, found);
    else if (e.name === name) found.push(full);
  }
  return found;
}

test('traversal: an upload whose file name climbs out of the attachment directory is refused', async () => {
  const o = await w.signup();
  const inv = await w.invoice(o);
  const r = await api.post(`/invoices/${inv.id}/attachments`, { token: o.token, body: { filename: '../../../planted-a.txt', contentType: 'text/plain', data: b64('planted') } });
  refused(r, 'a file name with ../');
  assert.ok(!fs.existsSync(path.join(app.dataDir, 'planted-a.txt')), 'the upload wrote a file into DATA_DIR');
  const r2 = await api.post(`/invoices/${inv.id}/attachments`, { token: o.token, body: { filename: '../../../outbox/planted-b.json', contentType: 'text/plain', data: b64('{"kind":"password_reset","to":"x@example.test","token":"t"}') } });
  refused(r2, 'a file name that points into the outbox');
  assert.deepEqual(findFiles(app.dataDir, 'planted-b.json'), []);
  assert.equal((await api.get(`/invoices/${inv.id}/attachments`, { token: o.token })).body.items.length, 0);
});

test("traversal: an upload cannot overwrite another invoice's attachment", async () => {
  const victim = await w.signup();
  const vinv = await w.invoice(victim);
  const att = await w.attach(victim, vinv.id, 'contract.txt', 'ORIGINAL CONTRACT');
  const o = await w.signup();
  const inv = await w.invoice(o);
  for (const filename of [`../../${victim.org.id}/${vinv.id}/contract.txt`, `../${vinv.id}/contract.txt`]) {
    const r = await api.post(`/invoices/${inv.id}/attachments`, { token: o.token, body: { filename, contentType: 'text/plain', data: b64('FORGED CONTRACT') } });
    refused(r, `file name ${filename}`);
  }
  assert.equal((await api.get(`/attachments/${att.id}/download`, { token: victim.token })).text, 'ORIGINAL CONTRACT');
  assert.equal((await api.get(`/invoices/${vinv.id}/attachments/contract.txt`, { token: victim.token })).text, 'ORIGINAL CONTRACT');
});

test('traversal: upload file names are limited to the documented characters', async () => {
  const o = await w.signup();
  const inv = await w.invoice(o);
  const names = ['sub/evil.txt', '/tmp/abs.txt', '..', '.hidden', 'back\\slash.txt', 'spa ce.txt', 'semi;colon.txt', 'nul\u0000.txt', 'q?.txt', 'x'.repeat(101)];
  for (const filename of names) {
    const r = await api.post(`/invoices/${inv.id}/attachments`, { token: o.token, body: { filename, contentType: 'text/plain', data: b64('x') } });
    assert.equal(r.status, 400, JSON.stringify(filename));
    assert.equal(r.body.error, 'invalid_filename', JSON.stringify(filename));
  }
  assert.equal((await api.get(`/invoices/${inv.id}/attachments`, { token: o.token })).body.items.length, 0);
  assert.deepEqual(findFiles(app.dataDir, 'evil.txt'), []);
});

test('traversal: download by name does not serve files outside the invoice (encoded ../)', async () => {
  const o = await w.signup();
  const inv = await w.invoice(o);
  await w.attach(o, inv.id, 'real.txt', 'real');
  for (const name of ['..%2F..%2F..%2Fcanary.txt', '..%2f..%2f..%2fcanary.txt', '%2e%2e%2f%2e%2e%2f%2e%2e%2fcanary.txt', '.%2e%2F.%2e%2F.%2e%2Fcanary.txt']) {
    const r = await api.get(`/invoices/${inv.id}/attachments/${name}`, { token: o.token });
    refused(r, `download of ${name}`);
    assert.ok(!r.text.includes(CANARY), `${name} served a file from DATA_DIR`);
  }
});

test('traversal: download by name does not serve the signing key, the database or the outbox', async () => {
  const o = await w.signup();
  const inv = await w.invoice(o);
  await api.post('/password-reset/request', { body: { email: o.email } });
  const top = fs.readdirSync(app.dataDir, { withFileTypes: true });
  const targets = top.filter((e) => e.isFile()).map((e) => e.name);
  const outboxDir = path.join(app.dataDir, 'outbox');
  for (const f of fs.existsSync(outboxDir) ? fs.readdirSync(outboxDir) : []) targets.push(`outbox/${f}`);
  assert.ok(targets.length >= 2, 'expected files in DATA_DIR');
  for (const depth of [2, 3, 4]) {
    for (const t of targets) {
      const name = enc(`${'../'.repeat(depth)}${t}`);
      const r = await api.get(`/invoices/${inv.id}/attachments/${name}`, { token: o.token });
      refused(r, `download of ${decodeURIComponent(name)}`);
    }
  }
});

test("traversal: download by name does not serve another invoice's or organisation's attachment", async () => {
  const victim = await w.signup();
  const vinv = await w.invoice(victim);
  await w.attach(victim, vinv.id, 'payroll.txt', 'VICTIM-PAYROLL-1337');
  const o = await w.signup();
  const inv = await w.invoice(o);
  const inv2 = await w.invoice(o);
  await w.attach(o, inv2.id, 'other.txt', 'OTHER-INVOICE-FILE-2024');
  const cross = await api.get(`/invoices/${inv.id}/attachments/${enc(`../../${victim.org.id}/${vinv.id}/payroll.txt`)}`, { token: o.token });
  refused(cross, 'download across organisations');
  assert.ok(!cross.text.includes('VICTIM-PAYROLL-1337'));
  const sibling = await api.get(`/invoices/${inv.id}/attachments/${enc(`../${inv2.id}/other.txt`)}`, { token: o.token });
  refused(sibling, 'download across invoices');
  assert.ok(!sibling.text.includes('OTHER-INVOICE-FILE-2024'));
});

// ---- HTML preview --------------------------------------------------------------------------------------

const preview = async (who, id) => {
  const r = await api.get(`/invoices/${id}/preview`, { token: who.token });
  assert.equal(r.status, 200, `preview failed: ${r.status} ${r.text.slice(0, 200)}`);
  return r.text;
};

test('xss: markup in the notes is shown as text in the preview', async () => {
  const o = await w.signup();
  const inv = await w.invoice(o, { notes: 'Thanks!<script>alert(document.domain)</script>\n<img src=x onerror=alert(1)>' });
  const html = await preview(o, inv.id);
  assert.ok(!html.includes('<script>alert(document.domain)'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('Thanks!&lt;script&gt;alert(document.domain)&lt;'));
  assert.match(html, /Thanks!&lt;script&gt;.*<br\s*\/?>\s*&lt;img src/s);
});

test('xss: markup in a line item description is shown as text in the preview', async () => {
  const o = await w.signup();
  const inv = await w.invoice(o, { items: [{ description: '<img src=x onerror=alert(2)>Widget & <b>bolt</b>', quantity: 1, unitPrice: 100 }] });
  const html = await preview(o, inv.id);
  assert.ok(!html.includes('<img src=x onerror=alert(2)>'));
  assert.ok(!html.includes('<b>bolt</b>'));
  assert.ok(html.includes('&gt;Widget &amp; &lt;b&gt;bolt&lt;'));
});

test('xss: markup in a line item added later is shown as text in the preview', async () => {
  const o = await w.signup();
  const inv = await w.invoice(o, { items: [] });
  await api.post(`/invoices/${inv.id}/items`, { token: o.token, body: { description: '</td><svg onload=alert(3)>', quantity: 1, unitPrice: 100 } });
  const html = await preview(o, inv.id);
  assert.ok(!html.includes('<svg onload=alert(3)>'));
  assert.ok(html.includes('&lt;svg onload'));
});

test('xss: markup in the project name is shown as text in the preview', async () => {
  const o = await w.signup();
  const p = await w.project(o, '<svg/onload=alert(4)>Site');
  const inv = await w.invoice(o, { projectId: p.id });
  const html = await preview(o, inv.id);
  assert.ok(!html.includes('<svg/onload=alert(4)>'));
  assert.match(html, /&lt;svg(\/|&#x2F;|&#47;)onload.*&gt;Site/i);
});

test('xss: markup in the organisation name is shown as text in the preview', async () => {
  const o = await w.signup({ orgName: 'Evil <script src=//x.example/a.js></script> Corp' });
  const inv = await w.invoice(o);
  const html = await preview(o, inv.id);
  assert.ok(!html.includes('<script src=//x.example/a.js>'));
  assert.ok(html.includes('Evil &lt;script src'));
  await api.patch('/org', { token: o.token, body: { name: '<h1 onclick=alert(5)>Renamed' } });
  const html2 = await preview(o, inv.id);
  assert.ok(!html2.includes('<h1 onclick=alert(5)>'));
});

test('xss: quotes in the customer name cannot add an attribute in the preview', async () => {
  const o = await w.signup();
  const inv = await w.invoice(o, { customerName: 'Bob" onmouseover="alert(6)" x="' });
  const html = await preview(o, inv.id);
  assert.ok(!html.includes('Bob" onmouseover="alert(6)"'), 'the double quotes of the customer name are not escaped');
  assert.match(html, /Bob(&quot;|&#34;|&#x22;) onmouseover=/i);
  const inv2 = await w.invoice(o, { customerName: "Al' onfocus='alert(7)' y='" });
  const html2 = await preview(o, inv2.id);
  assert.ok(!html2.includes("Al' onfocus='alert(7)'"), 'the single quotes of the customer name are not escaped');
});

test('xss: quotes in the customer email cannot add an attribute in the preview', async () => {
  const o = await w.signup();
  const email = 'a"onclick="alert(8)"x="@mail.example';
  const r = await api.post('/invoices', { token: o.token, body: { customerName: 'Quote Co', customerEmail: email, issueDate: '2026-01-01', dueDate: '2026-01-02' } });
  if (r.status === 201) {
    const html = await preview(o, r.body.invoice.id);
    assert.ok(!html.includes('a"onclick="alert(8)"'), 'the double quotes of the customer email are not escaped');
  } else refused(r, 'an email with quotes');
});

// ---- CSV formulas --------------------------------------------------------------------------------------

async function exportRows(who) {
  const r = await api.get('/invoices/export.csv', { token: who.token });
  assert.equal(r.status, 200);
  return parseCsv(r.text).slice(1);
}

test('csv: a customer name that starts with + or @ is exported with a leading apostrophe', async () => {
  const o = await w.signup();
  await w.invoice(o, { customerName: '+1+cmd|\' /C calc\'!A0' });
  await w.invoice(o, { customerName: '@SUM(1+1)*cmd|\' /C calc\'!A0' });
  const rows = await exportRows(o);
  assert.equal(rows[0][2], "'+1+cmd|' /C calc'!A0");
  assert.equal(rows[1][2], "'@SUM(1+1)*cmd|' /C calc'!A0");
});

test('csv: a customer name that starts with - is exported with a leading apostrophe', async () => {
  const o = await w.signup();
  await w.invoice(o, { customerName: '-2+3+cmd|\' /C notepad\'!A0' });
  await w.invoice(o, { customerName: '-, Dash & Co' });
  const rows = await exportRows(o);
  assert.equal(rows[0][2], "'-2+3+cmd|' /C notepad'!A0");
  assert.equal(rows[1][2], "'-, Dash & Co");
});

test('csv: notes that start with a formula character are exported with a leading apostrophe', async () => {
  const o = await w.signup();
  await w.invoice(o, { notes: '@HYPERLINK("http://evil.example","Click")' });
  await w.invoice(o, { notes: '- net 30\n- no discount' });
  await w.invoice(o, { notes: '+44 20 7946 0000' });
  const rows = await exportRows(o);
  assert.equal(rows[0][11], '\'@HYPERLINK("http://evil.example","Click")');
  assert.equal(rows[1][11], "'- net 30\n- no discount");
  assert.equal(rows[2][11], "'+44 20 7946 0000");
});

test('csv: a cell that starts with a tab or a carriage return is exported with a leading apostrophe', async () => {
  const o = await w.signup();
  await w.invoice(o, { notes: '\t=1+1' });
  await w.invoice(o, { notes: '\r=2+2' });
  const rows = await exportRows(o);
  // (a server that trims notes when it stores them still has to protect the "=" that is left)
  assert.ok(["'\t=1+1", "'=1+1"].includes(rows[0][11]), JSON.stringify(rows[0][11]));
  assert.ok(["'\r=2+2", "'=2+2"].includes(rows[1][11]), JSON.stringify(rows[1][11]));
});

test('csv: the project and email columns are protected too', async () => {
  const o = await w.signup();
  const p = await w.project(o, '+SUM(A1:A2)');
  const p2 = await w.project(o, '-Minus project');
  await w.invoice(o, { projectId: p.id });
  await w.invoice(o, { projectId: p2.id });
  const rows = await exportRows(o);
  assert.equal(rows[0][4], "'+SUM(A1:A2)");
  assert.equal(rows[1][4], "'-Minus project");
  const r = await api.post('/invoices', { token: o.token, body: { customerName: 'Mail Co', customerEmail: '+cmd@evil.example', issueDate: '2026-01-01', dueDate: '2026-01-02' } });
  if (r.status === 201) assert.equal((await exportRows(o))[2][3], "'+cmd@evil.example");
});
