/** UI-thread proxy for the database worker. */
import type { AsyncStore } from "../data/store";
import type { WorkerReply, WorkerRequest } from "./protocol";

export interface OpenCallbacks {
  onProgress(loaded: number, total: number, cached: boolean): void;
}

export function openRemoteStore(cb: OpenCallbacks): Promise<AsyncStore> {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const pending = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>();
  let nextId = 1;

  const store = new Proxy({} as AsyncStore, {
    get(_t, method: string) {
      if (method === "then") return undefined; // not a thenable
      return (...args: unknown[]) =>
        new Promise((resolve, reject) => {
          const id = nextId++;
          pending.set(id, { resolve, reject });
          worker.postMessage({ type: "call", id, method, args } satisfies WorkerRequest);
        });
    },
  });

  return new Promise((resolve, reject) => {
    worker.onmessage = (ev: MessageEvent<WorkerReply>) => {
      const msg = ev.data;
      switch (msg.type) {
        case "progress":
          cb.onProgress(msg.loaded, msg.total, msg.cached);
          break;
        case "ready":
          resolve(store);
          break;
        case "failed":
          reject(new Error(msg.message));
          break;
        case "result":
          pending.get(msg.id)?.resolve(msg.result);
          pending.delete(msg.id);
          break;
        case "error":
          pending.get(msg.id)?.reject(new Error(msg.message));
          pending.delete(msg.id);
          break;
      }
    };
    worker.onerror = (ev) => reject(new Error(ev.message || "The map data worker failed to start."));
    worker.postMessage({ type: "open", base: new URL(".", document.baseURI).href } satisfies WorkerRequest);
  });
}
