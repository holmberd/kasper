/** Renders help.html from the same registry the `help` command uses. */
import "./styles.css";
import { CATEGORIES, COMMANDS, commandById, type CommandDef } from "./commands/registry";
import { GENERAL_HELP } from "./content/help-topics";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, id?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (id) e.id = id;
  return e;
}

function label(def: CommandDef): string {
  if (def.id === "select") return "A number";
  if (def.id === "move") return "An exit name";
  return def.names[0];
}

const main = document.getElementById("help")!;
const parts: HTMLElement[] = [];

const back = el("p");
const link = el("a", "Back to the map");
link.href = "./";
back.append(link);
parts.push(back);

parts.push(el("h2", "How it works"));
for (const t of GENERAL_HELP) parts.push(el("p", t));

parts.push(el("h2", "Commands"));
for (const cat of CATEGORIES) {
  parts.push(el("h3", cat));
  for (const def of (COMMANDS as readonly CommandDef[]).filter((c) => c.category === cat)) {
    parts.push(el("h4", label(def), `cmd-${def.id}`));
    parts.push(el("p", def.summary));
    parts.push(el("p", `Type: ${def.syntax}`));
    for (const d of def.details) parts.push(el("p", d));
    if (def.names.length > 1) parts.push(el("p", `Other ways to type it: ${def.names.slice(1).join(", ")}.`));
    const dl = el("dl");
    for (const ex of def.examples) {
      dl.append(el("dt", `Example: ${ex.input}`), el("dd", ex.reply));
    }
    parts.push(dl);
    const see = def.seeAlso.map((id) => commandById(id)).filter((d): d is CommandDef => !!d);
    if (see.length) parts.push(el("p", `See also: ${see.map(label).join(", ")}.`));
    for (const f of def.footer ?? []) parts.push(el("p", f));
  }
}

parts.push(el("h2", "Accessibility"));
for (const t of [
  "This map aims to meet the Web Content Accessibility Guidelines (WCAG) 2.2 at level AA. It is text only: the map page has a single input box, every answer is plain text, and answers are announced to screen readers.",
  "It is checked automatically with the axe accessibility engine on desktop and phone screen sizes, in light and dark mode.",
  "Room descriptions are limited to the room title, its type and its exits, because the underlying map data has no longer descriptions. Each room is followed by a few lines about where it is and what is nearby. Exits are listed in a fixed order (compass directions clockwise from north, then up and down, then named exits), which may differ from the order the game uses.",
]) {
  parts.push(el("p", t));
}

main.replaceChildren(...parts);
