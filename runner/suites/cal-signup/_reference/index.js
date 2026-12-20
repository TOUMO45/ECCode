'use strict';
// joinform: checks the sign-up form of a web shop. docs/RULES.md is the contract.
const { normEmail, normName } = require('./src/normalize');
const { isEmail, passwordProblem, isDay, ageOn } = require('./src/fields');
const { isTaken, validateSignup } = require('./src/signup');

module.exports = { normEmail, normName, isEmail, passwordProblem, isDay, ageOn, isTaken, validateSignup };
