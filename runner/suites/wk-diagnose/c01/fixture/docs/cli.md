# Command line

```
node bin/tidelane.js <command> [options]
```

| Command | What it prints |
|---|---|
| `route <request.json>` | the route of one shipment request |
| `quote <request.json>` | the quote of one shipment request |
| `plan <requests.json>` | the load plan of a JSON array of requests |
| `invoice <records.json> --customer <id> --month <YYYY-MM> [--number <n>]` | an invoice |
| `calendar <depot> <YYYY-MM>` | the working days of a depot in a month, one per line |

Options for every command:
- `--data <dir>`: read the tables from `dir` instead of the package's `data/`.
- `--format json|text` (and `csv` for `invoice`): `json` prints the API result (`api.md`) as JSON;
  `text` (the default) prints a table for people; `csv` prints the invoice lines as CSV.

Exit codes: 0 on success; 1 when the library throws (the message `error <CODE>: <message>` goes to stderr);
2 for a usage error (unknown command or option, missing argument).
