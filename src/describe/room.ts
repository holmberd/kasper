/** The room block, printed the way a Discworld MUD client shows it (minus the description paragraph). */
import { expandExit, joinAnd, numberWord } from "./directions";

export interface RoomLike {
  short: string;
  type: string;
}

export interface ExitLike {
  exit: string;
}

/** "Inside." / "Outside." / "Underwater."; null when the database has no real type. */
export function typeLine(type: string): string | null {
  const t = (type ?? "").trim().toLowerCase();
  if (!t || t === "unknown" || t === "0") return null;
  return `${t[0].toUpperCase()}${t.slice(1)}.`;
}

/** The game's exits sentence. Duplicate exit names are listed once, as the game would. */
export function exitsLine(exits: readonly ExitLike[]): string {
  const names = [...new Set(exits.map((e) => expandExit(e.exit)))];
  if (names.length === 0) return "There are no obvious exits.";
  if (names.length === 1) return `There is one obvious exit: ${names[0]}.`;
  return `There are ${numberWord(names.length)} obvious exits: ${joinAnd(names)}.`;
}

/** [title], type, exits: one string per printed line. */
export function roomBlock(room: RoomLike, exits: readonly ExitLike[], middle: readonly string[] = []): string[] {
  // The title as a sentence: trimmed, with a full stop unless it already ends in punctuation.
  const title = room.short.trim();
  const lines = [/[.!?]$/.test(title) ? title : `${title}.`];
  const t = typeLine(room.type);
  if (t) lines.push(t);
  // Anything describing the room goes before the exits: like the game, the exits line always comes last.
  lines.push(...middle, exitsLine(exits));
  return lines;
}
