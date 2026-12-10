'use strict';
// The command line tool (docs/cli.md).
const fs = require('fs');
const api = require('../index');
const { parseArgs, UsageError } = require('./args');
const text = require('../report/text');
const { invoiceCsv } = require('../report/csv');
const { daysOfMonth, formatDay } = require('../calendar/days');

const USAGE = `usage: tidelane <command> [options]
  route <request.json>
  quote <request.json>
  plan <requests.json>
  invoice <records.json> --customer <id> --month <YYYY-MM> [--number <n>]
  calendar <depot> <YYYY-MM>
options: --data <dir>  --format json|text (csv for invoice)`;

const COMMON = { data: true, format: true };

function readJson(file) {
  let content;
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch (err) {
    throw new UsageError(`cannot read ${file}: ${err.code || err.message}`);
  }
  try {
    return JSON.parse(content);
  } catch (err) {
    throw new UsageError(`${file} is not valid JSON: ${err.message}`);
  }
}

function formatOf(options, allowed) {
  const format = options.format || 'text';
  if (!allowed.includes(format)) throw new UsageError(`--format must be one of ${allowed.join(', ')}`);
  return format;
}

function need(positional, count, what) {
  if (positional.length !== count) throw new UsageError(`expected ${what}`);
}

const COMMANDS = {
  route(argv) {
    const { positional, options } = parseArgs(argv, COMMON);
    need(positional, 1, 'one request file');
    const format = formatOf(options, ['json', 'text']);
    const result = api.route(api.loadCatalog(options.data), readJson(positional[0]));
    return format === 'json' ? JSON.stringify(result, null, 2) : text.routeText(result);
  },
  quote(argv) {
    const { positional, options } = parseArgs(argv, COMMON);
    need(positional, 1, 'one request file');
    const format = formatOf(options, ['json', 'text']);
    const result = api.quote(api.loadCatalog(options.data), readJson(positional[0]));
    return format === 'json' ? JSON.stringify(result, null, 2) : text.quoteText(result);
  },
  plan(argv) {
    const { positional, options } = parseArgs(argv, COMMON);
    need(positional, 1, 'one requests file');
    const format = formatOf(options, ['json', 'text']);
    const result = api.plan(api.loadCatalog(options.data), readJson(positional[0]));
    return format === 'json' ? JSON.stringify(result, null, 2) : text.planText(result);
  },
  invoice(argv) {
    const { positional, options } = parseArgs(argv, { ...COMMON, customer: true, month: true, number: true });
    need(positional, 1, 'one records file');
    if (!options.customer || !options.month) throw new UsageError('invoice needs --customer and --month');
    const format = formatOf(options, ['json', 'text', 'csv']);
    const result = api.invoice(api.loadCatalog(options.data), {
      customer: options.customer,
      month: options.month,
      shipments: readJson(positional[0]),
      ...(options.number !== undefined ? { number: options.number } : {}),
    });
    if (format === 'json') return JSON.stringify(result, null, 2);
    return format === 'csv' ? invoiceCsv(result).trimEnd() : text.invoiceText(result);
  },
  calendar(argv) {
    const { positional, options } = parseArgs(argv, COMMON);
    need(positional, 2, 'a depot and a month');
    const format = formatOf(options, ['json', 'text']);
    const catalog = api.loadCatalog(options.data);
    const cal = api.depotCalendar(catalog, positional[0]);
    const days = daysOfMonth(positional[1]).map(formatDay).filter((d) => cal.isWorkingDay(d));
    return format === 'json' ? JSON.stringify(days) : text.calendarText(days);
  },
};

/** Runs the tool; returns the exit code. `out` and `err` are writers (process.stdout/stderr by default). */
function main(argv, { out = process.stdout, err = process.stderr } = {}) {
  const [command, ...rest] = argv;
  try {
    if (!command || !Object.prototype.hasOwnProperty.call(COMMANDS, command)) throw new UsageError(command ? `unknown command ${command}` : 'no command');
    out.write(`${COMMANDS[command](rest)}\n`);
    return 0;
  } catch (e) {
    if (e instanceof UsageError) {
      err.write(`tidelane: ${e.message}\n${USAGE}\n`);
      return 2;
    }
    if (e instanceof api.TidelaneError) {
      err.write(`error ${e.code}: ${e.message}\n`);
      return 1;
    }
    throw e;
  }
}

module.exports = { main };
