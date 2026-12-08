/** Test helpers: open the built map DB with node:sqlite and drive the engine without a browser. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Engine, DEFAULT_SETTINGS, replyText, type Settings } from "../../src/commands/engine";
import type { Mode } from "../../src/commands/registry";
import { MapStore, asyncLocal } from "../../src/data/store";
import type { SqlDb } from "../../src/data/types";

const DATA = resolve(__dirname, "../../public/data");

let shared: MapStore | null = null;

export function openStore(): MapStore {
  if (shared) return shared;
  const manifest = JSON.parse(readFileSync(resolve(DATA, "manifest.json"), "utf8")) as { db: string };
  const db = new DatabaseSync(resolve(DATA, manifest.db), { readOnly: true });
  const adapter: SqlDb = {
    all: <T>(sql: string, params: readonly unknown[] = []) =>
      db.prepare(sql).all(...(params as never[])) as unknown as T[],
  };
  shared = new MapStore(adapter);
  return shared;
}

export interface TestEngine {
  engine: Engine;
  settings: Settings;
  stopped: number;
  /** Run a command and return its plain text. */
  say(input: string): Promise<string>;
}

/** An engine on the built map DB. Room mode by default (the room tests); pass "grid" for the whole-Disc grid. */
export async function makeEngine(mode: Mode = "rooms"): Promise<TestEngine> {
  const settings: Settings = structuredClone(DEFAULT_SETTINGS);
  const t: TestEngine = {
    engine: null as unknown as Engine,
    settings,
    stopped: 0,
    say: async (input) => replyText(await t.engine.run(input)),
  };
  t.engine = new Engine(asyncLocal(openStore()), settings, {
    speech: { available: () => true, stop: () => void t.stopped++, voices: () => ["Alpha", "Beta"] },
    saveSettings: () => undefined,
  }, { mode });
  await t.engine.init();
  return t;
}

export const ROOMS = {
  drumWest: "801621fc9307a20a40cb01f59c9f97590d685ad5",
  drumBar: "964ea3c5f971d538232e683612cd41900c232bdd",
  shortStreet: "4b11616f93c94e3c766bb5ad9cba3b61dcc73979",
  stoLat: "326449a847b703d051fd8efcc2717087a2de429e",
  ephebeGate: "e8ceeb65be9a6e22e77301fc55d636e72aa88995",
  bp: "649635b91636ddf97c6b70c4ee513ffc0f865963",
};
