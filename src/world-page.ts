/** Renders world.html from the same text the `world` and `overview <region>` commands use. */
import "./styles.css";
import { OVERVIEW_SECTIONS, WORLD_SUMMARY } from "./content/overview";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, id?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (id) e.id = id;
  return e;
}

const main = document.getElementById("world")!;
const parts: HTMLElement[] = [];

const back = el("p");
const link = el("a", "Back to the map");
link.href = "./";
back.append(link);
parts.push(back);

for (const t of WORLD_SUMMARY) parts.push(el("p", t));

// In the app these are `overview <region>`; here every region follows, each under its own heading.
parts.push(el("h2", "Regions"));
for (const s of OVERVIEW_SECTIONS) {
  parts.push(el("h3", s.title, `region-${s.id.replace(/\s+/g, "-")}`));
  for (const t of s.paragraphs) parts.push(el("p", t));
}

main.replaceChildren(...parts);
