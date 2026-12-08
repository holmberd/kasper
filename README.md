# Discworld Map Reader

A text-only, screen-reader-first map of Discworld MUD. Players move across the whole Disc in 20-mile squares, starting over Ankh-Morpork, by typing directions (`n`, `east`, `sw`), `look`, `world` and `help`. Each square describes its places, terrain, rivers and which way they flow, roads and the town each heads towards, any map edge, and the position (row and column). Every answer is plain text, announced through an ARIA live region and optionally read aloud by the browser's built-in voice for people without a screen reader (off by default; type voice on or press Escape).

Room-by-room walking and place search (`place drum`, exits, `back`, `direction`) still exist in the code and database as the engine's "rooms" mode, tested, but hidden from players: `src/commands/registry.ts` marks those commands `mode: "rooms"`.

Map data comes from Quow's minimap (`maps/map_database.db` and `QuowMinimap.xml`). Those source files are not in this repository; only the database built from them (`public/data/`) is, so the site runs from a clone. The one exception is Quow's whole-Disc map image, which the build copies to `public/data/map.<hash>.png` for the `map on` picture (the owner's choice). To rebuild it, copy Quow's `maps/` folder and `QuowMinimap.xml` into the project root first. Check with Quow and the Discworld MUD admins before hosting publicly.

## Commands

```sh
npm install
npm run data        # rebuild public/data/discworld.<hash>.db from maps/ and QuowMinimap.xml (needs Pillow and NumPy: scripts/requirements.txt)
npm run dev         # local dev server
npm test            # unit tests (Vitest, uses the built DB through node:sqlite)
npm run test:e2e    # browser tests (Playwright + axe): desktop, Pixel 7, iPhone 14 sizes
npm run build       # type-check and build static files into dist/
```

`dist/` is a static site: host it anywhere. The page loads only the grid file, `data/grid.<hash>.json` (2.1 MB, about 160 KB compressed), and the map picture when `map on` is used. The room database (`data/discworld.<hash>.db`, 3.2 MB) is still built and shipped, for the hidden room mode, but is not loaded; that mode would open it with SQLite WASM in a Web Worker (`src/db/`). A service worker makes later visits work offline.

## Layout

| Path | Purpose |
|---|---|
| `scripts/build_db.py` | Builds the browser DB: copies rooms and exits, and which rooms are shops; parses Quow's Lua tables (map names, place shortcuts, whole-Disc landmarks, map areas, region groups); writes `reports/bearings.txt`. |
| `scripts/build_grid.py` | Cuts Quow's whole-Disc terrain map (`maps/discwhole.png`, one pixel per mile) into 20-mile squares: terrain, seas, towns, roads (followed to the first town) and rivers (flow worked out from distance to the sea). Writes `public/data/grid.<hash>.json` (the only data the page loads) and `reports/grid.txt`, which lists uncertain terrain and unnamed town markers to review. |
| `scripts/grid/` | Hand-edited reference data for the grid: the colour key, terrain names by region (from the Discworld MUD wiki, saved in `wiki-terrains.md`), named areas, seas and rivers, and extra town names (`places.json`, for the unnamed settlements in the report). |
| `src/commands/registry.ts` | Every command's names, syntax and help text, and which mode it belongs to. Parser, `help` and `help.html` are generated from it. |
| `src/commands/parser.ts` | Input normalisation (dictation-friendly), precedence rules, exit prefixes, did-you-mean. |
| `src/commands/engine.ts` | Command handlers and player state. No DOM, so it is unit-tested directly. |
| `src/data/store.ts`, `src/data/graph.ts` | SQL queries and the shortest-path graph used by `direction`. |
| `src/describe/` | `grid.ts` words a grid square. Game-format room block, exit names, compass maths. `location.ts` holds the street-name and map-position rules taken from Quow's `minimap describe`, printed after every room. |
| `src/content/overview.ts` | World overview text, used by `world` and `overview <region>`; `world.html` (`src/world-page.ts`) shows the `world` text. **Draft: needs review by a player.** |
| `src/content/help-topics.ts` | The opening lines of `help` and the note pointing to help.html. |
| `src/ui/` | Output and announcer, built-in voice, settings, command recall, and `map-view.ts`: the `map on` picture (Quow's map around your square, grid drawn over it, your square outlined), a labelled canvas that never takes focus. |

## Known data limits

- The grid's terrain comes from colours on Quow's map. Where one colour means different wiki terrains in different regions, `scripts/grid/terrain_rules.json` and `regions.json` choose; the rest are listed as uncertain in `reports/grid.txt`.
- Town markers without a Quow hot zone are named in `scripts/grid/places.json` (from Quow's map labels; `scripts/mark_settlements.py` draws any still unnamed). Three have no name and are called "a small settlement". Town and city descriptions in `src/content/places.ts` are a draft from the domain pages and Quow's map data; **needs review by a player.**
- The source DB has no long room descriptions (`room_descriptions` is empty), so rooms print as the title and room type, then location lines in the style of Quow's `minimap describe` (map position, parent city, the street you are on, nearby streets, whether the room is a shop), and the exits line always last, as in the game.
- Streets are recognised from room titles (capitalised words followed by street, road, lane, square and similar), so some are missed and the odd non-street may appear.
- The source DB does not record the game's exit order; exits are listed compass-clockwise from north, then up/down, then `journey`/`walk` exits, then named exits.
- 2,829 rooms have no recorded exits, and about 7,100 rooms (Bes Pelargic, Genua and others) can't be reached on foot from Ankh-Morpork.
- Ten maps (Genua, Bois, Brown Islands and others) have no position on the whole-Disc map.
