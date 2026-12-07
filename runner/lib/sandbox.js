'use strict';
// How the agent's shell is isolated. The agent may run any command (FREE has
// no command allowlist), but it must not see anything outside its workspace:
// the hidden checks, the benchmark's repository mirrors (which hold the fixed
// commits) and this machine's credentials all live elsewhere on disk. With
// bubblewrap, the shell sees its workspace (read-write), the system's
// read-only directories, and the read-only toolchains its PATH names. The
// network is shared: the same for every variant.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const SYSTEM_DIRS = ['/usr', '/bin', '/sbin', '/lib', '/lib32', '/lib64', '/etc', '/opt'];
// Certificate bundles the proxy's TLS needs, named by the usual variables.
const CA_VARS = ['SSL_CERT_FILE', 'REQUESTS_CA_BUNDLE', 'NODE_EXTRA_CA_CERTS', 'CURL_CA_BUNDLE', 'PIP_CERT', 'GIT_SSL_CAINFO'];
// Variables never passed to the agent's shell: credentials and the harness's own state.
// ACCESS_KEY (AWS_ACCESS_KEY_ID) and SEED_KEY (ECCODE_SEED_KEY, a secret ECCode's own code guards) were missed
// before A87; GIT_CONFIG_KEY_<n> must stay (git fails when GIT_CONFIG_COUNT names a missing key).
const SECRET_NAME = /(API_?KEY|ACCESS_KEY|SEED_KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|PRIVATE_KEY|SESSION)/i;
const DROP_PREFIX = /^(ANTHROPIC_|CLAUDE|HARNESS_|ECCODE_BENCH_PROMPT$|GH_|GITHUB_)/;

function bwrapPath() {
  const r = spawnSync('sh', ['-c', 'command -v bwrap'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

let probed = null;
/** Whether bubblewrap exists and can create a sandbox here (user namespaces may be off). */
function bwrapWorks() {
  if (probed !== null) return probed;
  const bin = bwrapPath();
  if (!bin) return (probed = false);
  const r = spawnSync(bin, [...systemBinds(), '--proc', '/proc', '--dev', '/dev', '--unshare-pid', '--die-with-parent', 'true'], { encoding: 'utf8', timeout: 10000 });
  return (probed = r.status === 0);
}

function systemBinds() {
  const args = [];
  for (const d of SYSTEM_DIRS) {
    let st;
    try { st = fs.lstatSync(d); } catch { continue; }
    if (st.isSymbolicLink()) args.push('--symlink', fs.readlinkSync(d), d);
    else args.push('--ro-bind', d, d);
  }
  return args;
}

/** The environment the agent's commands get: the caller's, minus credentials and harness state. */
function agentEnv(base, { home }) {
  const env = {};
  for (const [k, v] of Object.entries(base)) {
    if (v === undefined) continue;
    if (SECRET_NAME.test(k) || DROP_PREFIX.test(k)) continue;
    env[k] = v;
  }
  env.HOME = home;
  return env;
}

function under(p, dir) {
  const rel = path.relative(dir, p);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Read-only toolchains named by PATH (a virtualenv's bin, a Node install),
 * outside the system directories. A virtualenv is bound whole, with the Python
 * it was made from (pyvenv.cfg's home). Never anything under `exclude`.
 */
function toolchainBinds(envPath, exclude) {
  const out = new Set();
  for (const dir of String(envPath || '').split(':').filter(Boolean)) {
    if (!path.isAbsolute(dir) || !fs.existsSync(dir)) continue;
    if (SYSTEM_DIRS.some((s) => under(dir, s))) continue;
    if (exclude.some((x) => under(dir, x) || under(x, dir))) continue;
    const parent = path.dirname(dir);
    const cfg = path.join(parent, 'pyvenv.cfg');
    if (path.basename(dir) === 'bin' && fs.existsSync(cfg)) {
      out.add(parent);
      const home = (fs.readFileSync(cfg, 'utf8').match(/^home\s*=\s*(.+)$/m) || [])[1];
      if (home && fs.existsSync(home.trim())) out.add(path.dirname(home.trim()));
    } else {
      out.add(dir);
    }
  }
  return [...out];
}

/**
 * The bubblewrap arguments for a shell rooted at `root`. `tmp` is a host
 * directory mounted as /tmp. `extraRo` adds
 * read-only paths (HARNESS_RO_BINDS). Paths under `exclude` (the harness's own
 * files, the benchmark's checkout) are never bound.
 */
function bwrapArgs({ root, cwd, env, extraRo = [], exclude = [], network = true, tmp = null }) {
  // network false: a new network namespace with loopback only (tests that bind
  // 127.0.0.1 still work; nothing outside is reachable).
  const args = ['--die-with-parent', '--unshare-pid', '--unshare-ipc', '--unshare-uts', network ? '--share-net' : '--unshare-net', '--new-session'];
  args.push(...systemBinds());
  // /tmp is the shell's own directory when it has one (files there last from one command to the
  // next, as on any machine), an empty one otherwise.
  args.push('--proc', '/proc', '--dev', '/dev', ...(tmp ? ['--bind', tmp, '/tmp'] : ['--tmpfs', '/tmp']));
  const ro = new Set([...toolchainBinds(env.PATH, [root, ...exclude]), ...extraRo]);
  for (const v of CA_VARS) if (env[v] && fs.existsSync(env[v])) ro.add(env[v]);
  for (const p of ro) {
    if (!fs.existsSync(p) || under(p, root)) continue;
    if (exclude.some((x) => under(p, x))) continue;
    args.push('--ro-bind', p, p);
  }
  args.push('--bind', root, root, '--chdir', cwd || root);
  return args;
}

module.exports = { bwrapWorks, bwrapArgs, agentEnv, toolchainBinds, under, SECRET_NAME };
