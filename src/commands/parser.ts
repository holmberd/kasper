/**
 * Turns typed (or dictated) text into a command. Pure: no data access.
 *
 * Precedence, so a room's exit can never hijack a command:
 *   1. priority commands (help, ?, stop, repeat, voice, page size, settings, commands)
 *   2. a bare number: search result
 *   3. an exact exit of the current room
 *   4. other commands
 *   5. a unique prefix of an exit name (never for compass words)
 *   6. unknown, with a did-you-mean suggestion
 */
import { COMPASS_WORDS, expandExit, parseNumberWords } from "../describe/directions";
import { commandsFor, type CommandDef, type CommandId, type Mode } from "./registry";

export interface ExitOption {
  /** Index into the room's exit list. */
  index: number;
  raw: string;
  expanded: string;
  /** What to type to pick this exit: the expanded name, or "west 1" / "west 2" for duplicate names. */
  label: string;
}

export type Parsed =
  | { type: "empty" }
  | { type: "command"; id: CommandId; args: string }
  | { type: "result"; n: number }
  | { type: "exit"; exit: ExitOption }
  | { type: "ambiguousExit"; input: string; candidates: ExitOption[] }
  | { type: "noSuchExit"; input: string }
  | { type: "unknown"; input: string; suggestion: string | null };

/** Lowercase, trim, collapse spaces, drop trailing punctuation from dictation ("North." -> "north"). */
export function normalize(input: string): string {
  const s = input.trim().toLowerCase().replace(/\s+/g, " ");
  if (s === "?") return s;
  return s.replace(/^[\s"'“”‘’]+|[\s.!?,;:"'“”‘’]+$/g, "").trim();
}

/** Build exit options for the current room; duplicate names get numbered labels. */
export function exitOptions(exits: readonly { exit: string }[]): ExitOption[] {
  const counts = new Map<string, number>();
  for (const e of exits) {
    const x = expandExit(e.exit).toLowerCase();
    counts.set(x, (counts.get(x) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  return exits.map((e, index) => {
    const expanded = expandExit(e.exit).toLowerCase();
    let label = expanded;
    if ((counts.get(expanded) ?? 0) > 1) {
      const k = (seen.get(expanded) ?? 0) + 1;
      seen.set(expanded, k);
      label = `${expanded} ${k}`;
    }
    return { index, raw: e.exit.toLowerCase(), expanded, label };
  });
}

/** Read a result number: "3", "three", "number 3", "result three". */
export function readNumber(text: string): number | null {
  const s = text.replace(/^(number|result)\s+/, "");
  const n = parseNumberWords(s);
  return n !== null && n >= 0 ? n : null;
}

type ExitMatch =
  | { kind: "one"; exit: ExitOption }
  | { kind: "many"; candidates: ExitOption[] }
  | { kind: "none" };

/** Exact match on label, expanded name or raw exit. */
export function matchExitExact(text: string, options: readonly ExitOption[]): ExitMatch {
  const byLabel = options.filter((o) => o.label === text);
  if (byLabel.length === 1) return { kind: "one", exit: byLabel[0] };
  const hits = options.filter((o) => o.expanded === text || o.raw === text);
  if (hits.length === 1) return { kind: "one", exit: hits[0] };
  if (hits.length > 1) return { kind: "many", candidates: hits };
  return { kind: "none" };
}

/** Unique prefix of an exit name. Compass words are never treated as prefixes ("s" never means "stairs"). */
export function matchExitPrefix(text: string, options: readonly ExitOption[]): ExitMatch {
  if (COMPASS_WORDS.has(text) || text.length < 2) return { kind: "none" };
  const hits = options.filter((o) => o.expanded.startsWith(text) || o.raw.startsWith(text));
  const distinct = new Map(hits.map((h) => [h.expanded, h]));
  if (distinct.size === 1 && hits.length === 1) return { kind: "one", exit: hits[0] };
  if (hits.length > 1) return { kind: "many", candidates: hits };
  return { kind: "none" };
}

export function matchExit(text: string, options: readonly ExitOption[]): ExitMatch {
  const exact = matchExitExact(text, options);
  return exact.kind === "none" ? matchExitPrefix(text, options) : exact;
}

/** Longest command name that the input starts with. */
function matchCommand(text: string, defs: readonly CommandDef[]): { id: CommandId; args: string } | null {
  let best: { id: CommandId; args: string; len: number } | null = null;
  for (const def of defs) {
    for (const name of def.names) {
      if ((text === name || text.startsWith(`${name} `)) && (!best || name.length > best.len)) {
        best = { id: def.id as CommandId, args: text.slice(name.length).trim(), len: name.length };
      }
    }
  }
  return best ? { id: best.id, args: best.args } : null;
}

const BY_MODE = new Map<Mode, { all: readonly CommandDef[]; priority: CommandDef[]; normal: CommandDef[] }>();
function commandSets(mode: Mode) {
  let sets = BY_MODE.get(mode);
  if (!sets) {
    const all = commandsFor(mode);
    sets = { all, priority: all.filter((c) => c.priority), normal: all.filter((c) => !c.priority) };
    BY_MODE.set(mode, sets);
  }
  return sets;
}

/** Parse in a mode: "rooms" (exits, search results) or "grid" (moving across the whole-Disc map). */
export function parse(input: string, exits: readonly ExitOption[], mode: Mode = "rooms"): Parsed {
  const text = normalize(input);
  if (!text) return { type: "empty" };
  const { priority: PRIORITY, normal: NORMAL } = commandSets(mode);

  const pri = matchCommand(text, PRIORITY);
  if (pri) return { type: "command", ...pri };

  if (mode === "grid") {
    const cmd = matchCommand(text, NORMAL);
    if (cmd) return { type: "command", ...cmd };
    return { type: "unknown", input: text, suggestion: suggest(text, exits, mode) };
  }

  const n = readNumber(text);
  if (n !== null) return { type: "result", n };

  const exact = matchExitExact(text, exits);
  if (exact.kind === "one") return { type: "exit", exit: exact.exit };
  if (exact.kind === "many") return { type: "ambiguousExit", input: text, candidates: exact.candidates };

  const cmd = matchCommand(text, NORMAL);
  if (cmd) return { type: "command", ...cmd };

  const prefix = matchExitPrefix(text, exits);
  if (prefix.kind === "one") return { type: "exit", exit: prefix.exit };
  if (prefix.kind === "many") return { type: "ambiguousExit", input: text, candidates: prefix.candidates };

  if (COMPASS_WORDS.has(text)) return { type: "noSuchExit", input: text };

  return { type: "unknown", input: text, suggestion: suggest(text, exits, mode) };
}

/** Levenshtein distance, capped for speed. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** Closest command word or exit to a mistyped first word ("nrth" -> "north"). Never acted on, only suggested. */
export function suggest(text: string, exits: readonly ExitOption[], mode: Mode = "rooms"): string | null {
  const ALL = commandSets(mode).all;
  // There is no go command: "go north" -> north, "go 3" -> 3, "go back" -> back.
  const go = text.match(/^(?:go|goto|walk to|walk|move)\s+(?:to\s+)?(.+)$/);
  if (go) {
    const rest = go[1];
    if (mode === "grid") {
      if (ALL.some((c) => c.id === "step" && c.names.includes(rest))) return rest;
    } else if (rest === "back" || readNumber(rest) !== null || matchExit(rest, exits).kind === "one") return rest;
  }
  // The command list and the topics are part of help.
  if (/^(commands?|command list|topics?)$/.test(text)) return "help";
  const first = text.split(" ")[0];
  const rest = text.slice(first.length);
  const words = new Set<string>();
  for (const def of ALL) for (const name of def.names) if (!name.includes(" ") && name.length > 1) words.add(name);
  for (const e of exits) {
    words.add(e.expanded);
    if (e.raw.length > 1) words.add(e.raw);
  }
  for (const w of COMPASS_WORDS) if (w.length > 2) words.add(w);
  let best: string | null = null;
  let bestD = Infinity;
  for (const w of words) {
    const target = w.includes(" ") ? text : first;
    const d = editDistance(target, w);
    if (d < bestD) {
      bestD = d;
      best = w.includes(" ") ? w : w + rest;
    }
  }
  const limit = first.length <= 4 ? 1 : 2;
  return best !== null && bestD > 0 && bestD <= limit ? best : null;
}
