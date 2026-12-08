/**
 * Plain-text description of one whole-Disc grid cell (scripts/build_grid.py stores the data).
 * Order: places, terrain and water, rivers, roads, map edge, then the position line last.
 */
import { PLACE_DESCRIPTIONS } from "../content/places";
import type { GridCellData, GridInfo } from "../data/types";
import { capitalise, joinAnd, plural } from "./directions";

export type GridDirection = "north" | "northeast" | "east" | "southeast" | "south" | "southwest" | "west" | "northwest";

/** Column and row change for one step; north is up, rows count from the north edge. */
export const GRID_STEPS: Record<GridDirection, [number, number]> = {
  north: [0, -1], northeast: [1, -1], east: [1, 0], southeast: [1, 1],
  south: [0, 1], southwest: [-1, 1], west: [-1, 0], northwest: [-1, -1],
};

const SHORT: Record<string, GridDirection> = {
  n: "north", ne: "northeast", e: "east", se: "southeast", s: "south", sw: "southwest", w: "west", nw: "northwest",
};

/** "n" or "north" (any case) -> "north"; anything else -> null. */
export function gridDirection(word: string): GridDirection | null {
  const w = word.trim().toLowerCase();
  if (w in GRID_STEPS) return w as GridDirection;
  return SHORT[w] ?? null;
}

/** Compass order, clockwise from north, for a predictable reading order. */
const ORDER = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
const byCompass = (a: string, b: string) => ORDER.indexOf(a) - ORDER.indexOf(b);

function miles(n: number): string {
  return plural(n, "mile");
}

/** "Row 188 of 251, column 60 of 292." */
export function positionLine(col: number, row: number, info: GridInfo): string {
  return `Row ${row} of ${info.rows}, column ${col} of ${info.cols}.`;
}

/** The map edges this cell touches, as north/south then west/east ("north", "west"). */
export function edgesOf(col: number, row: number, info: GridInfo): string[] {
  const edges: string[] = [];
  if (row === 1) edges.push("north");
  if (row === info.rows) edges.push("south");
  if (col === 1) edges.push("west");
  if (col === info.cols) edges.push("east");
  return edges;
}

/** "This is the west edge of the map." / "This is the northwest corner of the map." / null. */
export function edgeLine(col: number, row: number, info: GridInfo): string | null {
  const e = edgesOf(col, row, info);
  if (e.length === 0) return null;
  if (e.length === 1) return `This is the ${e[0]} edge of the map.`;
  return `This is the ${e.join("")} corner of the map.`;
}

/** "You can't go further west: this is the west edge of the map." */
export function blockedLine(dir: GridDirection, col: number, row: number, info: GridInfo): string {
  const e = edgesOf(col, row, info);
  const [dc, dr] = GRID_STEPS[dir];
  const hit = [dr < 0 && e.includes("north") ? "north" : "", dr > 0 && e.includes("south") ? "south" : "",
    dc < 0 && e.includes("west") ? "west" : "", dc > 0 && e.includes("east") ? "east" : ""].filter(Boolean);
  const where = hit.length === 1 ? `the ${hit[0]} edge` : `the ${hit.join("")} corner`;
  return `You can't go further ${dir}: this is ${where} of the map.`;
}

/** One line per place: "Ankh-Morpork is here." and its brief description, when there is one. */
function placeLines(cell: GridCellData): string[] {
  return (cell.pl ?? []).map((p) => {
    const where = p.d === "centre" ? "" : `, in the ${p.d}`;
    if (p.n === "a small settlement") return `There is a small settlement here${where}.`;
    const about = PLACE_DESCRIPTIONS[p.n];
    return `${p.n} is here${where}.${about ? ` ${about}` : ""}`;
  });
}

function roadsLine(cell: GridCellData): string | null {
  if (!cell.r?.length) return null;
  // Crossings with the same road and destination are said once, with all their directions.
  const groups = new Map<string, { label: string; dirs: string[]; tail: string }>();
  for (const r of [...cell.r].sort((a, b) => byCompass(a.d, b.d))) {
    const label = r.n ?? (r.k ? `a ${r.k}` : "");
    const tail = r.to ? ` towards ${r.to}` : r.u ? ", into unknown parts" : r.e ? ", to a dead end" : "";
    const key = `${label}|${tail}`;
    const g = groups.get(key);
    if (g) {
      if (!g.dirs.includes(r.d)) g.dirs.push(r.d);
    } else groups.set(key, { label, dirs: [r.d], tail });
  }
  const parts = [...groups.values()].map((g) => `${g.label ? `${g.label} ` : ""}${joinAnd(g.dirs)}${g.tail}`);
  return `${parts.length === 1 && cell.r.length === 1 ? "Road" : "Roads"}: ${parts.join("; ")}.`;
}

function riverPhrase(v: NonNullable<GridCellData["v"]>[number]): string {
  const name = v.n;
  const from = v.in?.length ? `the ${joinAnd([...new Set(v.in)].sort(byCompass))}` : "";
  if (v.mouth) return from ? `${name} flows in from ${from} and into ${v.mouth} here` : `${name} reaches ${v.mouth} here`;
  if (v.out?.length) {
    const to = `the ${joinAnd([...new Set(v.out)].sort(byCompass))}`;
    return from ? `${name} flows in from ${from} and out to ${to}` : `${name} flows out to ${to}`;
  }
  return `${name} runs off to the ${joinAnd([...new Set(v.runs ?? [])].sort(byCompass))}`;
}

/** "River: the river Ankh flows in from the east and out to the west." Several are separated by semicolons. */
function riversLine(cell: GridCellData): string | null {
  if (!cell.v?.length) return null;
  return `${cell.v.length === 1 ? "River" : "Rivers"}: ${cell.v.map(riverPhrase).join("; ")}.`;
}

/**
 * A named area with its terrain, without brackets (screen readers announce them):
 * "the Carrack Mountains" when the name already says what it is, else "mountains of the Ramtops".
 */
function areaTerrain(area: string, terrain: string): string {
  const name = area.toLowerCase();
  const said = terrain
    .toLowerCase()
    .split(" ")
    .some((w) => w.length > 3 && !["range", "hilly"].includes(w) && name.includes(w.replace(/s$/, "")));
  return said || name === terrain.toLowerCase() ? area : `${terrain} of ${area}`;
}

function terrainLine(cell: GridCellData): string | null {
  const sentences: string[] = [];
  if (cell.t?.length) {
    const items = cell.t.map((t, i) => {
      const what = t.a ? areaTerrain(t.a, t.n) : t.n;
      if (i === 0) return t.p >= 60 ? `mostly ${what}` : what;
      if (t.p >= 30) return what;
      return what.startsWith("the ") ? `some of ${what}` : `some ${what}`;
    });
    sentences.push(`Terrain: ${joinAnd(items)}.`);
  }
  for (const w of cell.w ?? []) {
    sentences.push(w.d ? `${capitalise(w.n)} lies to the ${w.d}.` : `This is open water: ${w.n}.`);
  }
  if ((cell.u ?? 0) >= 50) sentences.push("Most of this area is unknown.");
  else if ((cell.u ?? 0) >= 20) sentences.push("Part of this area is unknown.");
  return sentences.length ? sentences.join(" ") : null;
}

/** The lines printed for a cell. `cell` null means the whole cell is unknown. */
export function cellLines(cell: GridCellData | null, col: number, row: number, info: GridInfo): string[] {
  const lines: string[] = [];
  if (!cell) lines.push("Unknown.");
  else {
    lines.push(...placeLines(cell));
    const t = terrainLine(cell);
    if (t) lines.push(t);
    const rivers = riversLine(cell);
    if (rivers) lines.push(rivers);
    const roads = roadsLine(cell);
    if (roads) lines.push(roads);
    if (lines.length === 0) lines.push("Nothing is recorded here.");
  }
  const edge = edgeLine(col, row, info);
  if (edge) lines.push(edge);
  lines.push(positionLine(col, row, info));
  return lines;
}

/** Miles across one cell, for help text: "Each square is 20 miles across." */
export function cellSizeSentence(info: GridInfo): string {
  return `Each square is ${miles(info.cell)} across.`;
}
