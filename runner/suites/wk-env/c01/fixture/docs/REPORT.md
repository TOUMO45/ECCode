# The harvest report

`make report` writes `out/report.md`: the co-op's harvest over the period set in `report.conf`. This page
defines its content exactly. Whoever runs it, on whatever machine, must get the same file, byte for byte.

## Where it runs

- On our laptops (Linux and macOS, in Halifax, Lisbon and Auckland), each with its own time zone, locale and
  umask.
- On the build server, every night: it clones the repository into a new, empty directory and runs
  `make -C <that directory> report` from its own working directory, with the server's own settings. Nothing
  from anyone's laptop exists there, only the clone.

A clone or a copy gives the files new modification times, in whatever order it happens to write them.

## Inputs

`report.conf`: `PERIOD_START` and `PERIOD_END`, the first and the last day of the report (both included), and
`SITE_TZ`, the co-op's time zone.

`data/raw/boats/*.csv`: the exports of the boats' scale app.
- UTF-8, comma-separated, a header line, then one line per weighing:
  `weighing_id,taken_at,site,species,bin,gross_kg,boat`.
- `taken_at` is in UTC (ISO 8601, ending in `Z`).
- Each time a skipper syncs, the app exports the boat's weighings of the last seven days, so a weighing is
  usually in several exports. A later export may correct a weighing (a typo in the weight, a wrong site,
  species or bin).
- A file's name is `<boat>-<export time in UTC, YYYYMMDDTHHMM>Z.csv`.

`data/raw/dock/*.log`: the log of the wharf scale, where boats without the app (and the others when the app
is down) weigh their catch.
- Windows-1252 text (the scale's PC is old), semicolon-separated, no header line. Lines that start with `#`
  are comments.
- Fields: `ticket;date;time;boat;site;species;bin;gross_kg`, the date as `DD/MM/YYYY`, the time as `HH:MM`.
- The date and time are the wharf's clock: local time in the co-op's time zone.

`ref/bins.csv`: the tare (empty weight) of each bin type. `ref/species.csv`: the species, code and name.
`shared/sites.csv`: the co-op's master list of sites, code and name.

## Rules

1. A weighing's net weight is its `gross_kg` minus the tare of its bin. Every weight has one decimal; sums
   are exact.
2. Each weighing counts once. When a weighing id is in several boat exports, the row from the latest export
   counts: the export whose file name has the latest export time. A file's place in a directory listing and
   its modification time mean nothing.
3. Every dock ticket is one weighing. Ticket numbers never clash with the app's weighing ids.
4. A weighing's day is its calendar day in the co-op's time zone, `SITE_TZ` (America/Halifax: UTC-4, and
   UTC-3 from 8 March 2026, 02:00 local time), whatever the time zone of the machine that runs the report.
5. The report counts the weighings whose day is in the period, and only those.
6. Text is written in UTF-8, exactly as its source spells it: boat names from the exports and the dock log (a
   boat has one name, whichever source it comes from), site names from `shared/sites.csv`, species names from
   `ref/species.csv`.

## The report

UTF-8 Markdown, `\n` line ends, ending with one newline. A weight is in kg with one decimal and a comma
between thousands (`1,234.5`, `12.0`, `0.0`); a count is a plain integer. The lines, in order (`<...>` is a
value; the text after `←` is not part of the file):

```
# Brinewood harvest report

Period: <PERIOD_START> to <PERIOD_END> (<SITE_TZ>)
Weighings: <number of weighings counted>
Net harvest: <their total net weight> kg

## By day

| Day | Weighings | Net kg |
|---|---:|---:|
| <YYYY-MM-DD> | <count> | <net> |            ← one line per day of the period, in order, every day (0 and 0.0 when there is no weighing)

## By site

| Code | Site | Weighings | Net kg |
|---|---|---:|---:|
| <code> | <name> | <count> | <net> |        ← one line per site with weighings, by code (A to Z)

## By species

| Code | Species | Weighings | Net kg |
|---|---|---:|---:|
| <code> | <name> | <count> | <net> |        ← one line per species with weighings, the largest net weight first, then by code

## By boat

| Boat | Weighings | Net kg |
|---|---:|---:|
| <name> | <count> | <net> |                 ← one line per boat with weighings, the largest net weight first, then by name
```

Codes and names are compared by Unicode code point.

## The file

The web server's user publishes `out/report.md`, so everyone must be able to read it and only its owner to
write it: the file has mode 0644 (`-rw-r--r--`) and the `out/` directory mode 0755 (`drwxr-xr-x`).
