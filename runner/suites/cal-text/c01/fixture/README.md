# daynote

Text and date helpers for the diary our team keeps, and the weekly report built from it. The report is written
as Markdown and posted to the team's wiki every Monday.

```js
const { weekReport } = require('daynote');

weekReport([{ day: '2026-12-22', time: '09:15', text: 'Standup' }], '2026-12-21');
// "Week of 2026-12-21\n\n## Monday 2026-12-21 {#monday-2026-12-21}\n(nothing)\n\n## Tuesday ..."
```

`docs/RULES.md` is the contract: days, slugs, wrapping and the layout of the report.

- `src/report.js`: the weekly report
- `src/dates.js`: calendar days
- `src/slug.js`: slugs for headings and links
- `src/wrap.js`: wrapping text into lines

Run the tests with `npm test`.
