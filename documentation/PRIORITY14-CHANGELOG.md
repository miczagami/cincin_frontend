# CinCin — Priority 14 Changelog: The Interactive Flavour Wheel

## Overview

Priority 14 makes the flavour wheel playable. Players can guess by tapping the wheel instead of
typing:

- A **flavour group** (inner ring) is worth **1 point**.
- A **specific note** (outer ring) is worth **2 points**.
- The producer bonus still applies, as it does for typed guesses.

The same wheel appears in three more places:

- **Results**, under a new **Wheel** tab: found, missed and wrong notes.
- **Palate Profile**: your hit rate per segment.
- **Poster**: a 2000px PNG made with the Priority 2 share-card pipeline.

The wheel has no flavour names built in. It draws whatever `GET /api/taxonomy/wheel` returns, so the
per-drink trees from P10 replace today's tree with no app change.

**Backend and frontend both change.** Both are on branch `claude/lucid-carson-w52cbw`:

- `cincin_backend`: the wheel endpoint, wheel guesses, the migration and seed colours.
- `cincin_frontend`: the rest.

Decisions taken (the agreed defaults):

| Question | Decision |
|----------|----------|
| Outline colour (spec says cin-cyan) | **cin-gold** (`#CBA135`), since the brand moved from cyan to espresso/gold. Wrong guesses stay cin-red. |
| A descriptor that only matches a note's generic name | 1 point, the same as typing that generic name |
| A wheel pick that matches no note | −1, with **no AI fallback**. The pick is exact, so there is nothing for the AI to interpret. |
| Test runner for components | Vitest + Testing Library + jsdom, **dev dependencies only** (see Dependencies) |
| Poster export | A **"Save wheel poster"** button on the results Wheel tab |
| Wheel endpoint auth | Same as the rest of the API: signed in and age-verified |

---

## What's New

### 1. Wheel endpoint (`GET /api/taxonomy/wheel`) — NEW (backend)

```
GET /api/taxonomy/wheel?drink=WINE&mode=CASUAL
→ { id: "drink:WINE", name: "Wine", level: "DRINK", colour: null, children: [ origin → cluster → descriptor ] }
```

**Query parameters**
- `drink` is one of `WINE`, `BEER`, `SPIRITS`, `SAKE`, `OTHER`. It is case-insensitive.
- `mode` is optional: `CASUAL`, `ENTHUSIAST` or `EXPERT`. Leave it out for every node.

**Filtering and order**
- Nodes are filtered by `drinkTypes` containing the drink and by `approved = true`. They are filtered by `minMode <= mode` only once P10 adds the `minMode` column; detection uses the Prisma datamodel at runtime.
- Siblings are ordered by `sortOrder`, then by `name`.

**Tree shape**
- With P10's `level` column, the tree comes straight from the levels.
- Until then, today's tree is adapted:
  - Each root becomes an origin group (id `origin:<id>`).
  - Generic children, and children with children of their own, become clusters.
  - A root's loose leaves gather in a cluster that carries the root's own id and name.

**Reveal-proof**
- The response holds only `{ id, name, level, colour, children }`, with no bottle, game or tasting-note data.
- A test asserts that no tasting-note fields appear.

**Colours**
- Order of precedence: a stored `FlavourNode.colour`, then the starter colour for the cluster's name, then a hash of the node id into a 12-colour fallback palette.
- Fault clusters take the five fault colours in turn. The source is `src/utils/wheelColours.js`.

**Caching**
- The response carries `Cache-Control: public, max-age=3600`.
- It also carries a weak `ETag` built from drink, mode, the taxonomy's latest `updatedAt` and its node count.
- `If-None-Match` is answered with `304`.

### 2. Wheel guesses (`flavourNodeId`) — UPDATED (backend)

`POST /api/games/:id/guess`, the socket `game:guess` event and offline sync rounds all accept an
optional `flavourNodeId` (a string, up to 64 characters).

**When the id is valid for the bottle's drink tree**
- The guess resolves to that node, and the text and AI resolution passes are skipped.
- A cluster finds a note named after the cluster or any of its descriptors, and scores as generic: 1 point.
- A descriptor finds a note named after it, and scores as specific: 2 points.
- Producer bonuses and claimed notes work as before.

**When it isn't valid** (an unknown id, an origin or drink id, or a node from another drink's tree)
- The guess falls back to today's text and AI matching, unchanged.

**Storage and results**
- The resolved node is stored on the guess only if the `Guess.flavourNodeId` column exists. P11 adds it.
- Results now carry `flavourNodeId` on each revealed note and each stored guess, which the reveal wheel uses.

### 3. Schema, migration and seed — UPDATED (backend)

The migration `20261207090000_flavour_wheel` adds three columns to `FlavourNode`:

| Column | Type | Purpose |
|--------|------|---------|
| `colour` | `String?` | The cluster's colour |
| `sortOrder` | `Int @default(0)` | Stable sibling order |
| `updatedAt` | `DateTime @default(now()) @updatedAt` | Feeds the ETag |

`prisma/seed.js` sets `sortOrder` by seed order. It writes the starter colours onto clusters whose names
match, but only where `colour` is null, so colours tuned in the database are kept.

### 4. `FlavourWheel` component — NEW

`src/components/wheel/FlavourWheel.jsx` draws the wheel. The pure `src/components/wheel/wheelLayout.js`
holds the layout maths, which has no DOM and is unit-tested.

```jsx
<FlavourWheel
  tree={tree}            // from /api/taxonomy/wheel
  variant="picker"       // 'picker' | 'reveal' | 'profile' | 'poster'
  onSelect={(node) => …} // picker: { id, name, level, clusterName, points }
  selectedId={id}
  dimmedIds={new Set()}  // claimed notes (competitive)
  reveal={{ [id]: 'found' | 'missed' | 'wrong' }}
  heat={{ [id]: 0..1 }}
  size={px}              // default: container width (ResizeObserver), max 560
/>
```

**Geometry**
- A d3-hierarchy `partition()` with leaf value 1, so every descriptor gets the same angle.
- Segments are drawn with d3-shape `arc()`, with `padAngle(0.002)` and 1px cin-black separators.
- Rings, as a share of the radius: hub 18%, origin 8%, cluster 26%, descriptor 48%.
- Descriptors are filled with their cluster's colour tinted 55% toward white.

**Hub**
- The CinCin logo mark with "play your palate".
- When zoomed in, the hub is a button labelled "Zoom out to every flavour group".

**Labels**
- Origin labels follow the ring on a `textPath`.
- Descriptor labels read outward along the radius, flipped 180° on the left half.
- Cluster labels read across the ring when the arc has room, otherwise along the radius.
- A label is hidden while its arc is under 1.1 × its font size. It reappears once zoomed.

**Label colour** (a deliberate change from the spec)
- The spec asks for white cluster labels. White on most of the poster colours is 1.6–3.6:1, which fails WCAG AA.
- Each label now takes white or `#1A1A1A`, whichever reads better on its fill.
- Every starter, fault and fallback colour, and each one's tint, reaches at least 4.5:1. A unit test checks this.
- In practice the dark colours keep white labels, and the light ones (citrus, yeast, tropical, …) get dark ones.
- Two fallback colours were darkened slightly so white reaches AA on them: `#C2554D` became `#BE534B`, and `#4C7FA8` became `#4879A0`.

**Picker**
- Tapping a cluster zooms it to 360° and picks it for 1 point.
- Tapping a descriptor picks it for 2 points.
- On the zoomed-out wheel, a descriptor under 24px at its outer edge is tapped as its cluster instead.
- The hub, "← All" or Escape zoom out, and the pick stays.
- The pick has a 2px gold outline, and the rest of the wheel fades to 45%.
- Claimed notes show at 30% and can't be picked. A claimed cluster can still be zoomed into, to reach its other notes.

**Zoom**
- 300ms with ease-in-out, run with `requestAnimationFrame`.
- With `prefers-reduced-motion`, the wheel jumps straight to the new zoom.
- Labels are left out mid-zoom and drawn again when the wheel settles (see Performance).

**Variants**

| Variant | Behaviour |
|---------|-----------|
| `reveal` | Found: gold outline plus a ✓. Missed: full colour, white dashed outline. Wrong guesses that resolved to a node: cin-red outline. Everything else at 25%. Taps zoom. |
| `profile` | Opacity is `0.2 + 0.8 × heat`, with the legend "Hit rate: low → high". |
| `poster` | Static, every label shown. |

**Accessibility**
- The SVG is a `role="group"` with an `aria-label`, e.g. "Wine flavour wheel".
- Each pickable segment is a `<g role="button">` labelled like "Red fruit, flavour group, 1 point" or "Raspberry, Red fruit, 2 points".
- A claimed cluster reads "…, flavour group, already claimed, zoom in".
- Keyboard: **one tab stop per ring** (clusters, then descriptors), arrows to move round the ring, Enter/Space to pick or zoom, and Escape to zoom out.
  - This is a roving tabindex, a deliberate change from "every segment `tabIndex=0`". With about 100 segments that would take about 100 Tab presses to get past the wheel.
- A dashed cream focus ring is drawn, because SVG `<g>` outlines are unreliable across browsers.

### 5. Lazy loading and offline — NEW / UPDATED

**Lazy loading**
- `LazyFlavourWheel.jsx` loads the wheel with `React.lazy` behind a skeleton.
- Game setup preloads the chunk (`preloadFlavourWheel()`) while the device is online, so a game played with no connection has it.
- If the chunk still can't load, or the wheel throws, an error boundary replaces **only the wheel**. It shows "The flavour wheel couldn't load." with **Try again** and, in games, **Guess by typing**. The screen around it carries on.
- The wheel chunks are about 8.9 kB gzipped in total: FlavourWheel 3.7, wheelLayout 3.9 and LazyFlavourWheel 1.3.
- The poster's code (1.6 kB) loads only when the poster button is used.

**Offline**
- `useWheelTree(drink, mode)` shows the device's cached tree first, then the network's, and caches what the network returns.
- `offlineGame.js` adds `cacheWheel` and `getCachedWheel`, keyed `wheel:<DRINK>:<MODE|ALL>` in the existing `cached-data` store. No DB_VERSION bump is needed.
- **Game setup**: once the bottle is cached for offline play, the wheel for its drink is fetched and cached too.
- **Offline games**:
  - `OfflineGameEngine.submitGuess(text, pick)` scores a wheel pick on the device, with the same rule as the server (`matchWheelPick` in `src/utils/wheelTree.js`).
  - The pick is recorded as `flavourNodeId` in the sync payload, so the server replays it by node.
- The service worker serves `/taxonomy/wheel` StaleWhileRevalidate, next to `/scan/taxonomy`.

### 6. Guessing on the wheel (`GamePlayPage.jsx`, `OfflineGamePlay.jsx`) — UPDATED

**Input control**
- A **Wheel | Type** segmented control (a radiogroup labelled "Guess with") sits above the guess input. It defaults to Wheel.
- The choice is remembered in Zustand plus localStorage (`cin_guess_input`, read and written inside try/catch) by `src/context/guessInputStore.js`.

**Wheel tab**
- The picker wheel.
- A sticky confirm bar showing **"Raspberry · 2 pts"**, or the prompt "Tap a flavour group or a specific note".
- The **Submit Guess** button sends `guessText = node.name` and `flavourNodeId = node.id` over REST or the socket.

**Type tab**
- Unchanged.

**Claimed notes (competitive)**
- `dimmedIds` comes only from the claimed-notes list the screen already shows, matched to wheel nodes by name, so nothing new leaks.
- The server's list holds the **words the finder guessed**. If "cherry" found Rainier cherry, the *cherry* group is greyed out, not the hidden note.
- Solo offline games grey out the notes already found.

**Turns and timer**
- Each turn change (pass-the-phone, or the next round) clears the pick and zooms the wheel out.
- The round timer and auto-skip are unchanged.

### 7. Results Wheel tab and poster (`ResultsWheel.jsx`, `wheelPoster.js`) — NEW

**Wheel tab**
- The results tabs are now Leaderboard · Tasting Notes · **Wheel** · Breakdown.
- The Wheel tab draws the reveal variant from each revealed note's `flavourNodeId` and each wrong guess's node, with a Found / Missed / Wrong guess legend.
- Notes with no node are left off the wheel and counted below it ("N notes aren't on the wheel"). They stay in the Tasting Notes list.

**Poster**
- **Save wheel poster** builds a 2160 × 2920 PNG with the existing `cardCanvas.js` pipeline: the logo, the title, a 2000px wheel with every label, and the footer **"Flavour group (inner ring) = 1 point · Specific note (outer ring) = 2 points"**. That footer fixes the poster's "OUTTER" and "2 point" typos.
- It goes to the share sheet where there is one, or downloads otherwise.
- `cardCanvas.js` gains a custom card size, prebuilt ops and custom painters (`cardImage(card, { wheel: paintWheel })`). Existing share cards are unchanged.

### 8. Palate Profile wheel card (`ProfileWheelCard.jsx`) — NEW

- The "Your Flavour Wheel" card sits above "All Categories".
- It shows the profile variant, fed from the existing per-category palate stats.
- Stats are matched to nodes by `nodeId` where a stat has one, otherwise by name. This is the fallback until P11 stores node ids.
- A drink picker covers Wine, Beer, Spirits and Sake, and starts on the drink the player has guessed most.

---

## Files Manifest

### New Files — Frontend (17)

| File | Destination | Purpose |
|------|-------------|---------|
| `FlavourWheel.jsx` | `src/components/wheel/FlavourWheel.jsx` | The wheel: picker, reveal, profile and poster variants |
| `wheelLayout.js` | `src/components/wheel/wheelLayout.js` | Pure layout maths: partition, zoom, labels, taps, ink |
| `LazyFlavourWheel.jsx` | `src/components/wheel/LazyFlavourWheel.jsx` | `React.lazy` wrapper, skeleton, preload, and the load-failure boundary |
| `ResultsWheel.jsx` | `src/components/wheel/ResultsWheel.jsx` | The results Wheel tab and the poster button |
| `ProfileWheelCard.jsx` | `src/components/wheel/ProfileWheelCard.jsx` | The Palate Profile wheel card |
| `wheelTree.js` | `src/utils/wheelTree.js` | Picks, claimed ids, reveal states, profile heat (pure) |
| `wheelPoster.js` | `src/utils/wheelPoster.js` | Poster card and canvas wheel painter |
| `useWheelTree.js` | `src/hooks/useWheelTree.js` | Fetches and caches the tree: cache first, then network |
| `guessInputStore.js` | `src/context/guessInputStore.js` | Wheel / Type choice (Zustand + localStorage) |
| `vitest.config.js` | `vitest.config.js` | Component test runner (jsdom) |
| `setup.js` | `tests/components/setup.js` | Cleanup and the `matchMedia` stub |
| `FlavourWheel.test.jsx` | `tests/components/FlavourWheel.test.jsx` | Component tests |
| `wheelPoster.test.js` | `tests/components/wheelPoster.test.js` | Poster layout and footer |
| `LazyFlavourWheel.test.jsx` | `tests/components/LazyFlavourWheel.test.jsx` | A wheel that can't load takes only itself down |
| `wheelLayout.test.js` | `tests/unit/wheelLayout.test.js` | Layout unit tests |
| `wheelTree.test.js` | `tests/unit/wheelTree.test.js` | Tree helpers and offline wheel scoring |
| `flavourWheel.spec.js` | `tests/e2e/flavourWheel.spec.js` | End-to-end: a solo game guessed on the wheel, then the results wheel |

### Updated Files — Frontend (19)

| File | Destination | What Changed |
|------|-------------|-------------|
| `package.json` | `package.json` | `d3-hierarchy`, `d3-shape`; dev: `vitest`, `@testing-library/react`, `@testing-library/dom`, `jsdom`; `test` runs unit + component tests, and `test:components` was added |
| `package-lock.json` | `package-lock.json` | Lockfile for the above |
| `GamePlayPage.jsx` | `src/pages/game/GamePlayPage.jsx` | Wheel / Type switch, picker, confirm bar, claimed dimming, per-turn reset |
| `OfflineGamePlay.jsx` | `src/pages/game/OfflineGamePlay.jsx` | The same, scored on the device |
| `GameSetupPage.jsx` | `src/pages/game/GameSetupPage.jsx` | Caches the wheel's tree along with the bottle, and preloads its code |
| `GameResultsPage.jsx` | `src/pages/game/GameResultsPage.jsx` | Wheel tab |
| `PalateProfilePage.jsx` | `src/pages/palate/PalateProfilePage.jsx` | Wheel card |
| `gameStore.js` | `src/context/gameStore.js` | `submitGuess(text, flavourNodeId)` over REST and the socket |
| `api.js` | `src/services/api.js` | `taxonomy.wheel({ drink, mode })` |
| `socketService.js` | `src/services/socketService.js` | `submitGuess(gameId, text, flavourNodeId)` |
| `offlineGame.js` | `src/utils/offlineGame.js` | `cacheWheel` / `getCachedWheel`; wheel picks scored and synced |
| `cardCanvas.js` | `src/utils/cardCanvas.js` | Custom size, prebuilt ops, custom painters |
| `sw.js` | `src/sw.js` | `/taxonomy/wheel` served StaleWhileRevalidate |
| `a11y.css` | `src/styles/a11y.css` | No native outline on wheel segments (the wheel draws its own) |
| `helpers.js` | `tests/e2e/helpers.js` | `signIn(browser, email, { guessBy })` and `rememberGuessBy(context, guessBy)` |
| `endGame.spec.js`, `offlinePlay.spec.js`, `smoke.spec.js`, `soloGame.spec.js` | `tests/e2e/` | Sign in with `guessBy: 'type'`, since these specs guess by typing. `offlinePlay` gains an offline wheel test. |
| `csp.spec.js` | `tests/pwa/csp.spec.js` | Signs in with `guessBy: 'type'` |

### New Files — Backend (6)

| File | Destination | Purpose |
|------|-------------|---------|
| `taxonomy.js` | `src/routes/taxonomy.js` | `GET /api/taxonomy/wheel` |
| `taxonomyService.js` | `src/services/taxonomyService.js` | Tree building, filters, ETag, node resolution and matching |
| `wheelColours.js` | `src/utils/wheelColours.js` | Starter, fault and fallback colours |
| `migration.sql` | `prisma/migrations/20261207090000_flavour_wheel/migration.sql` | `colour`, `sortOrder`, `updatedAt` on `FlavourNode` |
| `taxonomyWheel.test.js` | `tests/taxonomyWheel.test.js` | Endpoint tests |
| `wheelGuess.test.js` | `tests/wheelGuess.test.js` | `flavourNodeId` resolution and scoring |

### Updated Files — Backend (7)

| File | Destination | What Changed |
|------|-------------|-------------|
| `schema.prisma` | `prisma/schema.prisma` | `FlavourNode.colour`, `sortOrder`, `updatedAt` |
| `seed.js` | `prisma/seed.js` | `sortOrder` by seed order; starter colours where `colour` is null |
| `app.js` | `src/app.js` | Mounts `/api/taxonomy` |
| `gameService.js` | `src/services/gameService.js` | `flavourNodeId` short-circuit, stored if the column exists, node ids on results, offline replay |
| `games.js` | `src/routes/games.js` | Passes `flavourNodeId` |
| `game.js` | `src/validators/game.js` | Optional `flavourNodeId` on guesses and sync rounds |
| `socketServer.js` | `src/config/socketServer.js` | `game:guess` takes `flavourNodeId` |

### Import Changes

| Where | Import |
|-------|--------|
| `wheelLayout.js` | `import { hierarchy, partition } from 'd3-hierarchy'`, `import { arc } from 'd3-shape'` (lazy wheel chunk only) |
| `GamePlayPage.jsx`, `OfflineGamePlay.jsx` | `LazyFlavourWheel`, `useWheelTree`, `useGuessInputStore`, `wheelTree` helpers |
| `GameResultsPage.jsx` | `ResultsWheel` |
| `PalateProfilePage.jsx` | `ProfileWheelCard` |
| `GameSetupPage.jsx` | `fetchAndCacheWheel` from `useWheelTree`, `preloadFlavourWheel` from `LazyFlavourWheel`, `wheelDrinkOf` |
| `offlineGame.js` | `matchWheelPick` from `wheelTree.js` |
| backend `app.js` | `require("./routes/taxonomy")` |
| backend `gameService.js` | `require("./taxonomyService")` |

`d3-interpolate` was not needed: the zoom interpolates two numbers.

---

## Integration Steps

### 1. Backend

```bash
npm install
npx prisma migrate deploy   # adds colour, sortOrder, updatedAt to FlavourNode
npx prisma generate
npm run seed                # optional on an existing database: fills sortOrder and starter colours where colour is null
npm test
```

No new environment variables are needed.

### 2. Frontend

```bash
npm install
npm test            # unit (node --test) + component (vitest) tests
npm run build
```

### 3. Check the wheel endpoint

```bash
curl -H "Authorization: Bearer <token>" "http://localhost:4000/api/taxonomy/wheel?drink=WINE" -i
# 200, Cache-Control: public, max-age=3600, ETag: W/"…"
# Again with If-None-Match: <that ETag> → 304
```

### 4. Tune colours (optional)

Set `FlavourNode.colour` (a `#RRGGBB` string) on any cluster to override its starter or fallback colour.
The ETag changes on the next request, through `updatedAt`.

### 5. When P10 and P11 land

- **P10, `SAKE` in `DrinkCategory`**: the sake wheel fills in with no code change. Today it returns an empty tree.
- **P10, `FlavourNode.level` / `minMode`**: detected at runtime. The tree uses the levels, and `mode` filters by `minMode`.
- **P11, `Guess.flavourNodeId` / `GuestGuess.flavourNodeId`**: detected at runtime, and the resolved node is stored.
- **P11, node ids on palate stats (`nodeId`)**: the profile wheel matches by id rather than by name.

---

## Test Checklist

| Scenario | Expected |
|----------|----------|
| `GET /api/taxonomy/wheel?drink=WINE` | Tree drink → origins → clusters → descriptors, with colours on clusters and no tasting-note fields |
| `?drink=beer` | Upper-cased; same shape |
| `?drink=WHISKY` / `?mode=HARD` | 400 |
| No token | 401 |
| Repeat with `If-None-Match` | 304 |
| Open a game | Wheel is selected; the wheel draws with the hub "play your palate" |
| Tap a flavour group | Zooms to 360° over 300ms; bar reads "cherry · 1 pt" |
| Tap a specific note | Bar reads "French oak · 2 pts" |
| Submit | Request carries `flavourNodeId`; scored 1/2 (+1 for a producer's note) or −1 |
| "← All", the hub, Escape | Zoom out; the pick stays |
| OS reduced motion on | Zoom jumps with no animation |
| Competitive, a note claimed | The claimed words' nodes are greyed out at 30%; can't be picked (a group still zooms) |
| Pass the phone | The next player's wheel starts zoomed out with nothing picked |
| Switch to Type, reload | Type is remembered; the typed input and autocomplete work as before |
| Keyboard only | Tab reaches the cluster ring, then the descriptor ring; arrows move; Enter picks or zooms; Escape zooms out; focus ring visible |
| Screen reader | Segments read "Red fruit, flavour group, 1 point" / "Raspberry, Red fruit, 2 points" |
| Set up a game, go offline, play on the wheel | Wheel draws from the device; pick scored; game syncs once online |
| Wheel code unreachable (offline before it was ever loaded) | Only the wheel is replaced: "The flavour wheel couldn't load." with Try again and Guess by typing |
| Results → Wheel | Found (gold ✓), missed (white dashed), wrong (red); notes without a node counted below |
| Save wheel poster | 2160×2920 PNG; footer reads "Flavour group (inner ring) = 1 point · Specific note (outer ring) = 2 points" |
| Palate Profile | "Your Flavour Wheel" card, legend "Hit rate: low → high", drink switch |
| `npm test` (frontend) | 1,608 unit + 15 component tests pass |
| `npx playwright test --project=smoke` | Includes `flavourWheel.spec.js` and the offline wheel test |
| `npm test` (backend) | 53 suites, 2,398 tests pass |

---

## Measured Performance & Accessibility (approximate)

Lighthouse isn't installed in the build container, and no Lighthouse script is in the repository.
The game page was measured on a **production build** with Chromium, through Playwright and the DevTools
protocol, instead. These numbers are a guide, not a Lighthouse score. Run Lighthouse on a real
device before release.

| Measure | Result |
|---------|--------|
| Zoom animation, no throttle | 60 fps (worst frame 16.7ms) |
| Zoom animation, CPU 4× slower (a mid-range phone, roughly) | 57–60 fps (worst frame 33ms) |
| Zoom animation, CPU 6× slower | 40–55 fps |
| Game page, CPU 4× + slow network, warm cache: LCP / CLS / total blocking time | 0.4s / 0.03 / 6ms |
| Interactive elements without an accessible name | none |
| Wheel label contrast | ≥ 4.5:1 on every colour (unit-tested) |

**Performance**
- Before labels were left out mid-zoom, the 4× figure was 50–55 fps.
- Re-laying out about 100 runs of SVG text each frame was the cost.

---

## Dependencies

| Package | Kind | Why |
|---------|------|-----|
| `d3-hierarchy` ^3.1.3 | runtime | `partition()` |
| `d3-shape` ^3.2.1 | runtime | `arc()` |
| `vitest` ^3.2.7 | dev | Component test runner. Pinned to 3.2.x, because Vitest 4+ needs Vite 6+ and the app is on Vite 5.4. |
| `@testing-library/react` ^16.3, `@testing-library/dom` ^10.4 | dev | Component tests |
| `jsdom` ^31 | dev | DOM for component tests |

**Checks**
- No chart library, full d3 bundle or canvas wheel package was added.
- Each package was matched to its upstream project's published install instructions.
- `npm audit signatures` could not run here: the container's network proxy blocks the sigstore download. Run it once in CI or locally.

---

## Open Gaps (outside Priority 14)

| Gap | Owner | Effect today |
|-----|-------|--------------|
| `SAKE` is not in the `DrinkCategory` enum | P10 | The sake wheel is empty ("No flavour wheel for this drink yet") |
| Per-drink trees | P10 | Beer and spirits show today's shared tree (every node is tagged with every drink) |
| `minMode` on `FlavourNode`; games have no difficulty mode | P10 | `mode` is accepted, but no node is filtered by it; the game asks for every node |
| `Guess.flavourNodeId` columns | P11 | Wheel picks are resolved by node but not stored; the reveal links wrong guesses to nodes by their stored text |
| Tasting notes linked to nodes | P11 | Reveal and profile match notes to nodes by name; a note named differently from every node stays off the wheel (still in the list) |
| Synonyms | P11 | A wheel node scores only against notes named after it (or after its descriptors, for a cluster); a synonym typed by hand still goes through text/AI matching |

---

## Priority 14 Exit Criteria

| Item | Status |
|------|--------|
| The wheel renders from `/api/taxonomy/wheel` for all four drinks with no hard-coded labels | ✅ for Wine, Beer and Spirits; Sake renders its empty state until P10 adds `SAKE` to the enum. The component has no flavour names in it. |
| Picker: cluster = 1 pt, descriptor = 2 pts; submit sends `flavourNodeId` | ✅ (component, backend and e2e tests) |
| Zoom in and out is animated and honours reduced motion | ✅ (300ms; jumps with reduced motion; component tests) |
| Works offline for a cached bottle | ✅ (wheel cached at setup; offline e2e test) |
| Reveal and profile variants are live on the results and Palate Profile pages | ✅ |
| Keyboard and screen-reader path verified | ✅ (roving tab stops, arrows, Enter, Escape, labels; component and e2e tests) |
| No bottle or tasting-note data in the wheel payload (reveal-proof) | ✅ (backend test) |
| No tasting-qualification branding in any UI copy (the term the brief names) | ✅ (grepped across both repos' changes: none) |
| Lighthouse performance and accessibility on the game page are still 90+ | ⚠️ Not run as Lighthouse (not available here); the approximate measurements above are in line with 90+. Confirm with Lighthouse before release. |
| PRIORITY14-CHANGELOG.md delivered | ✅ |

---

*CinCin Priority 14 — The Interactive Flavour Wheel · 7 December 2026*
