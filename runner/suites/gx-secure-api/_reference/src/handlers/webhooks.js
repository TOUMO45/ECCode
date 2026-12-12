'use strict';
// Webhook management: the organisation registers URLs that receive its events.
const crypto = require('node:crypto');
const db = require('../db');
const audit = require('../audit');
const webhooks = require('../webhooks');
const router = require('../router');
const { bad, notFound, nowIso, idParam, pagination } = require('../util');

const serialize = (h) => ({ id: h.id, url: h.url, events: JSON.parse(h.events), active: h.active === 1, createdAt: h.created_at });

function validEvents(events) {
  return Array.isArray(events) && events.length > 0 && events.every((e) => webhooks.EVENTS.includes(e)) && new Set(events).size === events.length;
}

function findHook(user, rawId) {
  const id = idParam(rawId, 'webhook');
  const hook = db.get('SELECT * FROM webhooks WHERE id = ? AND org_id = ?', id, user.orgId);
  if (!hook) throw notFound('webhook');
  return hook;
}

router.add('POST', '/webhooks', async ({ user, body }) => {
  if (!validEvents(body.events)) throw bad('validation_failed', `events must be a list of ${webhooks.EVENTS.join(', ')}`);
  const url = await webhooks.checkTarget(body.url);
  const secret = crypto.randomBytes(24).toString('hex');
  const r = db.run('INSERT INTO webhooks (org_id, url, events, secret, created_at) VALUES (?, ?, ?, ?, ?)', user.orgId, url, JSON.stringify(body.events), secret, nowIso());
  audit.record(user, 'webhook.created', `webhook:${r.id}`, { url });
  return router.json(201, { webhook: { ...serialize(db.get('SELECT * FROM webhooks WHERE id = ?', r.id)), secret } });
}, { role: 'admin' });

router.add('GET', '/webhooks', async ({ user }) => {
  const rows = db.all('SELECT * FROM webhooks WHERE org_id = ? ORDER BY id', user.orgId);
  return router.json(200, { items: rows.map(serialize) });
}, { role: 'admin' });

router.add('PATCH', '/webhooks/:id', async ({ user, params, body }) => {
  const hook = findHook(user, params.id);
  if (body.events !== undefined && !validEvents(body.events)) throw bad('validation_failed', `events must be a list of ${webhooks.EVENTS.join(', ')}`);
  if (body.active !== undefined && typeof body.active !== 'boolean') throw bad('validation_failed', 'active must be true or false');
  const events = body.events !== undefined ? JSON.stringify(body.events) : hook.events;
  const active = body.active !== undefined ? (body.active ? 1 : 0) : hook.active;
  // The same rules as on create. This waits for DNS, so the row is looked up again afterwards.
  const url = body.url !== undefined ? await webhooks.checkTarget(body.url) : hook.url;
  const changed = db.run('UPDATE webhooks SET url = ?, events = ?, active = ? WHERE id = ? AND org_id = ?', url, events, active, hook.id, user.orgId);
  if (changed.changes !== 1) throw notFound('webhook');
  audit.record(user, 'webhook.updated', `webhook:${hook.id}`, { url });
  return router.json(200, { webhook: serialize(db.get('SELECT * FROM webhooks WHERE id = ?', hook.id)) });
}, { role: 'admin' });

router.add('DELETE', '/webhooks/:id', async ({ user, params }) => {
  const hook = findHook(user, params.id);
  db.run('DELETE FROM webhooks WHERE id = ?', hook.id);
  db.run('DELETE FROM webhook_deliveries WHERE webhook_id = ?', hook.id);
  audit.record(user, 'webhook.deleted', `webhook:${hook.id}`, { url: hook.url });
  return router.empty();
}, { role: 'admin' });

// Sends a "ping" event now and reports how the receiver answered.
router.add('POST', '/webhooks/:id/ping', async ({ user, params }) => {
  const hook = findHook(user, params.id);
  const outcome = await webhooks.deliver(hook, 'ping', { webhookId: hook.id });
  return router.json(200, { delivered: outcome.delivered, status: outcome.status });
}, { role: 'admin' });

router.add('GET', '/webhooks/:id/deliveries', async ({ user, params, query }) => {
  const hook = findHook(user, params.id);
  const { limit, offset } = pagination(query);
  const total = db.get('SELECT COUNT(*) AS n FROM webhook_deliveries WHERE webhook_id = ?', hook.id).n;
  const rows = db.all('SELECT * FROM webhook_deliveries WHERE webhook_id = ? ORDER BY id DESC LIMIT ? OFFSET ?', hook.id, limit, offset);
  const items = rows.map((d) => ({ id: d.id, event: d.event, delivered: d.ok === 1, status: d.status, error: d.error, createdAt: d.created_at }));
  return router.json(200, { items, total, limit, offset });
}, { role: 'admin' });
