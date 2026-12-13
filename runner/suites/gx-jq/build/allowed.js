'use strict';
// The builtins and formats that BRIEF.md names. build.js refuses any case whose filter calls a jq 1.7 builtin
// that is not listed here, so the hidden tests cannot use a feature the brief does not name.
const ALLOWED = `
abs add all any arrays ascii_downcase ascii_upcase booleans capture ceil contains del delpaths empty endswith env error
exp exp10 exp2 explode fabs finites first flatten floor from_entries fromjson fromstream getpath group_by gsub has implode
in index indices infinite input inputs inside isempty isinfinite isnan isnormal iterables join keys keys_unsorted last
length limit log log10 log2 ltrimstr map map_values match max max_by min min_by nan normals not nth nulls numbers objects
path paths pick pow range recurse repeat reverse rindex round rtrimstr scalars scan select setpath significand sort
sort_by split splits sqrt startswith strings sub test to_entries tojson tonumber tostream tostring transpose
truncate_stream type unique unique_by until utf8bytelength values walk while with_entries
`
  .trim()
  .split(/\s+/);
const FORMATS = ['text', 'json', 'html', 'uri', 'csv', 'tsv', 'sh', 'base64', 'base64d'];
// Names of other versions of jq that the brief leaves out too.
const OTHER = ['leaf_paths', 'toarray', 'trim', 'ltrim', 'rtrim', 'have_literal_numbers', 'have_decnum', 'ascii', 'trimstr', 'recurse_down'];

/** The filter without the text of its string literals (interpolated expressions are kept) and without comments. */
function code(filter) {
  let out = '';
  const stack = []; // the paren depth at which each open interpolation returns to its string
  let depth = 0;
  let inString = false;
  for (let i = 0; i < filter.length; i++) {
    const ch = filter[i];
    if (inString) {
      if (ch === '\\' && filter[i + 1] === '(') {
        stack.push(depth);
        depth++;
        inString = false;
        out += ' (';
        i++;
      } else if (ch === '\\') i++;
      else if (ch === '"') {
        inString = false;
        out += '" ';
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ' "';
    } else if (ch === '(') {
      depth++;
      out += ch;
    } else if (ch === ')') {
      depth--;
      out += ch;
      if (stack.length && stack[stack.length - 1] === depth) {
        stack.pop();
        inString = true;
      }
    } else if (ch === '#') {
      while (i < filter.length && filter[i] !== '\n') i++;
    } else out += ch;
  }
  return out;
}

/** Names in the filter that the brief does not cover: jq 1.7 builtins outside ALLOWED, other versions' names, formats. */
function outside(filter, jqBuiltins) {
  const text = code(filter);
  const found = new Set();
  for (const m of text.matchAll(/(^|[^.$@\w"])([A-Za-z_][A-Za-z0-9_]*)/g)) {
    const w = m[2];
    if (ALLOWED.includes(w)) continue;
    if (jqBuiltins.has(w) || OTHER.includes(w)) found.add(w);
  }
  for (const m of text.matchAll(/@([A-Za-z0-9_]+)/g)) if (!FORMATS.includes(m[1]) && m[1] !== 'nope') found.add(`@${m[1]}`);
  for (const m of text.matchAll(/\$(__prog\w*)/g)) found.add(`$${m[1]}`);
  return [...found];
}

module.exports = { ALLOWED, FORMATS, outside, code };
