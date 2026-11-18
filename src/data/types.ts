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
