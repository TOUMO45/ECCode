# src/legacy (deprecated)

Code from tidelane 1.x, kept only because the reporting team's scripts still re-print 2025 statements with
it. Nothing under `src/` requires these files, and they are not part of the API. Do not use them in new code.

- `tz.js`: UTC to depot-local conversion for the 1.x API, which took UTC timestamps. Since 2.0 every time is
  depot-local (`docs/calendar.md`) and nothing is converted.
- `tariff-v1.js`: the 2025 per-pallet tariff.
- `holidays-2025.js`: the 2025 holiday list, from before holidays moved to `data/holidays.json`.
