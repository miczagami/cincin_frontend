# CinCin — Priority 10 Changelog: One Flavour Tree per Drink

## Overview

Priority 10 replaces the single shared flavour taxonomy with **one tree per drink**: Wine, Beer,
Spirits and, new in the app, **Sake**. Each tree has three levels:

- **Origin group**, the wheel's thin inner ring. It shows where a flavour comes from and is never a guess.
- **Cluster**, a flavour group, worth 1 point.
- **Descriptor**, a specific note, worth 2 points.

Each node also has the lowest **taste level** that shows it: Casual, Enthusiast or Expert. The host
picks a game's taste level at setup; Casual is the default. The level changes only what the wheel and
the guess box's suggestions offer. **Scoring is the same at every level**: a guess of any node of the
drink's tree counts.

The trees are CinCin's own. They are written as data, in `prisma/taxonomy/trees.js`, and reach every
database through a Prisma migration, production's included. Until now production's taxonomy table
was empty, because only the test seed filled it. So until this deploys:

- the flavour wheel can't appear in production;
- typed guesses get no taxonomy matching;
- autocomplete suggests nothing.

**Backend and frontend both change.** Both are on branch `claude/lucid-carson-w52cbw`.

Decisions taken (agreed before the work started):

| Question | Decision |
|----------|----------|
| Who writes the trees | Claude drafts all four; **you review them in the PR** (see "The trees, for review") |
| Wine's clusters | The marketing poster's fourteen, in its colours, plus a Faults group of five |
| Beer, Spirits, Sake | Clusters of their own, suited to each; about 50–90 descriptors per drink |
| Taste level | A Casual / Enthusiast / Expert picker at game setup, **Casual by default**. Any player may raise it, as it is not a Pro feature. It filters what is offered, not scoring. |

---

## What's New

### 1. The trees as data — NEW (backend)

`prisma/taxonomy/trees.js` holds the four trees, written to be read and reviewed:

```js
{ name: "Red fruit", colour: "#D93A3A", descriptors: "cherry, strawberry, raspberry | redcurrant, cranberry" },
//                                                        Casual                      | Enthusiast            | Expert
```

**Rules** (checked by `problemsWith`, and refused before a migration is written):
- Names are unique within a drink at every level, so a typed guess names exactly one node.
- A descriptor is never at a lower taste level than its cluster.
- Every cluster has at least one descriptor at its own level.
- An origin group takes the lowest level of its clusters, so Faults is an Enthusiast's group.
- Colours are `#RRGGBB` and set on clusters only. Fault clusters take the five fault colours in turn.

**Ids**
- Made from the drink, the level and the name when a node is first added: `wine-c-red-fruit`, `wine-d-cherry`, `sake-o-fruit-flower`.
- To rename a node after release, keep its old `id:`, so guesses and notes that point at it (P11) still do.

### 2. Migrations — NEW (backend)

| Migration | What it does |
|-----------|--------------|
| `20261208090000_flavour_trees_schema` | Adds `SAKE` to `DrinkCategory`; creates the `FlavourLevel` (ORIGIN, CLUSTER, DESCRIPTOR) and `TasteMode` (CASUAL, ENTHUSIAST, EXPERT) enums; **deletes the old unlevelled nodes**; adds `FlavourNode.level` (required) and `minMode` (default CASUAL), and `Game.tasteMode` (default CASUAL). |
| `20261208090100_flavour_trees` | **Generated** from `trees.js` by `node prisma/taxonomy/build.js <name>`: an upsert by id of all 377 nodes, one statement per level, parents first. It deletes nothing and can be run again. |

- `SAKE` is first used in the second migration. A value added to an enum can't be used until the migration that adds it has committed.
- Nothing pointed at a flavour node before this, so deleting the old tree is safe. Guesses and notes point at nodes from P11.
- To change the trees later, edit `trees.js` and write a new migration: `node prisma/taxonomy/build.js 2027…_flavour_trees_v2`. A test checks that the **newest** generated migration matches `trees.js`, so the file under review is what the database gets.

### 3. Taxonomy service — SIMPLIFIED (backend)

`src/services/taxonomyService.js`:
- **Removed**:
  - the P14 adapter for the old tree (`origin:` ids and loose leaves made into a cluster);
  - runtime detection of `level`, `minMode`, `sortOrder`, `colour` and `updatedAt`.
- **Kept**: detection of the P11 `Guess` / `GuestGuess` `flavourNodeId` columns.
- **New**:
  - `nodeNamed(text, drink)`: the cluster or descriptor of the drink's tree that a typed guess names, at any taste level;
  - `searchNodes(query, { drink, mode, limit })`: autocomplete.
- `wheelETag` is now `wheel-v2`, so clients holding the old tree's ETag refetch.

### 4. Typed guesses use the drink's tree — UPDATED (backend)

`gameService.matchViaTaxonomy` used to look a guess up by name across **every** node, with no drink filter. Now it
looks only in the bottle's own drink's tree, and judges the node found exactly as the wheel does:

- **A cluster** (typed "Red fruit", any case) finds any note in it, by the note's name or its generic name. It is not specific: 1 point.
- **A descriptor** finds the note it names (specific, 2 points), or a note it is the generic name of (1 point).
- **No note found**: the guess goes on to the AI pass, as before.

The resolved node (`resolvedNodeId`) comes back with the match, ready for P11 to store.

**Palate categories**: a wrong guess is now put in the **cluster** of the node it names in the bottle's drink's tree. The tree is read once per game, not once per guess.

### 5. Autocomplete — UPDATED (backend + frontend)

`GET /api/scan/taxonomy/search?q=&drinkType=&mode=&limit=`:
- **Results**: clusters and descriptors only, never origin groups.
- **Filters**:
  - the drink's tree;
  - the game's taste level, which shows that level's nodes and every level below.
- **Ordering**: names that start with the query come first.
- **Each result**: `{ id, name, level, isGeneric, parent }`. `isGeneric` means a cluster; `parent` is a descriptor's cluster.

`GET /api/scan/taxonomy?drinkType=&mode=` returns the drink's origin groups, each with its clusters and their descriptors.

**Validation**: both endpoints read their query through `matchedData`. `drinkType` and `mode` are case-insensitive, and Sake is accepted.

**Frontend**: `gameStore.searchTaxonomy` sends the bottle's drink and `config.tasteMode`. For a bottle with no tree of its own (`OTHER`), it sends no drink and searches every tree.

### 6. Sake — NEW (backend + frontend)

- **Backend**:
  - The drink lists now come from one module, `src/utils/drinks.js`: the scan search filter, the taxonomy routes, profile drink preferences, and the AI bottle-details cleaner.
  - The vision and web-lookup prompts accept `"SAKE"`.
  - Note synthesis describes a sake as its style and region.
- **Frontend**: sake gets a rice-white colour (`drinkColors.SAKE`) and 🍶 on the Buy page. The wheel, the Palate Profile wheel card and `wheelDrinkOf` already knew Sake from P14.

### 7. A game's taste level (`tasteMode`) — NEW (backend + frontend)

**Backend**
- `POST /api/games` takes `tasteMode` (any case). An unknown value is a 400; leaving it out means CASUAL.
- The game state (`GET /games/:id/state`), the lobby state and `game:started` all carry `tasteMode`.
- **Offline sync**: a game played offline keeps its taste level. A level this server doesn't know (a newer app's) syncs at Casual rather than being refused and lost.

**Frontend**
- **Game setup**: a **Taste Level** control with Casual "Everyday flavours", Enthusiast "More notes, and faults" and Expert "Every note we know". Its note reads: "Sets which flavours the wheel and suggestions offer. Scoring is the same at every level." It is a `radiogroup` of `radio`s and applies to every game type, solo included.
- **Offline wheel**: setup now saves the wheel for the chosen level, and saves it again whenever the level changes. This replaces caching every node.
- **During play**: `GamePlayPage` draws the wheel for `config.tasteMode`, read back from the server's game state. `OfflineGamePlay` draws it for the offline engine's `config.tasteMode`.
- **Offline engine**: it keeps the level (Casual by default) and sends it with the sync. `src/utils/tasteLevels.js` holds the levels and `tasteLevelOf`.

### 8. Test seed — UPDATED (backend)

`prisma/seed.js` no longer creates a taxonomy or sets wheel colours, because the migrations load the trees. It only logs the
node count. The seeded Penfolds' notes are unchanged. In the Wine tree they sit as:

| Note (generic name) | Wheel node |
|---------------------|------------|
| Rainier cherry (cherry) | cherry, in Red fruit |
| vanilla | vanilla, in Oak |
| dark chocolate (chocolate) | chocolate, in Oak |
| tobacco | tobacco, in Ageing / bottle age |
| blackberry, plum | in Black fruit |
| cedar | cedar, in Oak (Enthusiast) |
| French oak (oak) | the Oak cluster |

---

## The trees, for review

Generated from `prisma/taxonomy/trees.js`. **C** = Casual, **E** = Enthusiast, **X** = Expert. Each level also shows the
nodes of the levels before it. Change a tree in `trees.js`, not here.

#### Wine: 19 clusters, 91 descriptors (Casual 38 · Enthusiast 79 · Expert 91)

| Origin group | Cluster | Level | Colour | Casual | + Enthusiast | + Expert |
|---|---|---|---|---|---|---|
| Fruit | Red fruit | C | `#D93A3A` | cherry, strawberry, raspberry | redcurrant, cranberry | — |
| Fruit | Black fruit | C | `#8A1C3A` | blackberry, blackcurrant, plum, black cherry | blueberry | — |
| Fruit | Tree / stone / green fruit | C | `#F0A865` | apple, pear, peach, apricot | nectarine, white peach | — |
| Fruit | Citrus | C | `#8CC63F` | lemon, lime, grapefruit | orange peel, tangerine | — |
| Fruit | Tropical fruit | C | `#EE8547` | pineapple, mango, passionfruit | banana, lychee | guava |
| Fruit | Dried fruit | C | `#DB8AB0` | raisin, fig, prune | date, fruitcake | — |
| Vineyard | Floral | C | `#8C84C2` | rose, violet | honeysuckle, orange blossom, elderflower | — |
| Vineyard | Spice / herbal | C | `#2AA79E` | black pepper, mint | eucalyptus, liquorice, dried herbs | aniseed |
| Vineyard | Vegetable / herbaceous | C | `#4C9E5E` | cut grass, green pepper | asparagus | tomato leaf, blackcurrant leaf |
| Vineyard | Earth / mineral | C | `#95A84A` | wet stone, earth | flint, chalk | graphite |
| Vineyard | Noble rot | E | `#B9A6DB` | — | honey, ginger | saffron, marmalade |
| Winemaking | Microbial / yeast / lees | C | `#C6D44A` | bread, butter | brioche, biscuit, cream | yoghurt |
| Winemaking | Oak | C | `#C99B4A` | vanilla, toast, smoke, chocolate | coconut, cedar, clove, coffee | — |
| Age | Ageing / bottle age | C | `#B7793A` | tobacco, leather, mushroom, caramel | forest floor, walnut, toffee | petrol |
| Faults | Cork taint | E | `#8B2A3B` | — | wet cardboard, musty | damp cellar |
| Faults | Oxidised | E | `#A85C4A` | — | bruised apple, sherried | — |
| Faults | Volatile acidity | E | `#8E6148` | — | vinegar, nail polish | — |
| Faults | Reduction | E | `#B48CCB` | — | rotten egg, struck match | cabbage |
| Faults | Brettanomyces | E | `#D888B2` | — | barnyard | sticking plaster |

#### Beer: 19 clusters, 68 descriptors (Casual 18 · Enthusiast 47 · Expert 68)

| Origin group | Cluster | Level | Colour | Casual | + Enthusiast | + Expert |
|---|---|---|---|---|---|---|
| Malt | Bready & cereal | C | `#D9B26F` | bread, biscuit | cracker, cereal | — |
| Malt | Caramel & toffee | C | `#B8742F` | caramel, toffee | honey, brown sugar | molasses |
| Malt | Roasted | C | `#5A3A26` | coffee, dark chocolate, toast | cocoa, burnt | liquorice |
| Hops | Citrus | C | `#A9CB3D` | grapefruit, lemon, orange | lime | tangerine |
| Hops | Tropical fruit | C | `#F09A3E` | mango, passionfruit, pineapple | guava | lychee |
| Hops | Pine & resin | C | `#3F7A57` | pine | resin | dank |
| Hops | Floral & herbal | C | `#9A8FC9` | grass | hay, chamomile | geranium |
| Hops | Earthy & spicy | E | `#8C7A3E` | — | earthy, black pepper | tea leaf |
| Yeast | Fruity esters | C | `#DB6F8A` | banana, pear | apple, bubblegum | apricot |
| Yeast | Spicy phenols | E | `#2AA79E` | — | clove | white pepper, nutmeg |
| Yeast | Funky & sour | E | `#C6D44A` | — | barnyard, lactic | acetic, horse blanket |
| Additions & barrel | Added fruit | E | `#D93A3A` | — | cherry, raspberry | peach |
| Additions & barrel | Vanilla & spice | C | `#C99B4A` | vanilla | coconut, cinnamon | chilli |
| Additions & barrel | Barrel | E | `#B7793A` | — | oak, bourbon | sherry, raisin |
| Faults | Diacetyl | E | `#8B2A3B` | — | butter | butterscotch |
| Faults | Light-struck | E | `#A85C4A` | — | skunk | burnt rubber |
| Faults | Stale | E | `#8E6148` | — | wet cardboard | papery |
| Faults | Cooked vegetable | E | `#B48CCB` | — | cooked corn | cabbage |
| Faults | Acetaldehyde | E | `#D888B2` | — | green apple | emulsion paint |

#### Spirits: 19 clusters, 77 descriptors (Casual 23 · Enthusiast 57 · Expert 77)

| Origin group | Cluster | Level | Colour | Casual | + Enthusiast | + Expert |
|---|---|---|---|---|---|---|
| Fruit | Fresh fruit | C | `#F0A865` | apple, pear | peach, apricot | — |
| Fruit | Citrus | C | `#8CC63F` | lemon, orange peel | grapefruit, lime | — |
| Fruit | Red & dark fruit | C | `#8A1C3A` | cherry | blackcurrant, plum | strawberry |
| Fruit | Tropical fruit | E | `#EE8547` | — | pineapple, banana | mango |
| Fruit | Dried fruit | C | `#DB8AB0` | raisin | fig, prune | date |
| Botanical | Floral | C | `#8C84C2` | rose | heather, lavender | violet |
| Botanical | Herbal | C | `#2AA79E` | juniper, mint | coriander seed, aniseed | angelica |
| Botanical | Spice | C | `#B5534B` | cinnamon, black pepper | clove, nutmeg, ginger | cardamom |
| Base spirit | Grain & cereal | C | `#D9B26F` | malt, cereal | porridge, biscuit | grain husk |
| Base spirit | Agave & green | C | `#4C9E5E` | cooked agave | grass | olive brine, green chilli |
| Base spirit | Sugar & honey | C | `#D9A441` | honey, molasses | brown sugar | cane juice |
| Cask & smoke | Oak | C | `#C99B4A` | vanilla | toasted oak, cedar, coconut | sawdust |
| Cask & smoke | Caramel & toffee | C | `#B8742F` | caramel, toffee | butterscotch | fudge |
| Cask & smoke | Nutty & chocolate | C | `#7A4A2E` | chocolate, coffee | walnut, almond | marzipan |
| Cask & smoke | Smoke & peat | C | `#5E6A72` | smoke, peat | bonfire, iodine | tar, ash |
| Cask & smoke | Aged & rancio | E | `#B7793A` | — | leather, tobacco | rancio, furniture polish |
| Faults | Sulphur | E | `#8B2A3B` | — | struck match | rubber |
| Faults | Feinty | E | `#A85C4A` | — | musty | sweaty |
| Faults | Solvent | E | `#8E6148` | — | nail polish | glue |

#### Sake: 14 clusters, 50 descriptors (Casual 11 · Enthusiast 30 · Expert 50)

| Origin group | Cluster | Level | Colour | Casual | + Enthusiast | + Expert |
|---|---|---|---|---|---|---|
| Fruit & flower | Orchard fruit | C | `#F0A865` | apple, pear | white peach, green apple | — |
| Fruit & flower | Melon & tropical | C | `#EE8547` | melon, banana | pineapple, lychee | mango |
| Fruit & flower | Citrus | E | `#8CC63F` | — | yuzu, lemon | sudachi, grapefruit |
| Fruit & flower | Floral | E | `#8C84C2` | — | white flowers | cherry blossom, violet, jasmine |
| Rice & koji | Rice | C | `#E3D3AE` | steamed rice, rice cracker | mochi | rice bran |
| Rice & koji | Nutty | C | `#C9A66B` | almond, chestnut | sesame | walnut |
| Rice & koji | Koji & umami | E | `#A6B04A` | — | shiitake, dashi | seaweed, miso |
| Brewing | Lactic & creamy | C | `#E6C98F` | yoghurt, cream | butter | sour milk |
| Brewing | Sweet | C | `#D9A441` | honey | marshmallow | cotton candy |
| Brewing | Mineral & clean | E | `#95A84A` | — | wet stone, spring water | saline, chalk |
| Age | Aged & savoury | E | `#B7793A` | — | soy sauce, caramel | sherry, raisin |
| Age | Cedar wood | X | `#C99B4A` | — | — | cedar, smoke |
| Faults | Stale | E | `#8B2A3B` | — | wet cardboard | rancid nut |
| Faults | Light-struck | E | `#A85C4A` | — | skunk | burnt plastic |

**Notes on the draft**
- **Origin groups**:
  - Wine: Fruit, Vineyard, Winemaking, Age and Faults.
  - The others group by where a flavour comes from: Malt, Hops, Yeast… for beer; Rice & koji, Brewing… for sake.
- **Faults**: an Enthusiast's group in every drink, so a Casual game never shows them.
- **Wine's colours**: the poster's.
- **Beer, Spirits and Sake colours**: picked to sit with the poster's palette. The wheel works out label ink for contrast in the app, so pale clusters such as Sake's Rice still read.
- **Shared descriptor names**: a descriptor name can appear in more than one drink (cherry in Wine, Beer and Spirits), never twice within one drink.

---

## Files Manifest

### New Files — Backend (8)

| File | Destination | Purpose |
|------|-------------|---------|
| `trees.js` | `prisma/taxonomy/trees.js` | The four trees, as data |
| `build.js` | `prisma/taxonomy/build.js` | Rows from the trees, their checks, and the migration writer (CLI) |
| `migration.sql` | `prisma/migrations/20261208090000_flavour_trees_schema/migration.sql` | SAKE; level / taste-mode enums and columns; old tree deleted |
| `migration.sql` | `prisma/migrations/20261208090100_flavour_trees/migration.sql` | The trees, upserted (generated) |
| `drinks.js` | `src/utils/drinks.js` | `DRINK_CATEGORIES`, the one list of drinks |
| `taxonomyTrees.test.js` | `tests/taxonomyTrees.test.js` | The trees' rules, ids, colours, and that the migration matches them |
| `flavourTrees.test.js` | `tests/integration/flavourTrees.test.js` | Real database: four wheels, taste levels, `tasteMode` on games, a typed cluster scoring |
| `backendPRIORITY10-CHANGELOG.md` | `documentation/backendPRIORITY10-CHANGELOG.md` | Backend summary of this file |

### Updated Files — Backend (14)

| File | Destination | What Changed |
|------|-------------|-------------|
| `schema.prisma` | `prisma/schema.prisma` | `SAKE`; `FlavourLevel`, `TasteMode`; `FlavourNode.level`, `minMode`; `Game.tasteMode` |
| `seed.js` | `prisma/seed.js` | No taxonomy or colours: the migrations load the trees |
| `taxonomyService.js` | `src/services/taxonomyService.js` | Adapter and column detection removed; `nodeNamed`, `searchNodes`; `wheel-v2` ETag |
| `gameService.js` | `src/services/gameService.js` | Typed guesses matched in the drink's tree; palate clusters; `tasteMode` on create, state and offline sync |
| `scanService.js` | `src/services/scanService.js` | Taxonomy queries through `taxonomyService`; SAKE in prompts and note synthesis |
| `scan.js` | `src/routes/scan.js` | `mode` on the taxonomy routes; `matchedData`; shared drink list |
| `game.js` | `src/validators/game.js` | `tasteMode` on create (strict) and offline sync (unknown → CASUAL) |
| `auth.js` | `src/validators/auth.js` | Drink preferences accept SAKE |
| `games.js` | `src/routes/games.js` | `tasteMode` in `game:started` |
| `socketServer.js` | `src/config/socketServer.js` | `tasteMode` in the lobby state and `game:started` |
| `taxonomyWheel.test.js` | `tests/taxonomyWheel.test.js` | Levelled fixtures; taste-level filters; autocomplete tests |
| `wheelGuess.test.js` | `tests/wheelGuess.test.js` | Levelled fixtures; typed cluster names |
| `games.test.js` | `tests/integration/games.test.js` | Autocomplete checked against the wine tree at Casual |
| `gameSetupLimits.test.js` | `tests/integration/gameSetupLimits.test.js` | Offline sync keeps the taste level |

### New Files — Frontend (4)

| File | Destination | Purpose |
|------|-------------|---------|
| `tasteLevels.js` | `src/utils/tasteLevels.js` | The three levels, their copy, `tasteLevelOf` |
| `tasteLevels.test.js` | `tests/unit/tasteLevels.test.js` | Unit tests |
| `gameStoreTasteLevel.test.js` | `tests/components/gameStoreTasteLevel.test.js` | Sent on create, read from state, used by autocomplete |
| `PRIORITY10-CHANGELOG.md` | `documentation/PRIORITY10-CHANGELOG.md` | This file |

### Updated Files — Frontend (12)

| File | Destination | What Changed |
|------|-------------|-------------|
| `GameSetupPage.jsx` | `src/pages/game/GameSetupPage.jsx` | Taste Level picker; wheel cached for the chosen level |
| `gameStore.js` | `src/context/gameStore.js` | `config.tasteMode` (CASUAL): sent on create, read from state, reset; autocomplete by drink and level |
| `GamePlayPage.jsx` | `src/pages/game/GamePlayPage.jsx` | Comment: the wheel is the game's level's |
| `OfflineGamePlay.jsx` | `src/pages/game/OfflineGamePlay.jsx` | Wheel for the offline game's level |
| `offlineGame.js` | `src/utils/offlineGame.js` | Engine keeps `tasteMode`; sync payload carries it |
| `offlinePlay.js` | `src/utils/offlinePlay.js` | Starts an offline game at the setup's level |
| `wheelTree.js` | `src/utils/wheelTree.js` | `TREE_DRINKS` (the drinks with a tree) |
| `brand.js` | `src/theme/brand.js` | `drinkColors.SAKE` |
| `BuyPage.jsx` | `src/pages/commerce/BuyPage.jsx` | 🍶 for sake |
| `offlinePlay.test.js` | `tests/unit/offlinePlay.test.js` | Sync payload with the taste level; Casual by default |
| `flavourWheel.spec.js` | `tests/e2e/flavourWheel.spec.js` | The wine tree at Casual (Red fruit, vanilla in Oak, strawberry wrong); new Expert game test |
| `offlinePlay.spec.js` | `tests/e2e/offlinePlay.spec.js` | Offline wheel cached for `CASUAL`; vanilla in Oak |

### Import Changes

| Where | Import |
|-------|--------|
| backend `taxonomyService.js`, `scanService.js`, `scan.js`, `validators/auth.js` | `require("../utils/drinks")` |
| backend `scanService.js`, `scan.js` | `require("./taxonomyService")` / `require("../services/taxonomyService")` |
| backend `validators/game.js` | `TasteMode` from `@prisma/client` |
| `GameSetupPage.jsx` | `TASTE_LEVELS`, `tasteLevelOf` from `utils/tasteLevels` |
| `offlinePlay.js` | `tasteLevelOf` from `./tasteLevels.js` |
| `gameStore.js` | `TREE_DRINKS` from `utils/wheelTree` |

No dependencies were added in either repository.

---

## Integration Steps

### 1. Backend

Take a manual backup of the database before deploying. The first migration deletes every flavour
node; production's table is expected to be empty already.

```bash
npm install
npx prisma migrate deploy   # 20261208090000_flavour_trees_schema, then 20261208090100_flavour_trees
npx prisma generate
npm test
```

**On Sevalla**
- The "Migrate database" job runs `prisma migrate deploy` before each deploy. No configuration change is needed.
- **Don't run the seed on production**: it creates test users.

### 2. Frontend

```bash
npm install
npm test
npm run build
```

### 3. Check it

```bash
# Each drink has a wheel; Casual has no Faults
curl -H "Authorization: Bearer $TOKEN" "$API/api/taxonomy/wheel?drink=SAKE&mode=CASUAL"
# Autocomplete from the wine tree at Casual
curl -H "Authorization: Bearer $TOKEN" "$API/api/scan/taxonomy/search?q=berr&drinkType=WINE&mode=CASUAL"
```

### 4. Changing a tree later

```bash
# edit prisma/taxonomy/trees.js, then
node prisma/taxonomy/build.js 20270115090000_flavour_trees_v2
npm test   # taxonomyTrees.test.js checks the new migration matches trees.js
```

---

## Test Checklist

| Scenario | Expected |
|----------|----------|
| `GET /api/taxonomy/wheel?drink=WINE` | Fruit, Vineyard, Winemaking, Age, Faults; 19 clusters; 91 descriptors |
| `…&mode=CASUAL` | No Faults; 38 descriptors; cherry yes, blueberry no |
| `…&mode=ENTHUSIAST` / `EXPERT` | 79 / 91 descriptors; Faults shown |
| `?drink=SAKE` | Sake's own tree (14 clusters, 50 descriptors) |
| `?drink=OTHER` | Empty tree |
| Game setup | Taste Level shows Casual selected |
| Pick Expert, create | `POST /api/games` carries `tasteMode: "EXPERT"`; wheel shows Faults and cedar in Oak |
| Casual game, zoom Oak | vanilla, toast, smoke, chocolate; no cedar |
| Wheel: Red fruit on the Penfolds | Correct: 2 points (1 for the group, doubled as the producer's note) |
| Type "red fruit" | Same as the wheel: correct, not specific |
| Type a word that names nothing in the tree | AI pass, as before |
| Suggestions while typing "cork" in an Expert wine game | Request has `drinkType=WINE&mode=EXPERT`; "Cork taint" offered |
| Offline: set up, go offline, play on the wheel | Wheel for the chosen level drawn from the device; sync keeps the level |
| `POST /api/games` with `tasteMode: "SOMMELIER"` | 400 |
| Offline sync with an unknown level | Syncs at CASUAL |
| `npm test` (backend) | 54 suites, 2,425 tests |
| `npm run test:integration` (backend) | 32 suites, 597 tests |
| `npm test` (frontend) | Unit + component tests (19 component) |
| `npx playwright test --project=smoke` | Includes the updated wheel specs and the Expert game test |

---

## Open Gaps (P11)

| Gap | Effect today |
|-----|--------------|
| Guesses don't store their node (`Guess.flavourNodeId`, `GuestGuess.flavourNodeId`) | Resolved on every guess (wheel or typed) but not kept; the reveal links wrong guesses to nodes by their text |
| Tasting notes aren't linked to nodes | A descriptor pick is specific only when the note is named exactly like it ("vanilla"); "Rainier cherry" is found by **cherry** only through its generic name, so 1 point, not 2 |
| Note generation doesn't know the trees | AI-written notes' generic names may name no node |
| Palate stats are keyed by name | The profile wheel matches stats to nodes by name |
| Synonyms | "Stone fruit" or "blackcurrant leaf" spelled otherwise reach the AI pass, not the tree |

---

## Priority 10 Exit Criteria

| Item | Status |
|------|--------|
| One tree per drink (Wine, Beer, Spirits, Sake), ORIGIN → CLUSTER → DESCRIPTOR | ✅ 377 nodes; checked by `taxonomyTrees.test.js` and the integration suite |
| Each node has a `level` and a `minMode` | ✅ Both are required columns; the rules are checked before a migration is written |
| `SAKE` in `DrinkCategory`, across the API and the app | ✅ |
| Games have a `tasteMode`, picked at setup (Casual by default), that filters the wheel and autocomplete | ✅ (unit, component, integration and e2e tests) |
| Scoring is the same at every taste level | ✅ Picks and typed names resolve against the whole tree |
| The trees reach production | ✅ Through the migrations, not the test seed |
| The wheel still has no flavour names built in | ✅ The e2e specs name nodes; the components don't |
| No tasting-qualification branding anywhere (the term the brief names) | ✅ |
| PRIORITY10-CHANGELOG.md delivered | ✅ |

---

*CinCin Priority 10 — One Flavour Tree per Drink · 7 December 2026*
