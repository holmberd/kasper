/** Directed exit graph in compact typed arrays, with unweighted shortest-path search. */
import type { PathStep } from "./types";

export interface EdgeRow {
  from: number;
  exit: string;
  to: number;
}

export class ExitGraph {
  private readonly offsets: Int32Array;
  private readonly targets: Int32Array;
  private readonly exitNames: string[];
  private readonly prevNode: Int32Array;
  private readonly prevEdge: Int32Array;
  private readonly seen: Uint32Array;
  private epoch = 0;

  /** `rows` must be sorted by `from` and exit order; ids run 1..maxId. */
  constructor(rows: readonly EdgeRow[], maxId: number) {
    const size = maxId + 2;
    this.offsets = new Int32Array(size);
    this.targets = new Int32Array(rows.length);
    this.exitNames = new Array<string>(rows.length);
    for (const r of rows) this.offsets[r.from + 1]++;
    for (let i = 1; i < size; i++) this.offsets[i] += this.offsets[i - 1];
    const fill = this.offsets.slice();
    for (const r of rows) {
      const k = fill[r.from]++;
      this.targets[k] = r.to;
      this.exitNames[k] = r.exit;
    }
    this.prevNode = new Int32Array(size);
    this.prevEdge = new Int32Array(size);
    this.seen = new Uint32Array(size);
  }

  /**
   * Breadth-first search from `start` until `isGoal(id)` is true.
   * Returns the steps taken (empty if start itself is the goal), or null when unreachable.
   */
  search(start: number, isGoal: (id: number) => boolean, maxRooms = Infinity): { goal: number; steps: PathStep[] } | null {
    if (start < 0 || start >= this.seen.length) return null;
    if (isGoal(start)) return { goal: start, steps: [] };
    this.epoch = (this.epoch + 1) >>> 0 || 1;
    if (this.epoch === 1) this.seen.fill(0);
    const queue = new Int32Array(this.seen.length);
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    this.seen[start] = this.epoch;
    let visited = 1;
    while (head < tail) {
      const u = queue[head++];
      for (let k = this.offsets[u]; k < this.offsets[u + 1]; k++) {
        const v = this.targets[k];
        if (this.seen[v] === this.epoch) continue;
        this.seen[v] = this.epoch;
        this.prevNode[v] = u;
        this.prevEdge[v] = k;
        if (isGoal(v)) return { goal: v, steps: this.walkBack(start, v) };
        if (++visited > maxRooms) return null;
        queue[tail++] = v;
      }
    }
    return null;
  }

  /**
   * Breadth-first walk out to `maxDepth` rooms from `start`, nearest rooms first.
   * `visit` decides for each newly reached room: "take" it (its path is returned), "skip" it, or "stop" the walk.
   */
  explore(
    start: number,
    maxDepth: number,
    visit: (id: number, depth: number) => "take" | "skip" | "stop",
  ): { id: number; steps: PathStep[] }[] {
    const found: { id: number; steps: PathStep[] }[] = [];
    if (start < 0 || start >= this.seen.length) return found;
    this.epoch = (this.epoch + 1) >>> 0 || 1;
    if (this.epoch === 1) this.seen.fill(0);
    let frontier = [start];
    this.seen[start] = this.epoch;
    for (let depth = 1; depth <= maxDepth && frontier.length; depth++) {
      const next: number[] = [];
      for (const u of frontier) {
        for (let k = this.offsets[u]; k < this.offsets[u + 1]; k++) {
          const v = this.targets[k];
          if (this.seen[v] === this.epoch) continue;
          this.seen[v] = this.epoch;
          this.prevNode[v] = u;
          this.prevEdge[v] = k;
          next.push(v);
          const what = visit(v, depth);
          if (what === "take") found.push({ id: v, steps: this.walkBack(start, v) });
          else if (what === "stop") return found;
        }
      }
      frontier = next;
    }
    return found;
  }

  shortestPath(from: number, to: number): PathStep[] | null {
    return this.search(from, (id) => id === to)?.steps ?? null;
  }

  private walkBack(start: number, goal: number): PathStep[] {
    const steps: PathStep[] = [];
    for (let v = goal; v !== start; v = this.prevNode[v]) {
      steps.push({ exit: this.exitNames[this.prevEdge[v]], toId: v });
    }
    return steps.reverse();
  }
}
