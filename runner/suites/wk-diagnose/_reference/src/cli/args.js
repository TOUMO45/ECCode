'use strict';
// Command line parsing: positional arguments and --name value options (docs/cli.md).

class UsageError extends Error {}

/**
 * argv -> { positional: [], options: {} }. `known` maps option names to true (takes a value).
 * Unknown options and options without a value are usage errors.
 */
function parseArgs(argv, known) {
  const positional = [];
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      const name = eq > 0 ? arg.slice(2, eq) : arg.slice(2);
      if (!Object.prototype.hasOwnProperty.call(known, name)) throw new UsageError(`unknown option --${name}`);
      let value;
      if (eq > 0) value = arg.slice(eq + 1);
      else {
        value = argv[i + 1];
        i++;
      }
      if (value === undefined || value === '') throw new UsageError(`option --${name} needs a value`);
      options[name] = value;
    } else {
      positional.push(arg);
    }
  }
  return { positional, options };
}

module.exports = { parseArgs, UsageError };
