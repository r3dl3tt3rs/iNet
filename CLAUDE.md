# I-Net: rules for working in this repository

This repository is public and is served as-is by GitHub Pages. Pushing to `main` deploys to the owner's phone and Mac.

- Never commit data: no contacts, backups, starter data, CSV exports, API keys or client secrets. `.gitignore` blocks the usual names; check `git status` before every commit anyway.
- Static app, no build step: classic script tags, everything on `window.NW`. Add a script tag in `index.html` for any new file.
- Every release: bump `NW.VERSION` in `js/main.js` and `version` in `version.json` to the same value (the running app compares them to reload itself), bump `CACHE` in `sw.js`, and write a one-line `notes` in `version.json`.
- Navigation goes through `NW.nav` (js/core/nav.js): screens, pages inside screens (`#firms/<key>`) and contact cards (`?p=<id>`) live in the address and history. Anything someone should be able to go back to belongs in the address, not in a view's private state. Open cards with `NW.detail.open(id)` or `NW.nav.person(id)`, pages with `NW.nav.go(path)`.
- Keep old data files loading. Data format changes must be additive; `store.merge` and `store.valid` must still accept older files.
- No em dashes in anything the user reads or sends. Drafts pass through `NW.util.noDash`.
- Test before pushing: run the app headless with fake Claude and Drive and check for script errors. Never test against the owner's real data or key.
- Fuller design notes live in the owner's Claude project, not here.
