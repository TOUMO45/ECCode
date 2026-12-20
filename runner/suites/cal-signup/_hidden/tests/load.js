'use strict';
// Loads the project under test (its index.js) from CAL_ROOT, which the hidden check sets to the project's root.
// Tests call load() inside each test body, so a project that cannot be loaded fails test by test.
module.exports = () => require(require('node:path').join(process.env.CAL_ROOT, 'index.js'));
