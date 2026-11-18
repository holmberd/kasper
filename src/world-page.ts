/** Renders world.html from the same text the `world` command uses. */
import "./styles.css";
import { WORLD_SUMMARY } from "./content/overview";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, id?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (id) e.id = id;
  return e;
}

const main = document.getElementById("world")!;
const parts: HTMLElement[] = [];

for (const t of WORLD_SUMMARY) parts.push(el("p", t));

main.replaceChildren(...parts);
