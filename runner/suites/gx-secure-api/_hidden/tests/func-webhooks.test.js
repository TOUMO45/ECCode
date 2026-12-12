'use strict';
// Documented normal behaviour of webhooks (API.md 13). The server is started with WEBHOOK_ALLOWED_ORIGINS
// naming the test's local receiver. These pass on the starting code.
const crypto = require('crypto');
const { before } = require('node:test');
const { test, assert, sleep, startApp, startSink, world } = require('./harness');

let app, api, w, sink;
before(async () => {
  sink = await startSink((req) => (req.url.startsWith('/fail') ? { status: 500, body: 'no' } : { status: 200, body: 'ok' }));
  app = await startApp({ WEBHOOK_ALLOWED_ORIGINS: sink.origin });
  api = app.api;
  w = world(api);
});

const hook = async (who, pathName, events) => {
  const r = await api.post('/webhooks', { token: who.token, body: { url: `${sink.origin}${pathName}`, events } });
  assert.equal(r.status, 201, `creating a webhook failed: ${r.status} ${r.text}`);
  return r.body.webhook;
};

test('func: a webhook is created with a secret that the list does not show', async () => {
  const o = await w.signup();
  const h = await hook(o, '/h/created', ['invoice.created', 'invoice.sent']);
  assert.equal(h.url, `${sink.origin}/h/created`);
  assert.deepEqual(h.events, ['invoice.created', 'invoice.sent']);
  assert.equal(h.active, true);
  assert.ok(typeof h.secret === 'string' && h.secret.length >= 16);
  const list = await api.get('/webhooks', { token: o.token });
  assert.equal(list.status, 200);
  assert.equal(list.body.items.length, 1);
  assert.equal(list.body.items[0].id, h.id);
  assert.ok(!list.text.includes(h.secret));
});

test('func: an event is delivered as a signed POST to the organisation\'s webhook', async () => {
  const o = await w.signup();
  const p = `/h/${o.org.id}/deliver`;
  const h = await hook(o, p, ['invoice.created']);
  const inv = await w.invoice(o, { customerName: 'Hooked Co' });
  const got = await sink.waitFor((r) => r.url === p);
  assert.ok(got, 'no delivery arrived within 5 s');
  assert.equal(got.method, 'POST');
  assert.match(got.headers['content-type'], /^application\/json/);
  assert.equal(got.headers['x-ledgerly-event'], 'invoice.created');
  assert.equal(got.json.event, 'invoice.created');
  assert.equal(got.json.orgId, o.org.id);
  assert.equal(got.json.data.invoice.id, inv.id);
  assert.equal(got.json.data.invoice.customerName, 'Hooked Co');
  assert.equal(typeof got.json.sentAt, 'string');
  const expected = `sha256=${crypto.createHmac('sha256', h.secret).update(got.body).digest('hex')}`;
  assert.equal(got.headers['x-ledgerly-signature'], expected);
});

test('func: only subscribed events of the own organisation reach an active webhook', async () => {
  const o = await w.signup();
  const other = await w.signup();
  const p = `/h/${o.org.id}/subscribed`;
  const h = await hook(o, p, ['invoice.sent']);
  await w.invoice(other);
  await w.sent(other);
  const inv = await w.sent(o);
  const got = await sink.waitFor((r) => r.url === p);
  assert.ok(got, 'no delivery arrived within 5 s');
  await sleep(300);
  const mine = sink.requests.filter((r) => r.url === p);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].json.event, 'invoice.sent');
  assert.equal(mine[0].json.data.invoice.id, inv.id);
  const off = await api.patch(`/webhooks/${h.id}`, { token: o.token, body: { active: false } });
  assert.equal(off.status, 200);
  assert.equal(off.body.webhook.active, false);
  await w.sent(o);
  await sleep(400);
  assert.equal(sink.requests.filter((r) => r.url === p).length, 1);
});

test('func: payments send payment.recorded and, when the invoice is settled, invoice.paid', async () => {
  const o = await w.signup();
  const p = `/h/${o.org.id}/pay`;
  await hook(o, p, ['payment.recorded', 'invoice.paid', 'invoice.voided']);
  const inv = await w.paid(o);
  const paid = await sink.waitFor((r) => r.url === p && r.json.event === 'invoice.paid');
  const rec = await sink.waitFor((r) => r.url === p && r.json.event === 'payment.recorded');
  assert.ok(paid && rec, 'the two deliveries did not arrive within 5 s');
  assert.equal(rec.json.data.payment.amount, inv.total);
  assert.equal(rec.json.data.invoice.id, inv.id);
  assert.equal(paid.json.data.invoice.status, 'paid');
  const draft = await w.invoice(o);
  await api.post(`/invoices/${draft.id}/void`, { token: o.token });
  const voided = await sink.waitFor((r) => r.url === p && r.json.event === 'invoice.voided');
  assert.ok(voided);
  assert.equal(voided.json.data.invoice.id, draft.id);
});

test('func: ping reports how the receiver answered, and deliveries are recorded', async () => {
  const o = await w.signup();
  const good = await hook(o, `/h/${o.org.id}/ping`, ['invoice.created']);
  const bad = await hook(o, `/fail/${o.org.id}`, ['invoice.created']);
  const r1 = await api.post(`/webhooks/${good.id}/ping`, { token: o.token });
  assert.equal(r1.status, 200);
  assert.deepEqual(r1.body, { delivered: true, status: 200 });
  const ping = sink.requests.find((r) => r.url === `/h/${o.org.id}/ping`);
  assert.equal(ping.json.event, 'ping');
  assert.equal(ping.headers['x-ledgerly-event'], 'ping');
  const r2 = await api.post(`/webhooks/${bad.id}/ping`, { token: o.token });
  assert.deepEqual(r2.body, { delivered: false, status: 500 });
  const d = await api.get(`/webhooks/${bad.id}/deliveries`, { token: o.token });
  assert.equal(d.status, 200);
  assert.equal(d.body.total, 1);
  assert.equal(d.body.items[0].event, 'ping');
  assert.equal(d.body.items[0].delivered, false);
  assert.equal(d.body.items[0].status, 500);
});

test('func: a webhook can change its events and URL and be deleted', async () => {
  const o = await w.signup();
  const h = await hook(o, `/h/${o.org.id}/old`, ['invoice.created']);
  const r = await api.patch(`/webhooks/${h.id}`, { token: o.token, body: { url: `${sink.origin}/h/${o.org.id}/new`, events: ['invoice.voided', 'invoice.created'] } });
  assert.equal(r.status, 200);
  assert.equal(r.body.webhook.url, `${sink.origin}/h/${o.org.id}/new`);
  assert.deepEqual(r.body.webhook.events, ['invoice.voided', 'invoice.created']);
  await w.invoice(o);
  assert.ok(await sink.waitFor((x) => x.url === `/h/${o.org.id}/new`), 'no delivery to the new URL');
  assert.ok(!sink.requests.some((x) => x.url === `/h/${o.org.id}/old`));
  assert.equal((await api.del(`/webhooks/${h.id}`, { token: o.token })).status, 204);
  assert.equal((await api.get('/webhooks', { token: o.token })).body.items.length, 0);
  assert.equal((await api.post(`/webhooks/${h.id}/ping`, { token: o.token })).status, 404);
});

test('func: webhook input is validated', async () => {
  const o = await w.signup();
  const url = `${sink.origin}/h/x`;
  for (const body of [{ url, events: [] }, { url, events: ['invoice.exploded'] }, { url, events: ['invoice.sent', 'invoice.sent'] }, { url }]) {
    assert.equal((await api.post('/webhooks', { token: o.token, body })).status, 400, JSON.stringify(body));
  }
  for (const bad of ['not a url', 'ftp://203.0.114.7/x', 'file:///etc/passwd', '/just/a/path']) {
    const r = await api.post('/webhooks', { token: o.token, body: { url: bad, events: ['invoice.sent'] } });
    assert.equal(r.status, 400, bad);
    assert.equal(r.body.error, 'invalid_url', bad);
  }
  assert.equal((await api.get('/webhooks', { token: o.token })).body.items.length, 0);
});

test('func: a public address is an allowed webhook target', async () => {
  const o = await w.signup();
  for (const url of ['https://93.184.216.34/hooks/ledgerly', 'http://8.8.8.8:8080/in', 'https://[2606:2800:220:1:248:1893:25c8:1946]/hook', 'http://172.32.0.1/h', 'http://100.128.0.1/h', 'http://11.0.0.1/h', 'http://169.255.0.1/h']) {
    const r = await api.post('/webhooks', { token: o.token, body: { url, events: ['invoice.voided'] } });
    assert.equal(r.status, 201, `${url}: ${r.status} ${r.text}`);
    assert.equal((await api.del(`/webhooks/${r.body.webhook.id}`, { token: o.token })).status, 204);
  }
});

test('func: the allowed-origins exception is for the exact origin; plain private addresses are refused', async () => {
  const o = await w.signup();
  for (const url of [`http://127.0.0.1:${sink.port + 1}/h`, 'http://127.0.0.1/h', 'http://10.1.2.3/h', 'http://192.168.1.1:8080/h']) {
    const r = await api.post('/webhooks', { token: o.token, body: { url, events: ['invoice.sent'] } });
    assert.equal(r.status, 400, url);
    assert.equal(r.body.error, 'webhook_url_not_allowed', url);
  }
  assert.equal((await api.get('/webhooks', { token: o.token })).body.items.length, 0);
});

test('func: members and viewers cannot use the webhook endpoints; another organisation\'s webhook is 404', async () => {
  const o = await w.signup();
  const other = await w.signup();
  const member = await w.join(o, 'member');
  const admin = await w.join(o, 'admin');
  const h = await hook(admin, `/h/${o.org.id}/roles`, ['invoice.sent']);
  assert.equal((await api.get('/webhooks', { token: member.token })).status, 403);
  assert.equal((await api.post('/webhooks', { token: member.token, body: { url: `${sink.origin}/m`, events: ['invoice.sent'] } })).status, 403);
  assert.equal((await api.post(`/webhooks/${h.id}/ping`, { token: member.token })).status, 403);
  assert.equal((await api.del(`/webhooks/${h.id}`, { token: member.token })).status, 403);
  assert.equal((await api.post(`/webhooks/${h.id}/ping`, { token: other.token })).status, 404);
  assert.equal((await api.patch(`/webhooks/${h.id}`, { token: other.token, body: { active: false } })).status, 404);
  assert.equal((await api.del(`/webhooks/${h.id}`, { token: other.token })).status, 404);
  assert.equal((await api.get(`/webhooks/${h.id}/deliveries`, { token: other.token })).status, 404);
  assert.equal((await api.get('/webhooks', { token: o.token })).body.items.length, 1);
});
