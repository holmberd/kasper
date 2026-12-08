/** All map queries. Synchronous; runs inside the database worker (browser) or directly in tests (Node). */
import { sameStreet, streetNames } from "../describe/location";
import { ExitGraph, type EdgeRow } from "./graph";
import type {
  Anchor, Exit, GridCellData, GridInfo, Landmark, MapInfo, MapPart, NearbyRoom, NearestMatch, PathStep, PlaceAlias,
  Room, SearchHit, SqlDb, Surroundings,
} from "./types";

export const WORLD_MAP = 99;

const ROOM_COLS = "id, room_id AS hash, map_id AS mapId, xpos AS x, ypos AS y, room_short AS short, room_type AS type";

export class MapStore {
  private graph: ExitGraph | null = null;
  private lowerShorts: string[] | null = null;
  private index: { map: Int32Array; outside: Uint8Array; shop: Uint8Array; short: string[] } | null = null;

  constructor(private readonly db: SqlDb) {}

  roomById(id: number): Room | null {
    return this.db.all<Room>(`SELECT ${ROOM_COLS} FROM rooms WHERE id = ?`, [id])[0] ?? null;
  }

  roomByHash(hash: string): Room | null {
    return this.db.all<Room>(`SELECT ${ROOM_COLS} FROM rooms WHERE room_id = ?`, [hash])[0] ?? null;
  }

  exits(roomId: number): Exit[] {
    return this.db.all<Exit>(
      `SELECT e.exit_order AS "order", e.exit AS exit, e.to_id AS toId, e.guessed AS guessed,
              r.room_short AS toShort, r.map_id AS toMapId
         FROM exits e JOIN rooms r ON r.id = e.to_id
        WHERE e.from_id = ? ORDER BY e.exit_order`,
      [roomId],
    );
  }

  /**
   * Quow's place search: case-insensitive substring of the room title, never the whole-Disc map.
   * Sorted like Quow (Quow's map name + " " + lower-case title, byte order), so result numbers match the game.
   */
  search(text: string, mapIds?: readonly number[]): SearchHit[] {
    const needle = text.trim().toLowerCase();
    if (!needle) return [];
    const filter = mapIds && mapIds.length ? `AND r.map_id IN (${mapIds.map(() => "?").join(",")})` : "";
    return this.db.all<SearchHit>(
      `SELECT r.id AS id, r.room_short AS short, r.map_id AS mapId, m.name AS mapName
         FROM rooms r JOIN maps m ON m.map_id = r.map_id
        WHERE r.map_id <> ${WORLD_MAP} AND instr(lower(r.room_short), ?) > 0 ${filter}
        ORDER BY m.quow_name || ' ' || lower(r.room_short), r.id`,
      [needle, ...(mapIds ?? [])],
    );
  }

  alias(text: string): PlaceAlias | null {
    return (
      this.db.all<PlaceAlias>(
        "SELECT alias, title, map_id AS mapId, room FROM place_aliases WHERE alias = ?",
        [text.trim().toLowerCase()],
      )[0] ?? null
    );
  }

  aliases(): PlaceAlias[] {
    return this.db.all<PlaceAlias>("SELECT alias, title, map_id AS mapId, room FROM place_aliases ORDER BY alias");
  }

  /** `{am}`-style search filter: the alias's map plus its Quow region link group. */
  area(text: string): { title: string; mapIds: number[] } | null {
    const a = this.alias(text);
    if (!a) return null;
    const group = this.db.all<{ mapId: number }>(
      "SELECT map_id AS mapId FROM region_groups WHERE group_id = ?",
      [a.mapId],
    );
    return { title: a.title, mapIds: [...new Set([a.mapId, ...group.map((g) => g.mapId)])] };
  }

  maps(): MapInfo[] {
    return this.db.all<MapInfo>(
      `SELECT map_id AS mapId, name, quow_name AS quowName, group_name AS groupName, geographic,
              min_x AS minX, max_x AS maxX, min_y AS minY, max_y AS maxY, room_count AS roomCount,
              spacing_x AS spacingX, spacing_y AS spacingY, image_w AS imageW, image_h AS imageH
         FROM maps ORDER BY map_id`,
    );
  }

  mapParts(): MapPart[] {
    return this.db.all<MapPart>("SELECT map_id AS mapId, name, x1, y1, x2, y2 FROM map_parts");
  }

  landmarks(): Landmark[] {
    return this.db.all<Landmark>("SELECT name, world_x AS worldX, world_y AS worldY, room FROM landmarks");
  }

  /** The whole-Disc grid's size and start cell, or null if the database was built without it. */
  gridInfo(): GridInfo | null {
    try {
      return (
        this.db.all<GridInfo>(
          "SELECT cell, cols, rows, origin_x AS originX, origin_y AS originY, start_col AS startCol, start_row AS startRow FROM grid",
        )[0] ?? null
      );
    } catch {
      return null;
    }
  }

  /** One grid cell (columns and rows from 1), or null when the whole cell is unknown. */
  gridCell(col: number, row: number): GridCellData | null {
    const r = this.db.all<{ data: string }>("SELECT data FROM grid_cells WHERE col = ? AND row = ?", [col, row])[0];
    return r ? (JSON.parse(r.data) as GridCellData) : null;
  }

  anchors(): Anchor[] {
    return this.db.all<Anchor>("SELECT map_id AS mapId, world_x AS worldX, world_y AS worldY FROM map_world_anchor");
  }

  /** Shortest walk in rooms from one room to another, or null when no known exits connect them. */
  path(fromId: number, toId: number): PathStep[] | null {
    return this.getGraph().shortestPath(fromId, toId);
  }

  /** The nearest room (by walking) whose title contains `text`, searching outward from `fromId`. */
  nearestMatch(fromId: number, text: string): NearestMatch | null {
    const needle = text.trim().toLowerCase();
    if (!needle) return null;
    const shorts = this.getLowerShorts();
    const found = this.getGraph().search(fromId, (id) => shorts[id]?.includes(needle) ?? false);
    if (!found) return null;
    const room = this.roomById(found.goal);
    return room ? { room, steps: found.steps } : null;
  }

  /**
   * Streets within `maxDepth` rooms' walk, nearest first, like Quow's describe.
   * Streets are outside rooms whose title names a street; each street name is given once.
   */
  surroundings(fromId: number, maxStreets = 3, maxDepth = 10): Surroundings {
    const idx = this.getIndex();
    const onStreets = idx.outside[fromId] ? streetNames(idx.short[fromId] ?? "") : [];
    const seenNames = [...onStreets];
    const streetName = new Map<number, string>();
    let streets = 0;
    const found = this.getGraph().explore(fromId, maxDepth, (id) => {
      if (streets >= maxStreets) return "stop";
      if (!idx.outside[id]) return "skip";
      const name = streetNames(idx.short[id] ?? "").find((n) => !seenNames.some((s) => sameStreet(s, n)));
      if (!name) return "skip";
      seenNames.push(name);
      streetName.set(id, name);
      streets++;
      return "take";
    });
    const out: Surroundings = { onStreets, streets: [], isShop: !!idx.shop[fromId] };
    for (const f of found) {
      const room = this.roomById(f.id);
      const name = streetName.get(f.id);
      if (room && name) out.streets.push({ room, steps: f.steps, name });
    }
    return out;
  }

  /** The nearest room on `mapId` by walking from `fromId` (e.g. the street a building opens onto). */
  nearestOnMap(fromId: number, mapId: number, maxRooms = 5000): NearbyRoom | null {
    const idx = this.getIndex();
    const found = this.getGraph().search(fromId, (id) => idx.map[id] === mapId, maxRooms);
    if (!found) return null;
    const room = this.roomById(found.goal);
    return room ? { room, steps: found.steps } : null;
  }

  /** The most local Quow region group a map belongs to, other than its own (AM Buildings -> Ankh-Morpork). */
  parentRegion(mapId: number): number | null {
    return (
      this.db.all<{ g: number }>(
        `SELECT g.group_id AS g FROM region_groups g
          WHERE g.map_id = ? AND g.group_id <> ?
          ORDER BY (SELECT COUNT(*) FROM region_groups c WHERE c.group_id = g.group_id), g.group_id LIMIT 1`,
        [mapId, mapId],
      )[0]?.g ?? null
    );
  }

  private getIndex(): NonNullable<MapStore["index"]> {
    if (!this.index) {
      const maxId = this.db.all<{ m: number }>("SELECT MAX(id) AS m FROM rooms")[0]?.m ?? 0;
      const map = new Int32Array(maxId + 1);
      const outside = new Uint8Array(maxId + 1);
      const shop = new Uint8Array(maxId + 1);
      const short: string[] = [];
      for (const r of this.db.all<{ id: number; m: number; t: string; s: string }>(
        "SELECT id, map_id AS m, room_type AS t, room_short AS s FROM rooms",
      )) {
        map[r.id] = r.m;
        outside[r.id] = r.t === "outside" ? 1 : 0;
        short[r.id] = r.s;
      }
      for (const r of this.db.all<{ room: number }>("SELECT room FROM shops")) shop[r.room] = 1;
      this.index = { map, outside, shop, short };
    }
    return this.index;
  }

  private getGraph(): ExitGraph {
    if (!this.graph) {
      const maxId = this.db.all<{ m: number }>("SELECT MAX(id) AS m FROM rooms")[0]?.m ?? 0;
      const rows = this.db.all<EdgeRow>(
        'SELECT from_id AS "from", exit, to_id AS "to" FROM exits ORDER BY from_id, exit_order',
      );
      this.graph = new ExitGraph(rows, maxId);
    }
    return this.graph;
  }

  private getLowerShorts(): string[] {
    if (!this.lowerShorts) {
      const shorts: string[] = [];
      for (const r of this.db.all<{ id: number; s: string }>("SELECT id, lower(room_short) AS s FROM rooms")) {
        shorts[r.id] = r.s;
      }
      this.lowerShorts = shorts;
    }
    return this.lowerShorts;
  }
}

/** The store as seen from the UI thread: every method returns a Promise. */
export type AsyncStore = {
  [K in keyof MapStore as MapStore[K] extends (...a: never[]) => unknown ? K : never]: MapStore[K] extends (
    ...a: infer A
  ) => infer R
    ? (...a: A) => Promise<R>
    : never;
};

/** Wrap a local store as an AsyncStore (used by tests, and as a fallback). */
export function asyncLocal(store: MapStore): AsyncStore {
  return new Proxy({} as AsyncStore, {
    get(_t, prop: string) {
      const fn = (store as unknown as Record<string, (...a: unknown[]) => unknown>)[prop];
      if (typeof fn !== "function") return undefined;
      return (...args: unknown[]) => Promise.resolve(fn.apply(store, args));
    },
  });
}
