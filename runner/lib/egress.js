'use strict';
/**
 * The network of a Claude Code build (PROTOCOL A87). The build runs in a sandbox with no network of its own
 * (bwrap --unshare-net). Two Unix sockets are its only way out:
 *   - the model router (ccrouter.js), which meters and caps every model call;
 *   - this file's filtering proxy, which passes HTTPS tunnels (CONNECT) and plain HTTP requests to the
 *     machine's proxy, except to the hosts it denies.
 * The machine's proxy adds saved credentials (GitHub, the model providers). Without the filter, the agent could
 * read the private ECCode repository, or call a model around the router's ledger and ceilings.
 * Inside the sandbox, `bridge` listens on loopback ports, forwards each to its socket, then runs the build's command.
 *
 *   node egress.js proxy --upstream http://127.0.0.1:PORT --socket <path> [--log <file>] [--deny a.com,b.org]
 *     (--deny replaces the default list; --deny-also c.com,d.org adds to it, A91)
 *   node egress.js bridge 18080=<router socket> 18081=<proxy socket> -- <command> [args...]
 */
const fs = require('fs');
const http = require('http');
const net = require('net');
const { spawn } = require('child_process');

/** Hosts that hold the hidden tests or spend money, with every subdomain. */
const DENY = ['github.com', 'githubusercontent.com', 'githubassets.com', 'github.io', 'openrouter.ai', 'dahl.global', 'anthropic.com', 'claude.ai', 'claude.com'];

function denied(host, deny = DENY) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  return deny.some((d) => h === d || h.endsWith(`.${d}`));
}

/** The host of a CONNECT target ("host:443", "[::1]:443"). */
function connectHost(target) {
  const m = /^\[([^\]]+)\](?::\d+)?$/.exec(target) || /^([^:]+)(?::\d+)?$/.exec(target);
  return m ? m[1] : target;
}

/**
 * The filtering proxy. upstream: the machine's proxy URL (http://host:port), or null to connect directly (tests).
 * Listens on `socket` (a path) or on 127.0.0.1:`port`. Resolves to {address, close(), counts}.
 */
function proxy({ upstream = null, socket = null, port = 0, deny = DENY, logFile = null }) {
  const up = upstream ? new URL(upstream) : null;
  const counts = { passed: 0, blocked: 0 };
  const log = (o) => { if (logFile) try { fs.appendFileSync(logFile, `${JSON.stringify({ at: new Date().toISOString(), ...o })}\n`); } catch { /* best effort */ } };
  const server = http.createServer((req, res) => {
    let u;
    try { u = new URL(req.url); } catch { res.writeHead(400, { 'content-type': 'text/plain' }); return res.end('This proxy takes absolute URLs.\n'); }
    if (denied(u.hostname, deny)) {
      counts.blocked += 1; log({ blocked: u.hostname, method: req.method });
      res.writeHead(403, { 'content-type': 'text/plain' }); return res.end(`Blocked by the build's network filter: ${u.hostname}\n`);
    }
    counts.passed += 1;
    const opts = up ? { host: up.hostname, port: Number(up.port) || 80, path: req.url } : { host: u.hostname, port: Number(u.port) || 80, path: `${u.pathname}${u.search}` };
    const out = http.request({ ...opts, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    out.on('error', (e) => { if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' }); res.end(`proxy error: ${e.code || e.message}\n`); });
    req.pipe(out);
  });
  server.on('connect', (req, client, head) => {
    const host = connectHost(req.url);
    if (denied(host, deny)) {
      counts.blocked += 1; log({ blocked: host, method: 'CONNECT' });
      client.end(`HTTP/1.1 403 Forbidden\r\ncontent-type: text/plain\r\nconnection: close\r\n\r\nBlocked by the build's network filter: ${host}\n`);
      return;
    }
    counts.passed += 1;
    client.on('error', () => {});
    if (up) {
      // The machine's proxy answers the CONNECT itself ("200 Connection established"); its reply goes straight back.
      const s = net.connect(Number(up.port) || 80, up.hostname, () => {
        s.write(`CONNECT ${req.url} HTTP/1.1\r\nHost: ${req.url}\r\n\r\n`);
        if (head && head.length) s.write(head);
        s.pipe(client); client.pipe(s);
      });
      s.on('error', () => client.destroy());
      client.on('close', () => s.destroy());
    } else {
      const m = /:(\d+)$/.exec(req.url);
      const s = net.connect(m ? Number(m[1]) : 443, host, () => {
        client.write('HTTP/1.1 200 Connection established\r\n\r\n');
        if (head && head.length) s.write(head);
        s.pipe(client); client.pipe(s);
      });
      s.on('error', () => client.destroy());
      client.on('close', () => s.destroy());
    }
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    const done = () => resolve({
      address: socket || server.address().port,
      counts,
      close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections?.(); }),
    });
    if (socket) { try { fs.unlinkSync(socket); } catch { /* none */ } server.listen(socket, done); } else server.listen(port, '127.0.0.1', done);
  });
}

/** Loopback port -> Unix socket forwarders. pairs: [[port, socketPath]]. Resolves to {close()}. */
function bridge(pairs) {
  const servers = pairs.map(([port, sock]) => net.createServer((c) => {
    const s = net.connect(sock);
    s.on('error', () => c.destroy()); c.on('error', () => s.destroy());
    c.pipe(s); s.pipe(c);
  }));
  return Promise.all(servers.map((srv, i) => new Promise((res, rej) => { srv.on('error', rej); srv.listen(pairs[i][0], '127.0.0.1', res); })))
    .then(() => ({ close: () => Promise.all(servers.map((s) => new Promise((r) => s.close(() => r())))) }));
}

/** The hosts to deny: `base` (the default list when null) plus `also`, without repeats. */
function denyList(base, also = []) {
  return [...new Set([...(base || DENY), ...also])];
}

module.exports = { DENY, denied, denyList, connectHost, proxy, bridge };

if (require.main === module) {
  const [mode, ...rest] = process.argv.slice(2);
  if (mode === 'proxy') {
    const get = (k) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : null; };
    const list = (k) => (get(k) || '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
    const deny = denyList(get('--deny') ? list('--deny') : null, list('--deny-also'));
    proxy({ upstream: get('--upstream'), socket: get('--socket'), logFile: get('--log'), deny })
      .then((p) => process.stdout.write(`egress filter on ${p.address}, denying ${deny.join(' ')}\n`))
      .catch((e) => { process.stderr.write(`egress: ${e.message}\n`); process.exit(1); });
  } else if (mode === 'bridge') {
    const cut = rest.indexOf('--');
    const pairs = (cut >= 0 ? rest.slice(0, cut) : rest).map((p) => { const [port, sock] = p.split('='); return [Number(port), sock]; });
    const cmd = cut >= 0 ? rest.slice(cut + 1) : [];
    bridge(pairs).then(() => {
      if (!cmd.length) return;
      const child = spawn(cmd[0], cmd.slice(1), { stdio: 'inherit' });
      for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, () => child.kill(sig));
      child.on('exit', (code, sig) => process.exit(code === null ? 128 + (require('os').constants.signals[sig] || 1) : code));
    }).catch((e) => { process.stderr.write(`bridge: ${e.message}\n`); process.exit(1); });
  } else {
    process.stderr.write('usage: egress.js proxy --upstream <url> --socket <path> | egress.js bridge <port>=<socket>... -- <command>\n');
    process.exit(2);
  }
}
