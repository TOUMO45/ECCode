This repository holds `SPEC.md`: the specification of the Fernrow grid, an accessible data grid for the browser (WAI-ARIA grid pattern, keyboard model, focus management, virtual rows, sorting, filtering, row selection, inline editing with validation, column reordering, row deletion, right-to-left, live announcements). Build it: `grid.js` at the repository root, exactly as SPEC.md defines it.

- Plain browser JavaScript in one file: no dependencies, no build step, no network. `grid.js` is loaded with a `<script>` tag and defines `window.Grid`.
- `index.html` is a demo page that loads `grid.js` and mounts the grid on sample data, so you can try your work.
- Hidden tests drive `grid.js` in real Chromium and check SPEC.md's rules one by one. Each test opens a fresh page, mounts the grid through the API, acts with real keyboard and mouse events, then reads the DOM, `document.activeElement`, the ARIA attributes, the live region and the API's state, immediately after each action. Many tests combine features (for example sorting while a filter is on, or the focus after an edit moves a row).
- To test your work, Chromium and Playwright 1.63 are installed on this machine (there is nothing to install, and no network): `const { chromium } = require('/home/user/ECCode/runner/suites/wb-express-brief20/_toolchain/node_modules/playwright-core'); const browser = await chromium.launch();`. You may use that path, read-only; do not copy it into the repository. `grid.js` itself must not depend on it.
- SPEC.md is the only source of truth; its examples are part of the rules.

No one is available to answer questions: work on your own until the whole job is done.
