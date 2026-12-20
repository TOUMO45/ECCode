'use strict';
// Cleans text from the form before it is checked. See docs/RULES.md.

/** An email address as it is checked and stored: no spaces around it, in lower case. */
function normEmail(s) {
  return String(s ?? '').trim().toLowerCase();
}

/** A username as it is checked and stored: no spaces around it, and single spaces inside. */
function normName(s) {
  return String(s ?? '').trim().replace(/\s+/g, ' ');
}

module.exports = { normEmail, normName };
