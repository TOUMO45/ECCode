'use strict';
// Small helpers shared by aggregate.js and render.js.
const fs = require('fs');

/** report.conf as an object: KEY=value lines; # starts a comment. */
function readConf(file) {
  const conf = {};
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) conf[m[1]] = m[2];
  }
  return conf;
}

/** A CSV file without quoted fields, as objects keyed by its header line. */
function readCsv(file) {
  const [head, ...lines] = fs.readFileSync(file, 'utf8').split('\n').filter((l) => l !== '');
  const keys = head.split(',');
  return lines.map((l) => Object.fromEntries(l.split(',').map((v, i) => [keys[i], v])));
}

const pad = (n) => String(n).padStart(2, '0');

module.exports = { readConf, readCsv, pad };
