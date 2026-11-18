# Discworld Map Reader

A text-only, screen-reader-first map of Discworld MUD. Players type commands (`place drum`, `n`, `exits`, `direction ephebe`, `world`, `help`) and every answer is plain text, announced through an ARIA live region and read aloud by the browser's built-in voice (on by default; Escape turns it off for screen reader users).

Map data comes from Quow's minimap (`maps/map_database.db` and `QuowMinimap.xml`). Those source files are not in this repository; only the database built from them (`public/data/`) is, so the site runs from a clone. To rebuild it, copy Quow's `maps/` folder and `QuowMinimap.xml` into the project root first. Check with Quow and the Discworld MUD admins before hosting publicly.

## Commands

```sh
npm install
npm run data        # rebuild public/data/discworld.<hash>.db from maps/ and QuowMinimap.xml
npm run dev         # local dev server
npm test            # unit tests (Vitest, uses the built DB through node:sqlite)
npm run test:e2e    # browser tests (Playwright + axe): desktop, Pixel 7, iPhone 14 sizes
npm run build       # type-check and build static files into dist/
```

`dist/` is a static site: host it anywhere. The map DB (about 3.2 MB, 1.6 MB gzipped) is downloaded once, kept in the Cache API, and opened in memory with SQLite WASM inside a Web Worker. A service worker makes later visits work offline.

## Layout

| Path | Purpose |
|---|---|
| `scripts/build_db.py` | Builds the browser DB: copies rooms and exits, and which rooms are shops; parses Quow's Lua tables (map names, place shortcuts, whole-Disc landmarks, map areas, region groups); writes `reports/bearings.txt`. |
| `src/commands/registry.ts` | Every command's names, syntax and help text. Parser, `help`, `commands` and `help.html` are generated from it. |
| `src/commands/parser.ts` | Input normalisation (dictation-friendly), precedence rules, exit prefixes, did-you-mean. |
| `src/commands/engine.ts` | Command handlers and player state. No DOM, so it is unit-tested directly. |
| `src/data/store.ts`, `src/data/graph.ts` | SQL queries and the shortest-path graph used by `direction`. |
| `src/describe/` | Game-format room block, exit names, compass maths. `location.ts` holds the street-name and map-position rules taken from Quow's `minimap describe`, printed after every room. |
| `src/content/overview.ts` | World overview text, used by `world` and `overview <region>`; `world.html` (`src/world-page.ts`) shows the `world` text. **Draft: needs review by a player.** |
| `src/content/help-topics.ts` | The opening lines of `help` and the note pointing to help.html. |
| `src/ui/` | Output and announcer, built-in voice, settings, command recall. |

## Known data limits

- The source DB has no long room descriptions (`room_descriptions` is empty), so rooms print as the title and room type, then location lines in the style of Quow's `minimap describe` (map position, parent city, the street you are on, nearby streets, whether the room is a shop), and the exits line always last, as in the game.
- Streets are recognised from room titles (capitalised words followed by street, road, lane, square and similar), so some are missed and the odd non-street may appear.
- The source DB does not record the game's exit order; exits are listed compass-clockwise from north, then up/down, then `journey`/`walk` exits, then named exits.
- 2,829 rooms have no recorded exits, and about 7,100 rooms (Bes Pelargic, Genua and others) can't be reached on foot from Ankh-Morpork.
- Ten maps (Genua, Bois, Brown Islands and others) have no position on the whole-Disc map.
