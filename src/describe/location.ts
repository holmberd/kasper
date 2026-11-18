/**
 * Where a room is, in words: which part of its map, and the streets near it.
 * Based on Quow's minimap "describe" command for screen reader users (QuowDescribePlace).
 */
import type { MapInfo, MapPart } from "../data/types";

/**
 * Words that end a street name. Quow's list (street, road, lane...) plus square and bridge. Junction and
 * intersection are left out: "junction of Filigree Street and Baker Street" names two streets, not a third.
 */
const ROAD_WORDS = new Set([
  "street", "road", "lane", "avenue", "walk", "way", "place", "path", "market", "close", "alley", "square", "bridge",
]);

/**
 * Street names in a room title: capitalised words followed by a road word.
 * "north end of Short Street outside the Mended Drum" -> ["Short Street"];
 * "Kings road" -> ["Kings road"]; "doorway" and "fireplace" are not streets.
 */
export function streetNames(title: string): string[] {
  const words = title.split(/\s+/).map((w) => w.replace(/[.,;:!?()"]+$/g, "").replace(/^[("]+/, ""));
  const names: string[] = [];
  for (let i = 1; i < words.length; i++) {
    if (!ROAD_WORDS.has(words[i].toLowerCase())) continue;
    let j = i;
    while (j > 0 && /^[A-Z]/.test(words[j - 1])) j--;
    if (j === i) continue;
    const name = words.slice(j, i + 1).join(" ");
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

/** Two names for the same street, e.g. "Harbour Market" and "Ephebian Harbour Market". */
export function sameStreet(a: string, b: string): boolean {
  const x = ` ${a.toLowerCase()} `;
  const y = ` ${b.toLowerCase()} `;
  return x.includes(y) || y.includes(x);
}

/** One axis of a position: how far from the middle ("far", "near" or "mid") and which way. */
type Step = { level: "far" | "near" | "mid"; dir: string };
type Band = [limit: number, level: Step["level"], side: 0 | 1];
// Quow splits small maps (30 rooms or fewer across) into thirds and city-sized maps into fifths.
const SMALL: Band[] = [[35, "far", 0], [65, "mid", 0], [100, "far", 1]];
const BIG: Band[] = [[20, "far", 0], [40, "near", 0], [60, "mid", 0], [80, "near", 1], [100, "far", 1]];

function band(percent: number, rooms: number, sides: [string, string]): Step | null {
  if (rooms > 500) return null; // terrain maps such as the whole Disc: too big for this to mean anything
  const bands = rooms <= 30 ? SMALL : BIG;
  const [, level, side] = bands.find(([limit]) => percent <= limit) ?? bands[bands.length - 1];
  return { level, dir: level === "mid" ? "" : sides[side] };
}

function words(step: Step, small: boolean): string {
  if (step.level === "mid") return "";
  if (small) return step.dir;
  return step.level === "far" ? `far ${step.dir}` : `${step.dir} of centre`;
}

/**
 * Which part of a map (or of a named area of it) a position is in, e.g. "south of centre",
 * "far north, east of centre", "northwest" or "centre". Null for maps that are not laid out geographically.
 */
export function mapPosition(map: MapInfo, x: number, y: number, part?: MapPart | null): string | null {
  if (!map.geographic || !map.spacingX || !map.spacingY || !map.imageW || !map.imageH) return null;
  const [x1, y1, x2, y2] = part ? [part.x1, part.y1, part.x2, part.y2] : [0, 0, map.imageW, map.imageH];
  const w = Math.max(1, x2 - x1);
  const h = Math.max(1, y2 - y1);
  const roomsWide = w / map.spacingX;
  const roomsHigh = h / map.spacingY;
  const ns = band(((y - y1) / h) * 100, roomsHigh, ["north", "south"]);
  const ew = band(((x - x1) / w) * 100, roomsWide, ["west", "east"]);
  if (ns === null && ew === null) return null;
  const small = roomsHigh <= 30 && roomsWide <= 30;
  const n = ns ?? { level: "mid", dir: "" };
  const e = ew ?? { level: "mid", dir: "" };
  if (n.level === "mid" && e.level === "mid") return "centre";
  // Same distance out on both axes: one compass word ("northwest", "far southeast", "northeast of centre").
  if (small || n.level === e.level) return words({ level: n.level === "mid" ? e.level : n.level, dir: n.dir + e.dir }, small);
  return [words(n, false), words(e, false)].filter(Boolean).join(", ");
}
