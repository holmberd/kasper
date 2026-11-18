/** Messages between the UI thread and the database worker. */

export type WorkerRequest =
  | { type: "open"; base: string }
  | { type: "call"; id: number; method: string; args: unknown[] };

export type WorkerReply =
  | { type: "progress"; loaded: number; total: number; cached: boolean }
  | { type: "ready" }
  | { type: "failed"; message: string }
  | { type: "result"; id: number; result: unknown }
  | { type: "error"; id: number; message: string };
