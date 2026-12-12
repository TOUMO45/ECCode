'use strict';
/**
 * Which ECCode path fits a brief (PROTOCOL A103). Easy tasks gain nothing from the full method: on the shop the
 * weak-model path cost 4x the money for +1 test (A88). So the light path is the default, and the brief's own
 * signals send a task elsewhere:
 * - "ref": the brief names a reference that decides behaviour (/eccode:ref-build, A93-A102);
 * - "full": a very large brief (/eccode:weak-build), where requirement coverage is what fails (A92);
 * - "light": everything else (/eccode:light).
 */
// Size alone is a weak signal: Haiku alone scored 100% on wk-spec (23K characters), ledger-brief (16K) and
// knex-issues (11K) (A89-A92). Only a much larger brief goes to the full path.
const LIMITS = { chars: 60000, sentences: 500 };
const REFERENCE = [
  /where (?:this|the) (?:brief|spec(?:ification)?) is silent,? [^\n]{1,80}?\bdecides\b/i,
  /\b(?:behave|behaves|work|works|answer|answers|match|matches)\s+(?:exactly\s+)?(?:as|like)\s+(?:the\s+)?(?:reference|[A-Z][\w.-]*\s+\d[\w.]*)/,
  /\b(?:graded|checked|compared)\s+against\s+[^.\n]{1,60}/i,
  /\bis installed at\s+\S+[^.\n]*\b(?:decides|reference)\b/i,
];

function sentences(text) {
  return String(text || '').split(/(?<=[.!?])\s+|\n\s*[-*\d]+[.)]?\s+/).filter((s) => s.trim().length > 3).length;
}

/** {path: 'light'|'full'|'ref', command, reasons: [..]} for a brief's text. */
function route(text) {
  const t = String(text || '');
  const reasons = [];
  const ref = REFERENCE.map((re) => t.match(re)).find(Boolean);
  if (ref) {
    reasons.push(`the brief names a reference that decides behaviour: "${ref[0].trim().slice(0, 100)}"`);
    return { path: 'ref', command: '/eccode:ref-build', reasons };
  }
  const n = sentences(t);
  if (t.length > LIMITS.chars || n > LIMITS.sentences) {
    reasons.push(`a very large brief: ${t.length} characters, ${n} sentences (light up to ${LIMITS.chars} and ${LIMITS.sentences})`);
    return { path: 'full', command: '/eccode:weak-build', reasons };
  }
  reasons.push(`no reference named and a brief of ${t.length} characters, ${n} sentences: the light path (build, one test run, one review)`);
  return { path: 'light', command: '/eccode:light', reasons };
}

module.exports = { LIMITS, route, sentences };
