/** Exit names, number words and list joining, matching how Discworld MUD prints them. */

export const COMPASS_ABBR: Readonly<Record<string, string>> = {
  n: "north",
  ne: "northeast",
  e: "east",
  se: "southeast",
  s: "south",
  sw: "southwest",
  w: "west",
  nw: "northwest",
  u: "up",
  d: "down",
};

/** Every compass abbreviation and full word (north, n, up, u...). */
export const COMPASS_WORDS: ReadonlySet<string> = new Set([
  ...Object.keys(COMPASS_ABBR),
  ...Object.values(COMPASS_ABBR),
]);

/** Expand compass tokens: "se" -> "southeast", "journey w" -> "journey west"; other exits are unchanged. */
export function expandExit(raw: string): string {
  return raw
    .trim()
    .split(/\s+/)
    .map((t) => COMPASS_ABBR[t.toLowerCase()] ?? t)
    .join(" ");
}

const SMALL = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

/** 3 -> "three", 21 -> "twenty-one". Falls back to digits from 100. */
export function numberWord(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n >= 100) return String(n);
  if (n < 20) return SMALL[n];
  const t = TENS[Math.floor(n / 10)];
  return n % 10 ? `${t}-${SMALL[n % 10]}` : t;
}

/** Spoken number words to integers: "two" -> 2, "twenty one" / "twenty-one" -> 21. */
export function parseNumberWords(text: string): number | null {
  const s = text.trim().toLowerCase().replace(/-/g, " ");
  if (/^\d+$/.test(s)) return Number(s);
  const parts = s.split(/\s+/);
  if (parts.length === 1) {
    const i = SMALL.indexOf(parts[0]);
    if (i >= 0) return i;
    const t = TENS.indexOf(parts[0]);
    return t >= 2 ? t * 10 : null;
  }
  if (parts.length === 2) {
    const t = TENS.indexOf(parts[0]);
    const u = SMALL.indexOf(parts[1]);
    if (t >= 2 && u >= 1 && u <= 9) return t * 10 + u;
  }
  return null;
}

/** ["a"] -> "a"; ["a","b"] -> "a and b"; ["a","b","c"] -> "a, b and c". */
export function joinAnd(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export function capitalise(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/** "1 room" / "3 rooms". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
