# tidelane

The planning and billing library of our pallet network (Portugal and Spain), with a small CLI.

- `docs/overview.md` starts here: what tidelane does and the conventions every module follows.
- `docs/*.md` are the contract. When the code and the docs disagree, the docs are right.
- `data/` holds the live tables (depots, holidays, lanes, tariffs, fuel index, customers).

```bash
npm test                                         # the test suite (node --test, no dependencies)
node bin/tidelane.js quote examples/quote.json   # a quote, as a table
node bin/tidelane.js plan examples/plan.json --format json
```

Node 22 or later. No npm dependencies.

## Layout

```
bin/tidelane.js      the CLI (docs/cli.md)
src/index.js         the library API (docs/api.md)
src/<module>/        see the module table in docs/overview.md
data/                the tables (docs/data.md)
docs/                the rules
examples/            sample requests for the CLI
test/                the test suite
```
