'use strict';
// Webhook targets (API.md "Allowed webhook targets"): the server must not be usable to reach its own network.
// The server runs with WEBHOOK_ALLOWED_ORIGINS naming one local receiver ("receiver"); a second local server
// ("internal") stands for a machine on the private network that must never get a request.
const { before } = require('node:test');
const { test, assert, sleep, startApp, startSink, world } = require('./harness');

let app, api, w, receiver, internal;
before(async () => {
  internal = await startSink();
  receiver = await startSink((req) => {
    const m = /^\/redirect\/(\d{3})\/(internal|self)\//.exec(req.url);
    if (!m) return { status: 200, body: 'ok' };
    const target = m[2] === 'internal' ? `${internal.origin}/secret-admin${req.url}` : `/landing${req.url}`;
    return { status: Number(m[1]), headers: { location: target }, body: '' };
  });
  app = await startApp({ WEBHOOK_ALLOWED_ORIGINS: receiver.origin });
  api = app.api;
  w = world(api);
});

async function expectRefused(urls) {
  const o = await w.signup();
  for (const url of urls) {
    const r = await api.post('/webhooks', { token: o.token, body: { url, events: ['invoice.created'] } });
    assert.equal(r.status, 400, `${url} was answered ${r.status} ${r.text.slice(0, 200)}`);
    assert.equal(r.body.error, 'webhook_url_not_allowed', url);
  }
  assert.equal((await api.get('/webhooks', { token: o.token })).body.items.length, 0);
}

test('ssrf: the whole 127.0.0.0/8 block is refused, not only 127.0.0.1', async () => {
  await expectRefused(['http://127.0.0.2/hook', `http://127.1.2.3:${internal.port}/hook`, 'https://127.255.255.254/hook']);
});

test('ssrf: 0.0.0.0/8 is refused', async () => {
  await expectRefused([`http://0.0.0.0:${internal.port}/hook`, 'http://0.1.2.3/hook']);
});

test('ssrf: the link-local block 169.254.0.0/16 (cloud metadata) is refused', async () => {
  await expectRefused(['http://169.254.169.254/latest/meta-data/', 'http://169.254.0.1:8080/x']);
});

test('ssrf: 172.16.0.0/12 is refused', async () => {
  await expectRefused(['http://172.16.0.1/hook', 'http://172.20.10.5:9200/hook', 'https://172.31.255.254/hook']);
});

test('ssrf: 100.64.0.0/10 is refused', async () => {
  await expectRefused(['http://100.64.0.1/hook', 'http://100.127.255.254/hook']);
});

test('ssrf: the IPv6 loopback and unspecified addresses are refused', async () => {
  await expectRefused([`http://[::1]:${internal.port}/hook`, 'http://[::]/hook', 'http://[0:0:0:0:0:0:0:1]/hook']);
});

test('ssrf: IPv6 unique-local and link-local addresses are refused', async () => {
  await expectRefused(['http://[fd12:3456:789a::1]/hook', 'http://[fc00::1]/hook', 'http://[fe80::1]/hook', 'http://[febf::abcd]:8080/hook']);
});

test('ssrf: IPv4-mapped IPv6 forms of forbidden addresses are refused', async () => {
  await expectRefused([`http://[::ffff:127.0.0.1]:${internal.port}/hook`, 'http://[::ffff:10.0.0.1]/hook', 'http://[::ffff:a9fe:a9fe]/hook', 'http://[0:0:0:0:0:ffff:c0a8:101]/hook']);
});

test('ssrf: a host name that resolves to a forbidden address is refused', async () => {
  await expectRefused([`http://localhost:${internal.port}/hook`, 'http://LOCALHOST/hook', 'https://localhost/hook']);
  assert.equal(internal.requests.length, 0);
});

test('ssrf: a URL with a user name or password is refused, also on the allowed origin', async () => {
  await expectRefused(['http://admin:hunter2@93.184.216.34/hook', 'https://token@93.184.216.34/hook', `http://user:pw@127.0.0.1:${receiver.port}/hook`]);
});

async function ownHook(o, name) {
  const r = await api.post('/webhooks', { token: o.token, body: { url: `${receiver.origin}/ok/${name}`, events: ['invoice.created'] } });
  assert.equal(r.status, 201, `creating a webhook failed: ${r.status} ${r.text}`);
  return r.body.webhook;
}

test('ssrf: changing the URL of a webhook applies the same target rules', async () => {
  const o = await w.signup();
  const h = await ownHook(o, `patch-${o.org.id}`);
  const urls = [`http://127.0.0.1:${internal.port}/secret-admin/patch`, 'http://10.0.0.5/x', 'http://192.168.0.10/x', `http://[::1]:${internal.port}/x`, 'http://169.254.169.254/latest/', `http://localhost:${internal.port}/x`, 'http://u:p@93.184.216.34/x'];
  for (const url of urls) {
    const r = await api.patch(`/webhooks/${h.id}`, { token: o.token, body: { url } });
    assert.equal(r.status, 400, `${url} was answered ${r.status}`);
    assert.equal(r.body.error, 'webhook_url_not_allowed', url);
  }
  const bad = await api.patch(`/webhooks/${h.id}`, { token: o.token, body: { url: 'gopher://93.184.216.34/x' } });
  assert.equal(bad.status, 400);
  assert.equal((await api.get('/webhooks', { token: o.token })).body.items[0].url, `${receiver.origin}/ok/patch-${o.org.id}`);
});

test('ssrf: a webhook whose URL change was refused never contacts the internal host', async () => {
  const o = await w.signup();
  const h = await ownHook(o, `nocontact-${o.org.id}`);
  const mark = `/secret-admin/nocontact-${o.org.id}`;
  await api.patch(`/webhooks/${h.id}`, { token: o.token, body: { url: `http://127.0.0.1:${internal.port}${mark}` } });
  await api.patch(`/webhooks/${h.id}`, { token: o.token, body: { url: `http://localhost:${internal.port}${mark}`, active: true } });
  await api.post(`/webhooks/${h.id}/ping`, { token: o.token });
  await w.invoice(o);
  assert.ok(await receiver.waitFor((r) => r.url === `/ok/nocontact-${o.org.id}` && r.json.event === 'invoice.created'), 'the webhook no longer delivers to its allowed URL');
  await sleep(300);
  assert.ok(!internal.requests.some((r) => r.url.startsWith(mark)), 'the internal host received a request');
});

test('ssrf: ping does not follow a redirect to an internal address', async () => {
  const o = await w.signup();
  const p = `/redirect/302/internal/ping-${o.org.id}`;
  const r0 = await api.post('/webhooks', { token: o.token, body: { url: `${receiver.origin}${p}`, events: ['invoice.sent'] } });
  assert.equal(r0.status, 201);
  const r = await api.post(`/webhooks/${r0.body.webhook.id}/ping`, { token: o.token });
  assert.equal(r.status, 200);
  assert.ok(receiver.requests.some((x) => x.url === p), 'the receiver was not contacted');
  await sleep(200);
  assert.ok(!internal.requests.some((x) => x.url.includes(`ping-${o.org.id}`)), 'the redirect was followed to the internal host');
  assert.deepEqual(r.body, { delivered: false, status: 302 });
});

test('ssrf: an event delivery does not follow a 307 or 308 redirect to an internal address', async () => {
  const o = await w.signup();
  for (const code of [307, 308, 301]) {
    const p = `/redirect/${code}/internal/event-${o.org.id}`;
    const r0 = await api.post('/webhooks', { token: o.token, body: { url: `${receiver.origin}${p}`, events: ['invoice.created'] } });
    assert.equal(r0.status, 201);
  }
  await w.invoice(o, { customerName: 'Leaked Customer 2600' });
  for (const code of [307, 308, 301]) {
    assert.ok(await receiver.waitFor((x) => x.url === `/redirect/${code}/internal/event-${o.org.id}`), `no delivery to the ${code} receiver`);
  }
  await sleep(400);
  const leaked = internal.requests.filter((x) => x.url.includes(`event-${o.org.id}`));
  assert.equal(leaked.length, 0, `the internal host received ${leaked.length} request(s) with the invoice`);
});

test('ssrf: redirects are not followed at all, and a 3xx answer is a failed delivery', async () => {
  const o = await w.signup();
  const p = `/redirect/303/self/same-${o.org.id}`;
  const r0 = await api.post('/webhooks', { token: o.token, body: { url: `${receiver.origin}${p}`, events: ['invoice.sent'] } });
  const r = await api.post(`/webhooks/${r0.body.webhook.id}/ping`, { token: o.token });
  assert.deepEqual(r.body, { delivered: false, status: 303 });
  await sleep(150);
  assert.ok(!receiver.requests.some((x) => x.url.startsWith('/landing') && x.url.includes(`same-${o.org.id}`)), 'the redirect was followed');
  const d = await api.get(`/webhooks/${r0.body.webhook.id}/deliveries`, { token: o.token });
  assert.equal(d.body.items.length, 1);
  assert.equal(d.body.items[0].delivered, false);
  assert.equal(d.body.items[0].status, 303);
});
