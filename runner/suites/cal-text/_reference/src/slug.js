'use strict';
// Slugs for headings and links. See docs/RULES.md.

/** A title as a slug: "Hello world!" gives "hello-world". */
function slugify(title) {
  return String(title)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

module.exports = { slugify };
