/** Shapes returned by the map store. All ids are the integer room ids from the built DB. */

export interface Room {
  id: number;
  /** Quow's 40-character room hash; used in URLs (#room=...). */
  hash: string;
  mapId: number;
  x: number;
  y: number;
  short: string;
  type: string;
}

export interface Exit {
  order: number;
  exit: string;
  toId: number;
  toShort: string;
  toMapId: number;
  guessed: number;
}

export interface SearchHit {
  id: number;
  short: string;
  mapId: number;
  mapName: string;
  /** Set on the extra entry added when the search words are a place shortcut. */
  shortcut?: string;
}

export interface MapInfo {
  mapId: number;
  name: string;
  quowName: string;
  groupName: string;
  geographic: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  roomCount: number;
  /** Pixels between rooms, and the size of Quow's map image (used to say which part of a map a room is in). */
  spacingX: number | null;
  spacingY: number | null;
  imageW: number | null;
  imageH: number | null;
}

export interface PlaceAlias {
  alias: string;
  title: string;
  mapId: number;
  room: number;
}

export interface Landmark {
  name: string;
  worldX: number;
  worldY: number;
  room: number;
}

export interface MapPart {
  mapId: number;
  name: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface Anchor {
  mapId: number;
  worldX: number;
  worldY: number;
}

export interface PathStep {
  exit: string;
  toId: number;
}

/** A room found near another one, with the walk to it. */
export interface NearbyRoom {
  room: Room;
  steps: PathStep[];
}

/** Streets (with their names) within a short walk of a room, nearest first. */
export interface Surroundings {
  /** Street names in the room's own title, e.g. ["Short Street"]. */
  onStreets: string[];
  streets: (NearbyRoom & { name: string })[];
  /** True when the room itself has shop items. */
  isShop: boolean;
}

export interface NearestMatch {
  room: Room;
  steps: PathStep[];
}

/** Minimal SQL adapter: sqlite-wasm in the browser, node:sqlite in tests. */
export interface SqlDb {
  all<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]): T[];
}

/** The whole-Disc grid laid over Quow's terrain map (scripts/build_grid.py). Columns and rows count from 1. */
export interface GridInfo {
  /** Cell size in miles (map pixels). */
  cell: number;
  /** Map pixel at the top-left corner of column 1, row 1 (may be off the map). */
  originX: number;
  originY: number;
  cols: number;
  rows: number;
  startCol: number;
  startRow: number;
}

/** One grid cell, as stored by the build. Short keys keep the database small. Missing cells are unknown. */
export interface GridCellData {
  /** Percent of the cell that is unknown (black on Quow's map). */
  u?: number;
  /** Terrain, largest first: wiki name, percent, and the named area it belongs to. */
  t?: { n: string; p: number; a?: string }[];
  /** Seas and lakes: name, percent, and which way from the centre when they cover only part of the cell. */
  w?: { n: string; p: number; d?: string }[];
  /** Places in the cell, and where in the cell they are ("centre" or a compass direction). */
  pl?: { n: string; d: string }[];
  /** Roads crossing the cell's edge: direction, road name, kind (trail, track, path), the first town it reaches,
   *  or u: it runs into unknown land, or e: it ends without reaching a town. */
  r?: { d: string; n?: string; k?: string; to?: string; u?: 1; e?: 1 }[];
  /** Rivers: name, directions it flows in from and out to, the sea it reaches here, or directions when the flow is unknown. */
  v?: { n: string; in?: string[]; out?: string[]; mouth?: string; runs?: string[] }[];
}

