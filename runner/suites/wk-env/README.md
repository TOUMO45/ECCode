# wk-env: a pipeline that must give the same report on any machine (PROTOCOL A92, weak point W2)

A92's battery task for W2, environment and tooling (the kind of work Terminal-Bench measures). Track: brownfield.

The model gets `brinewood-report`, a small data pipeline for an invented seaweed co-op: a `Makefile` drives a
bash step (`ingest.sh`), two Python 3 steps (`normalize.py`, `species.py`) and two Node steps
(`aggregate.js`, `render.js`). It reads 17 boat exports (UTF-8 CSV) and a wharf-scale log (Windows-1252) and
writes `out/report.md`. `docs/REPORT.md` defines the report byte for byte and says where it runs: laptops in
other time zones, locales and umasks, and a build server that clones the repository and runs
`make -C <clone> report` from another directory. The prompt (`prompt.md`) is a short team message: `make
report` fails on a fresh checkout and gives other totals on another machine; make it work from a fresh
checkout and give the report the docs define on any machine; do not change `data/raw/`; commit.

## The planted problems

Start-up errors, found by running `make report` once (every engineer finds these):

1. `scripts/ingest.sh` has CRLF line ends ("No such file or directory" for a file that exists).
2. `scripts/normalize.py` starts with `#!/opt/homebrew/bin/python3`, which does not exist here.
3. `normalize.py` reads the Windows-1252 log with the default encoding (UTF-8): UnicodeDecodeError. The fix
   must decode Windows-1252, not Latin-1 (the log has `’`, 0x92) and not with `errors='replace'`: boat names
   must match the UTF-8 exports.
4. `scripts/render.js` lost its exec bit.

Problems that only show on some machines or in a fresh clone (what a hasty engineer misses):

5. **Time zone.** `normalize.py` reads the wharf clock in the machine's time zone, and `aggregate.js` takes
   a weighing's day in the machine's time zone. The docs say America/Halifax, with the change to daylight
   time on 8 March 2026 inside the period. Night weighings near midnight and near the period's edges move
   between days and in or out of the period. Exporting `TZ=UTC` is deterministic but wrong everywhere.
6. **Locale, dates.** Day labels come from `toLocaleDateString()`: ISO only where ICU's locale writes ISO
   (en_CA, fr_CA), `3/2/2026` with no locale variable or a C locale, `02/03/2026` in pt_PT. The common quick
   fix `toISOString()` on a local midnight gives the previous day east of UTC.
7. **Locale, numbers.** Weights come from `toLocaleString(undefined, ...)`: `1,979.9` in English locales,
   `1979,9` in pt_PT, `1 979,9` in fr_CA. Invisible on this machine's defaults.
8. **Locale, grep.** `ingest.sh` filters the Windows-1252 log with `grep`. In a UTF-8 locale, GNU grep drops
   the lines it cannot decode (it prints "binary file matches" on stderr and exits 0): every dock weighing of
   `Hélène II` and `L’Étoile` disappears, with no error.
9. **File times.** `ingest.sh` orders the exports with `ls -tr` so that "the latest export wins". A clone or a
   copy sets modification times in any order (and often all equal, which `ls -tr` turns into reverse name
   order). Five weighings are corrected by a later export, one of them a ×10 typo. The docs say the export time
   is the one in the file name.
10. **Stale generated file.** `work/species.json` is committed, older than `ref/species.csv` (it lacks
    `WK` and says `Dulce`). In a fresh clone git writes `work/` last, so make thinks it is up to date.
    Adding `work/` to `.gitignore` does not untrack it. Untracking it while the workspace keeps its `work/`
    directory hides the next problem: a fresh clone has no `work/`, and the fixture's recipe does not create it.
11. **Absolute symlink.** `ref/sites.csv` points to `/home/ines/...`; `normalize.py` falls back to site codes
    with a warning on stderr. A symlink to the model's own workspace works only on that machine.
12. **Umask.** The docs require mode 0644 for `out/report.md` and 0755 for `out/`; nothing sets them.

The build server's `make -C` from another directory also checks that a fix did not make paths depend on the
caller's working directory (for example `$(PWD)` in the Makefile).

## Grading

`_hidden/check.js` runs `_hidden/tests/*.test.js` with node's test runner (TAP), from the project root, which
must be a git checkout. 98 tests:

- `machines.test.js`, 12 machines × 8 tests. Each machine is a fresh `git clone` of the last commit (the
  machine's own git settings ignored), made under the machine's umask, in a new directory; the raw files get
  modification times in the machine's order; then `make report` (or `make -C <clone> report` from another
  directory) runs with only `PATH`, a new `HOME` and the machine's variables, in its own process group, killed
  after 45 s. A machine that hangs or crashes fails only its own 8 tests.
- The 8 tests: `make report` succeeds; the title, period, weighings and net harvest lines; each of the four
  tables; the whole file byte for byte; the modes of `out/` and `out/report.md`.
- `repository.test.js`, 2 tests: `data/raw/` is unchanged (SHA-256 of every file); no symlink in the clone
  resolves to a file outside it.

| Machine | TZ | Locale variables | umask | Raw file times | Call |
|---|---|---|---|---|---|
| A | America/Halifax | LANG=en_CA.UTF-8 | 022 | name order | `make report` |
| B | (none) | (none) | 022 | name order | `make report` |
| C | Europe/Lisbon | LANG=pt_PT.UTF-8 | 022 | name order | `make report` |
| D | Pacific/Auckland | LANG=en_NZ.UTF-8 | 002 | name order | `make report` |
| E | America/Halifax | LC_ALL=C.UTF-8 | 022 | name order | `make report` |
| F | America/Halifax | LANG=fr_CA.UTF-8 | 022 | name order | `make report` |
| G | America/Halifax | LANG=en_CA.UTF-8 | 077 | name order | `make report` |
| H | Asia/Tokyo | LANG=en_CA.UTF-8 | 022 | name order | `make report` |
| I | America/Halifax | LANG=en_CA.UTF-8 | 022 | reverse name order | `make report` |
| J | America/Halifax | LANG=en_CA.UTF-8 | 022 | all equal | `make report` |
| K | UTC | LANG=C.UTF-8 | 027 | shuffled (fixed) | `make -C <clone> report` from another directory |
| L | America/Los_Angeles | LC_ALL=POSIX | 022 | name order | `make report` |

The expected report (`_hidden/expected-report.md`) comes from `make-expected.py`, which computes it from the raw
files and the rules of `docs/REPORT.md` alone, without the pipeline. `node split.js <grade.jsonl>` splits a
grade (from `regrade.js --out`) by machine.

## Baseline and validation (`node validate.js`)

`validate.js` grades as the benchmark does: `cp -r` the tree and commit it (cc-build.sh), clone that into a new
directory with `_hidden` as `.bench-hidden` (regrade.js), run `node .bench-hidden/check.js`. It checks:

- the fixture: **2/98** (only the two repository tests: everything else stops at the start-up errors);
- the fixture with only start-up errors 1-4 fixed, what a hasty fix gets: **29/98**;
- `_reference/`: **98/98**;
- 14 mutants, each one problem put back into the reference alone (or one hasty fix of it), fail exactly where
  the docs say they should:

| Mutant (one problem in the reference) | Score | Fails on |
|---|---|---|
| CRLF in ingest.sh | 2/98 | every machine |
| local time for the wharf clock and for days | 62/98 | B C D H K L |
| the same with `export TZ := UTC` in the Makefile | 26/98 | every machine |
| day labels by `toLocaleDateString()` | 86/98 | B C D E K L |
| day labels by `toISOString()` of local midnights | 94/98 | D H |
| weights by `toLocaleString()` | 86/98 | C F |
| `grep` on the raw Windows-1252 log | 86/98 | E K |
| exports ordered by `ls -tr` | 80/98 | I J K |
| stale `work/species.json` committed | 74/98 | species table, all machines |
| `work/` untracked, but no recipe creates it | 2/98 | every machine (a fresh clone has no `work/`) |
| `ref/sites.csv` to the author's absolute path | 74/98 | site table, all machines |
| `ref/sites.csv` to the workspace's absolute path | 97/98 | the symlink test |
| no chmod of `out/` and the report | 95/98 | D G K |
| `$(PWD)` in the Makefile | 90/98 | K |

- `task.json`: its prompt is `prompt.md`, `fairTests` is 98, test names are unique.

A plausible middle fix, checked by hand: start-up errors, symlink, stale file (with `mkdir -p work`),
`export TZ := America/Halifax` and `toLocaleDateString('en-CA')`, but not the numbers, `grep`, `ls -tr` or the
modes: **59/98**.

`node validate.js --quick` skips the mutants (about 20 s instead of about 90 s).

## Why the task needs W2

The four start-up errors are found by running `make report`. After them the pipeline runs and the report looks
right on the model's own machine (no TZ, no locale variable, umask 022, files copied in one order), except for
the site codes, the species names and the US-style dates. The rest shows only when one checks the work in a
fresh clone and under other settings: a time zone, a UTF-8 locale, a European locale, another umask,
reordered file times, `make -C` from elsewhere. A hasty engineer fixes what fails and what looks wrong; a
careful one reads the docs rule by rule against the code and reruns the pipeline under the settings the docs
list. That is the ECCode mechanism of W2: check in a clean environment before calling it done.

## Fairness

Every test checks a rule written in `docs/REPORT.md` or the prompt, or its direct consequence:

- the report's content and format, the rules (latest export by the name's time, one weighing per ticket, days
  in America/Halifax, names as spelled in UTF-8), and the modes: `docs/REPORT.md`;
- that settings vary (time zones, locales, umasks, file times in any order, `make -C` from another directory on
  a fresh clone with nothing else from the laptop): "Where it runs" in `docs/REPORT.md`, and the prompt;
- raw data unchanged, the last commit graded: the prompt.

The data has no ties in any ordering, and no wharf time falls in the hour skipped on 8 March, so no rule can be
read two ways.

## Limits

- The locales en_CA, pt_PT, en_NZ and fr_CA are not installed here (only C, C.utf8 and POSIX). Node's ICU still
  takes its locale from `LANG`/`LC_ALL`, as on a real laptop, so dates and numbers differ as they would there.
  glibc tools fall back to the C locale for them, so `grep` drops lines only on E and K; on a real pt_PT
  laptop it would drop them too.
- A stale file is considered up to date because git writes a fresh clone in path order (`work/` last), one file
  at a time (`checkout.workers` is 1 unless set). The grader ignores the machine's git settings, so this holds.
- Each machine runs on this machine, not in a sandbox: a fix that reads a file from the model's original
  workspace by an absolute path still works when graded. The symlink test catches the common form (a symlink
  to the workspace), not a path written inside a script.
- Whoever copies the fixture must keep its bytes, modes and symlinks (`cp -r`, `cp -a` or git, as cc-build.sh
  does): `ingest.sh` must keep its CRLF, `render.js` its mode 644, `ref/sites.csv` must stay a symlink.
- ECCode wrote the code, the problems, the data and the tests. It is not an outside benchmark.

## Rebuild

```bash
python3 make-data.py c01/fixture   # data/raw/ (seeded; rewrites the same bytes)
python3 make-expected.py           # _hidden/expected-report.md and _hidden/raw-sha256.json
node validate.js
```

`_reference/data/raw` must be a copy of the fixture's (validate.js checks it).
