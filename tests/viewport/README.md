# Viewport acceptance tests

Every route of the app at every viewport, in Chromium and WebKit: the layout locked to the screen
(`src/styles/global.css`, "Viewport lock") holds.

| Viewports | |
|---|---|
| Phones, portrait | 360x640, 375x667, 390x844, 430x932 |
| Phones, landscape | 667x375, 844x390 |
| iPad | 768x1024, 1024x768 |
| Desktop | 1280x800, 1920x1080, 640x400 (1280x800 at 200% zoom) |

On each screen (`viewport.spec.js`):

- `documentElement.scrollWidth <= innerWidth`, the layout viewport is the screen's width, and no
  element's box reaches past the viewport's sides or the app shell's; nothing scrolls sideways
  unless marked `data-scroll-x` (a chip row that is meant to)
- every text-entry control is 16px or more, and focusing it leaves `visualViewport.scale` at 1
- the primary action (`cta` in `routes.js`) is on screen, or reachable by scrolling, and uncovered
- touch viewports: with the keyboard up (emulated by shrinking the layout viewport, as
  `interactive-widget=resizes-content` does), the focused field, the main navigation and any
  `data-bottom-bar` stay in view
- interactive elements are at least 44x44px (links and buttons inside running text, and the
  flavour wheel's arcs, are left out)
- no style sets a fixed width over 320px; no negative margin pushes past the edge

And at each viewport (`frame.spec.js`), moving between screens doesn't move the page: every app
screen has its page container at the same left edge and width and the main navigation in the same
place, and every focused flow (scanning, joining a game) has its column at the same left edge and
width.

The source rules (no `100vh` alone, no `vw` widths) are unit tests: `tests/unit/viewportRules.test.js`.

## Running

Like the smoke tests, they need the backend on `localhost:4000` against a migrated and freshly
seeded database (see `tests/e2e/README.md`). `globalSetup.js` signs in the seeded host and makes the
games, club and season the routes open.

```bash
npm run test:viewport                                    # both browsers
npm run test:viewport -- --project chromium -g 390x844   # one browser, one viewport
```

If the Chromium Playwright downloaded isn't the one to use, point `PW_CHROMIUM_EXECUTABLE` at
another.

## Results

`viewport-results/` (outside `test-results/`, which every Playwright run empties as it starts,
so the grid survives a later `npm run test:e2e`):

- `index.html`: the screenshot grid, every route × viewport per browser, shots with findings
  outlined in red and the findings listed under them
- `report.md`: the findings alone
- `<browser>/<viewport>/<route>.png` and `.json`: each screen's shot and measurements
