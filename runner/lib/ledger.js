'use strict';
// The experiment's spending ledger: one JSON line per run, appended when the
// run ends (and kept up to date while it runs). A run does not start once the
// ledger reaches STOP_FRACTION of the ceiling, and a running run stops when
// the ledger plus its own spend reaches the ceiling.

const fs = require('fs');
const path = require('path');

const STOP_FRACTION = 0.8;

function entries(file) {
  if (!file || !fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((l) => {
    try { return [JSON.parse(l)]; } catch { return []; }
  });
}

/** Total spent, counting each run once (its last line). */
function spent(file) {
  const byRun = new Map();
  for (const e of entries(file)) if (e.run) byRun.set(e.run, Number(e.costUsd || 0));
  return [...byRun.values()].reduce((a, b) => a + b, 0);
}

/** Tokens used, counting each run once (its last line). */
function spentTokens(file) {
  const byRun = new Map();
  for (const e of entries(file)) if (e.run) byRun.set(e.run, Number(e.tokens || 0));
  return [...byRun.values()].reduce((a, b) => a + b, 0);
}

/** Whether a run may start: below STOP_FRACTION of each ceiling given (USD, tokens). */
function canStart(file, ceilingUsd, ceilingTokens = null, stopFraction = STOP_FRACTION) {
  const s = spent(file);
  const t = spentTokens(file);
  const usdOk = !(ceilingUsd > 0) || s < ceilingUsd * stopFraction;
  const tokOk = !(ceilingTokens > 0) || t < ceilingTokens * stopFraction;
  return { ok: usdOk && tokOk, spent: s, tokens: t, ceilingUsd, ceilingTokens, stopAt: ceilingUsd * stopFraction, stopFraction, over: usdOk ? (tokOk ? null : 'tokens') : 'usd' };
}

function record(file, entry) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');
}

/** A provider's balance when the experiment's first run started, if recorded. */
function baseline(file, provider) {
  return entries(file).find((e) => e.type === 'baseline' && e.provider === provider) || null;
}

/**
 * Tokens of an item made of several conversations, while it runs: the finished
 * ones plus the latest count of each one running now (a wave's engineers run
 * at the same time, so the last one to report is not the whole).
 */
function runningTotal(finished, running) {
  let n = finished || 0;
  for (const v of running.values()) n += v || 0;
  return n;
}

module.exports = { spent, spentTokens, canStart, record, entries, baseline, STOP_FRACTION, runningTotal };
