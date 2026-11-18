/** Compass maths. Map coordinates are screen pixels: x grows east, y grows south. */
import { COMPASS_ABBR } from "./directions";

export const COMPASS8 = [
  "north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest",
] as const;
export type Compass = (typeof COMPASS8)[number];

const VECTORS: Record<string, [number, number]> = {
  north: [0, -1],
  northeast: [1, -1],
  east: [1, 0],
  southeast: [1, 1],
  south: [0, 1],
  southwest: [-1, 1],
  west: [-1, 0],
  northwest: [-1, -1],
};

/** 8-point compass direction of (dx, dy); null for a zero vector. */
export function compass(dx: number, dy: number): Compass | null {
  if (dx === 0 && dy === 0) return null;
  const deg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
  return COMPASS8[Math.floor((deg + 22.5) / 45) % 8];
}

/** Ground vector of one exit: "ne" / "journey west" / "walk sw" move; up, down, in, out and named exits don't. */
export function exitVector(exit: string): [number, number] {
  const tokens = exit.trim().toLowerCase().split(/\s+/);
  const last = tokens[tokens.length - 1] ?? "";
  const word = COMPASS_ABBR[last] ?? last;
  return VECTORS[word] ?? [0, 0];
}

/** Vertical component of one exit: +1 up, -1 down. */
export function exitClimb(exit: string): number {
  const last = exit.trim().toLowerCase().split(/\s+/).pop() ?? "";
  if (last === "u" || last === "up") return 1;
  if (last === "d" || last === "down") return -1;
  return 0;
}

export interface PathSummary {
  dx: number;
  dy: number;
  climb: number;
}

export function summarisePath(exits: readonly string[]): PathSummary {
  let dx = 0;
  let dy = 0;
  let climb = 0;
  for (const e of exits) {
    const [x, y] = exitVector(e);
    dx += x;
    dy += y;
    climb += exitClimb(e);
  }
  return { dx, dy, climb };
}

/**
 * General heading for a walk of `steps` rooms with net displacement (dx, dy).
 * Returns null when the walk has no clear compass heading (it mostly goes up, down, in or out).
 */
export function headingForPath(summary: PathSummary, steps: number): Compass | null {
  const len = Math.hypot(summary.dx, summary.dy);
  if (len === 0 || (steps >= 4 && len < steps * 0.15)) return null;
  return compass(summary.dx, summary.dy);
}

/** Words for a straight-line world-map distance (the whole-Disc map is roughly one mile per pixel). */
export function worldDistanceWords(miles: number): string {
  if (miles < 60) return "close by";
  if (miles < 250) return "a short way";
  if (miles < 800) return "some distance";
  return "far";
}
