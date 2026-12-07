# CinCin — Priority 11 Changelog: Notes, Guesses and Palate Stats on the Flavour Trees

## Overview

Priority 10 gave each drink its own flavour tree. Priority 11 makes everything that names a flavour
**point at a node of that tree**, instead of being matched by its words every time it is read:

- every **tasting note** stores the node it is (`flavourNodeId`);
- every **guess**, a player's or a guest's, stores the node it resolved to, right or wrong;
- every **palate stat** on a drink's row stores its node (`nodeId`), and the Palate Profile's wheel is
  lit from those, drink by drink.

Nodes also gain **aliases**, other words for the same flavour ("passion fruit" for passionfruit,
"oaky" for Oak), and a word now finds its node **as a plural too** ("cherries" finds cherry). So a
synonym or a plural typed as a guess scores as the node it names, with no AI call.

Existing notes, guesses and palate stats are **backfilled by name** by a migration, with the same
matching the app now uses.

**Backend and frontend both change.** Both are on branch `claude/lucid-carson-w52cbw`.

Decisions taken (agreed with Priority 10):

| Question | Decision |
|----------|----------|
| Where aliases live | In `prisma/taxonomy/trees.js`, beside the names, and loaded by the same generated migration |
| Plurals | Matched by rule (`-ies` → `-y`, `-es`, `-s`, never `-ss`), not listed as aliases |
| A word that is both a name and an alias | Can't happen: `build.js` refuses it. The one exception is an origin group's name ("malt" may be an alias), as origin groups are never guessed |
| Aliases on the wheel | Never: the wheel payload is unchanged (and so is its ETag key) |
| Palate category of a guess | The name of its node: a right guess, its note's node; a wrong one, the node it resolved to. With no node, the words, as before |
| Old data | Backfilled by name in a migration; anything that names no node is left unlinked |

---

## What's New

### 1. Aliases — NEW (backend)

`prisma/taxonomy/trees.js` now lists aliases for 165 nodes (242 aliases):

| Drink | Aliases | Nodes with one |
|-------|---------|----------------|
| Wine | 93 | 62 |
| Beer | 63 | 42 |
| Spirits | 51 | 35 |
| Sake | 35 | 26 |

- A cluster has `aliases: [...]`; a descriptor has them in brackets, split by "/":
  `"passionfruit (passion fruit / granadilla)"`.
- Aliases are stored lowercased and single-spaced, as words are matched.
- `build.js` checks that each alias is unique among its drink's names and aliases, and generates
  `20261209090100_flavour_tree_aliases`, which upserts the 379 nodes with their aliases.
- Two descriptors are new in Spirits: **white pepper** (Spice, Enthusiast) and **dried apricot**
  (Dried fruit, Expert). Spirits now has 79 descriptors.

### 2. Links to the trees — NEW (backend)

Migration `20261209090000_flavour_node_links`:

- `flavour_nodes.aliases TEXT[]`, default empty;
- `tasting_notes.flavourNodeId`, `guesses.flavourNodeId`, `guest_guesses.flavourNodeId`, each indexed;
- `palate_categories.nodeId`;
- each a foreign key to `flavour_nodes(id)`, `ON DELETE SET NULL`. Nodes are never deleted by the
  tree migrations (one is unapproved instead), so the links stay put.

### 3. Backfill by name — NEW (backend)

Migration `20261209090200_flavour_node_backfill` links what was played before, in the bottle's own
drink's tree, by the same matching the app uses:

| What | Linked by |
|------|-----------|
| Tasting note | its name, else its generic name |
| Guess, guest guess | its words, else the note it found |
| Palate category (a drink's row) | its name |

A word is matched lowercased and single-spaced, as a cluster's or descriptor's name or alias, then
without a plural ending. Rows already linked are left alone, so it can run again. `[auto-skip]`
turns are skipped. Aggregate palate rows (no drink) get no node, as a node is one drink's.

### 4. Taxonomy service — UPDATED (backend)

- `taxonomyIndex(drink)` reads the drink's whole tree once, indexed by id, name and alias.
- `nameKeys(text)` gives the keys a word is looked up by, best first: as typed, then singular.
- `nodeNamed`, `resolveWheelNode` take an index, so a guess reads the tree once.
- `nodeForNote(note, index)` is the node a note is, by its name, else its generic name.
- `matchWheelNode` matches a note's words against a node's names *and* aliases.
- Autocomplete also finds a node by an alias equal to the words typed ("passion fruit" suggests passionfruit).
- The schema detection (`schema.guessNode`) is gone: the columns always exist now.

### 5. Guesses store their node — UPDATED (backend)

- A wheel pick stores the node picked, right or wrong (as in Priority 14).
- A typed guess stores the node its words name, by name or alias, singular or plural, **right or
  wrong**. When its words name none but it found a note (an exact note name, or an AI match), it
  stores that note's node.
- Results' `flavourNodeId`s come from what is stored first, then from the words, as before.

### 6. Notes store their node — UPDATED (backend)

- `scanService.upsertNotes` sets `flavourNodeId` on every note it writes or upgrades.
- The AI note-writing prompt lists the drink's tree's names and asks for each note's `generic` from
  them where one fits, so new notes land on the tree.
- `GET /api/bottles/:bottleId/cache` (offline play) now carries each note's `flavourNodeId`, so the
  offline wheel matches a pick by node, as the server does.
- The test seed puts its notes on the trees after seeding.

### 7. Palate stats by node — UPDATED (backend + frontend)

- `updatePalateStats` puts each guess in a node: a right guess in its note's node, a wrong one in the
  node it resolved to. The category is that node's name, so right and wrong guesses of a flavour count
  against the same row.
- `recordGameResults` stores the node on the drink's row only.
- `GET /api/palate` now also returns `nodeAccuracy`: `[{ drinkType, nodeId, category, accuracy,
  totalGuesses, correctGuesses, gamesAppearedIn, confidence }]`, all-time from the rows, or recent form
  from the last games' guesses.
- **Frontend:** the Palate Profile's wheel is lit from `nodeAccuracy` for the drink shown
  (`profileWheelStats`), so beer's "oak" no longer lights wine's Oak. Against an API without
  `nodeAccuracy`, it falls back to matching categories by name, as in Priority 14.

---

## Files Manifest

### New Files — Backend (4)

| File | Purpose |
|------|---------|
| `prisma/migrations/20261209090000_flavour_node_links/migration.sql` | Aliases column; node links on notes, guesses and palate rows |
| `prisma/migrations/20261209090100_flavour_tree_aliases/migration.sql` | Generated: the trees with their aliases |
| `prisma/migrations/20261209090200_flavour_node_backfill/migration.sql` | Links existing rows by name |
| `documentation/backendPRIORITY11-CHANGELOG.md` | Backend summary |

### Updated Files — Backend (14)

| File | Change |
|------|--------|
| `prisma/schema.prisma` | `FlavourNode.aliases`; `flavourNodeId` on TastingNote, Guess, GuestGuess; `PalateCategory.nodeId` |
| `prisma/taxonomy/trees.js` | Aliases; two Spirits descriptors |
| `prisma/taxonomy/build.js` | Parses, checks and writes aliases |
| `prisma/seed.js` | Links seeded notes to the trees |
| `src/services/taxonomyService.js` | Index with aliases, plurals, `nodeForNote`, alias autocomplete |
| `src/services/gameService.js` | Guesses store their node; palate by node; offline cache carries note nodes |
| `src/services/scanService.js` | Notes store their node; prompt asks for the tree's names |
| `src/services/palateProfileService.js` | Node on drink rows; `nodeAccuracy` |
| `tests/wheelGuess.test.js` | Aliases, plurals, stored nodes |
| `tests/taxonomyTrees.test.js` | Alias parsing and checks |
| `tests/taxonomyWheel.test.js` | No aliases in the wheel; alias autocomplete |
| `tests/palate.test.js` | Node on drink rows |
| `tests/sourceTastingNotes.test.js` | Notes linked; prompt lists the tree |
| `tests/integration/flavourTrees.test.js` | End to end, against the migrated database |

### New Files — Frontend (2)

| File | Purpose |
|------|---------|
| `tests/e2e/profileWheel.spec.js` | The profile wheel lit by node, drink by drink |
| `documentation/PRIORITY11-CHANGELOG.md` | This changelog |

### Updated Files — Frontend (4)

| File | Change |
|------|--------|
| `src/utils/wheelTree.js` | `profileWheelStats(drink, profile)` |
| `src/components/wheel/ProfileWheelCard.jsx` | Lit from `nodeAccuracy` for the drink shown |
| `src/pages/palate/PalateProfilePage.jsx` | Passes `nodeAccuracy` |
| `tests/unit/wheelTree.test.js` | `profileWheelStats` |

No new dependencies.

---

## Integration Steps

### 1. Backend

Take a manual backup of the database first: the backfill writes to existing rows.

```bash
npx prisma migrate deploy
```

```bash
npx prisma generate
```

On Sevalla, the existing "Migrate database" job runs the three migrations. The backfill is a few
set-based `UPDATE`s; at today's data size it takes well under a second.

### 2. Frontend

Deploy as usual. The profile wheel works against the old API too (by name), so the order of the two
deploys doesn't matter.

### 3. Check it

```bash
psql "$DATABASE_URL" -c 'SELECT count(*) FILTER (WHERE "flavourNodeId" IS NOT NULL) AS linked, count(*) FROM tasting_notes'
```

Then in a game of a wine, type **red berries**: it scores as Red fruit (1 point).

---

## Test Checklist

- [x] Backend unit: `npm test` (54 suites, 2,439 tests)
- [x] Backend integration: `npm run test:integration` (32 suites, 603 tests; migrations applied from empty, seed linked)
- [x] Backfill run by hand on old-style rows, then again: plurals, aliases, extra spaces, a note by
      its generic name, beer's "oak" to beer's tree; a second run changes nothing
- [x] `prisma migrate diff` from the migrated database to the schema: empty
- [x] Frontend unit: `npm run test:unit` (1,613 tests)
- [x] Frontend components: `npm run test:components` (19 tests)
- [x] Frontend e2e smoke: `npx playwright test --project=smoke` (238 of 239 passed against the P11 backend; the one failure, `expiredGame.spec.js`, was a race in the spec's route callback after the test ended, and passed 3 of 3 when run again)
- [ ] Production: notes linked after deploy (step 3), and a guess of "red berries" scores

---

## Open Gaps

- Offline play matches typed guesses by name only: it has the wheel, which carries no aliases. The
  server judges each guess again when the game syncs, so the synced score uses aliases.
- Aggregate palate rows (all drinks) stay keyed by category name. "Strengths" and "weaknesses" still
  read them.
- Guesses that name no node (free words, or a flavour the trees lack) stay unlinked.

---

## Priority 11 Exit Criteria

- [x] Notes, guesses and guest guesses store the node of the drink's tree they are
- [x] New notes are linked when written; the AI is asked for the tree's names
- [x] Existing data is backfilled by name, re-runnably
- [x] Palate stats on a drink's rows carry their node; the profile wheel is lit by node
- [x] Aliases and plurals score as their node, and autocomplete finds aliases
- [x] Aliases never reach the wheel the app is sent
