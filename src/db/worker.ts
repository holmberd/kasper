/// <reference lib="webworker" />
/**
 * Database worker: downloads the map DB once (kept in the Cache API for offline use),
 * opens it in memory with sqlite-wasm, and answers MapStore calls from the UI thread.
 */
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { MapStore } from "../data/store";
import type { SqlDb } from "../data/types";
import type { WorkerReply, WorkerRequest } from "./protocol";

declare const self: DedicatedWorkerGlobalScope;

const CACHE = "dmr-data-v1";
let store: MapStore | null = null;

function post(msg: WorkerReply): void {
  self.postMessage(msg);
}

/**
 * The Cache API only exists on secure pages (https or localhost). Opened over plain http,
 * for example from a phone at http://192.168.x.x:5173, the map still loads, just without the offline copy.
 */
async function openCache(): Promise<Cache | null> {
  if (typeof caches === "undefined") return null;
  return caches.open(CACHE).catch(() => null);
}

async function fetchManifest(base: string): Promise<{ db: string; bytes: number }> {
  const url = new URL("data/manifest.json", base).href;
  try {
    const res = await fetch(url, { cache: "no-cache" });
    if (!res.ok) throw new Error(`manifest ${res.status}`);
    const cache = await openCache();
    await cache?.put(url, res.clone()).catch(() => undefined);
    return res.json();
  } catch (err) {
    const cached = await (await openCache())?.match(url);
    if (cached) return cached.json();
    throw err;
  }
}

async function loadBytes(base: string): Promise<Uint8Array> {
  const manifest = await fetchManifest(base);
  const url = new URL(`data/${manifest.db}`, base).href;
  const cache = await openCache();
  const hit = await cache?.match(url);
  if (hit) {
    post({ type: "progress", loaded: manifest.bytes, total: manifest.bytes, cached: true });
    return new Uint8Array(await hit.arrayBuffer());
  }
  post({ type: "progress", loaded: 0, total: manifest.bytes, cached: false });
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Could not download map data (${res.status}).`);
  const total = Number(res.headers.get("content-length")) || manifest.bytes;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  let lastReport = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    if (loaded - lastReport > 256 * 1024) {
      lastReport = loaded;
      post({ type: "progress", loaded, total, cached: false });
    }
  }
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  if (cache) {
    // Drop older database versions, then keep this one for offline use.
    for (const req of await cache.keys()) {
      if (/discworld\.[0-9a-f]+\.db$/.test(req.url) && req.url !== url) await cache.delete(req);
    }
    await cache
      .put(url, new Response(bytes, { headers: { "content-type": "application/vnd.sqlite3" } }))
      .catch(() => undefined);
  }
  return bytes;
}

async function open(base: string): Promise<void> {
  const [bytes, sqlite3] = await Promise.all([
    loadBytes(base),
    sqlite3InitModule(),
  ]);
  const db = new sqlite3.oo1.DB();
  const p = sqlite3.wasm.allocFromTypedArray(bytes);
  const capi = sqlite3.capi;
  const rc = capi.sqlite3_deserialize(
    db.pointer!,
    "main",
    p,
    bytes.byteLength,
    bytes.byteLength,
    capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_READONLY,
  );
  if (rc !== 0) throw new Error(`Could not open map data (sqlite error ${rc}).`);
  const adapter: SqlDb = {
    all: <T>(sql: string, params: readonly unknown[] = []) =>
      db.selectObjects(sql, params as never) as unknown as T[],
  };
  store = new MapStore(adapter);
}

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  if (msg.type === "open") {
    try {
      await open(msg.base);
      post({ type: "ready" });
    } catch (err) {
      post({ type: "failed", message: err instanceof Error ? err.message : String(err) });
    }
    return;
  }
  if (msg.type === "call") {
    try {
      if (!store) throw new Error("Map data is not loaded.");
      const fn = (store as unknown as Record<string, (...a: unknown[]) => unknown>)[msg.method];
      if (typeof fn !== "function") throw new Error(`Unknown method ${msg.method}`);
      post({ type: "result", id: msg.id, result: fn.apply(store, msg.args) });
    } catch (err) {
      post({ type: "error", id: msg.id, message: err instanceof Error ? err.message : String(err) });
    }
  }
};
