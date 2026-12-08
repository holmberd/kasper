/**
 * The command engine: keeps the player's state (current room, results, back stack) and turns
 * parsed commands into text replies. It has no DOM access, so it runs the same in tests.
 */
import { GENERAL_HELP, HELP_PAGE_NOTE } from "../content/help-topics";
import { OVERVIEW_SECTIONS, WORLD_MORE, WORLD_SUMMARY, findSection } from "../content/overview";
import type { GridData } from "../data/grid-data";
import type { AsyncStore } from "../data/store";
import { WORLD_MAP } from "../data/store";
import type {
  Anchor, Exit, GridInfo, Landmark, MapInfo, MapPart, NearbyRoom, PathStep, Room, SearchHit,
} from "../data/types";
import {
  compass, headingForPath, summarisePath, worldDistanceWords,
} from "../describe/bearing";
import { COMPASS_WORDS, capitalise, expandExit, joinAnd, parseNumberWords, plural } from "../describe/directions";
import { GRID_STEPS, blockedLine, cellLines, gridDirection, positionLine } from "../describe/grid";
import { mapPosition } from "../describe/location";
import { roomBlock, typeLine } from "../describe/room";
import {
  exitOptions, matchExit, normalize, parse, readNumber, type ExitOption,
} from "./parser";
import {
  CATEGORIES, commandById, commandsFor, findCommandForHelp, type CommandDef, type CommandId, type Mode,
} from "./registry";

export type Block = { kind: "p"; text: string } | { kind: "list"; items: string[] };

export interface Reply {
  /** Heading for this answer: what the player typed, or a label such as "Room" or "Welcome". */
  heading: string;
  /** True when the heading is a command the player typed (shown after a "> " prompt). */
  typed?: boolean;
  blocks: Block[];
  /** False for answers the built-in voice should not read (e.g. "stop"). */
  speak: boolean;
  /** Set when the player arrived in a room. */
  room?: Room;
}

export interface Settings {
  pageSize: number;
  /** Start each answer with "You typed: ...", so people who dictate hear what was recognised. */
  echo: boolean;
  /** Show the picture of the map around the current grid square (`map on`). */
  showMap: boolean;
  voice: { enabled: boolean; rate: number; name: string | null };
}

export const DEFAULT_SETTINGS: Settings = {
  pageSize: 30, echo: false, showMap: false, voice: { enabled: false, rate: 1, name: null },
};

export interface SpeechControl {
  available(): boolean;
  stop(): void;
  /** Names of available voices, in a stable order. */
  voices(): string[];
  /** While the voice is still on: interrupt it and say "Voice off." */
  sayOff?(): void;
}

export interface EngineHooks {
  speech: SpeechControl;
  saveSettings(settings: Settings): void;
}

export interface EngineOptions {
  /** "grid" (default): move across the whole-Disc map in squares. "rooms": walk Quow's rooms (hidden for now). */
  mode?: Mode;
  /** The whole-Disc grid (data/grid.<hash>.json); all grid mode needs. */
  grid?: GridData;
}

interface Results {
  query: string;
  areaTitle: string | null;
  hits: SearchHit[];
  page: number;
}

const p = (text: string): Block => ({ kind: "p", text });
const list = (items: string[]): Block => ({ kind: "list", items });

/** The furthest one move command goes: more than the map is wide. */
const MAX_STEPS = 300;

export class Engine {
  private current: Room | null = null;
  private exits: Exit[] = [];
  private options: ExitOption[] = [];
  private backStack: number[] = [];
  private results: Results | null = null;
  private last: Reply | null = null;
  private maps = new Map<number, MapInfo>();
  private parts: MapPart[] = [];
  private landmarks: Landmark[] = [];
  private anchors = new Map<number, Anchor>();
  readonly mode: Mode;
  private grid: GridInfo | null = null;
  private readonly gridData: GridData | null;
  /** Current grid square (columns and rows count from 1). */
  private cell = { col: 1, row: 1 };

  constructor(
    /** The room database: only room mode needs it, so the page does not load it. */
    private readonly store: AsyncStore | null,
    readonly settings: Settings,
    private readonly hooks: EngineHooks,
    options: EngineOptions = {},
  ) {
    this.mode = options.mode ?? "grid";
    this.gridData = options.grid ?? null;
  }

  /** The room database, for the room commands (hidden in grid mode, so never reached there). */
  private get db(): AsyncStore {
    if (!this.store) throw new Error("The room map is not loaded.");
    return this.store;
  }

  async init(): Promise<void> {
    if (this.store) {
      const [maps, parts, landmarks, anchors] = await Promise.all([
        this.db.maps(), this.db.mapParts(), this.db.landmarks(), this.db.anchors(),
      ]);
      this.maps = new Map(maps.map((m) => [m.mapId, m]));
      this.parts = parts;
      this.landmarks = landmarks;
      this.anchors = new Map(anchors.map((a) => [a.mapId, a]));
    }
    this.grid = this.gridData?.info ?? null;
    if (this.grid) this.cell = { col: this.grid.startCol, row: this.grid.startRow };
  }

  /** One grid square's data, or null when it is all unknown. */
  private squareData(col: number, row: number) {
    return this.gridData?.cell(col, row) ?? null;
  }

  /** The current grid square, for tests and the page. */
  get gridCell(): { col: number; row: number } {
    return { ...this.cell };
  }

  /** What the map picture needs: the grid's size and origin, and the current square. Null without a grid. */
  get gridView(): { info: GridInfo; col: number; row: number } | null {
    return this.grid && this.mode === "grid" ? { info: this.grid, ...this.cell } : null;
  }

  get currentRoom(): Room | null {
    return this.current;
  }

  welcome(): Reply {
    // One "Type <command>" per line, so listeners can tell which word is the command;
    // the comma after world and look gives a small pause after it.
    const start =
      this.mode === "grid"
        ? [
            "Type help for commands.",
            "Type world, for an overview of the Disc.",
            "Type look, to hear where you are, starting over Ankh-Morpork.",
            "Type a direction, such as north, to move across the map.",
          ]
        : ["Type help for commands, world for an overview of the Disc, or place followed by a name to find somewhere, for example: place drum."];
    return this.reply("Welcome", [
      p("Welcome, this is a map of Discworld."),
      p("Type a command and press Enter. Type repeat to hear the last answer again."),
      ...start.map(p),
    ]);
  }

  /** Run one typed command. */
  async run(input: string): Promise<Reply> {
    const reply = { ...(await this.dispatch(input)), typed: true };
    if (reply.heading !== "repeat") this.last = reply;
    if (!this.settings.echo || !reply.heading) return reply;
    const typed = /[.!?]$/.test(reply.heading) ? reply.heading : `${reply.heading}.`;
    return { ...reply, blocks: [p(`You typed: ${typed}`), ...reply.blocks] };
  }

  /** Go to a room from the page address (#room=...), e.g. on load or browser Back. */
  async openRoomByHash(hash: string, heading = "Room"): Promise<Reply | null> {
    const room = await this.db.roomByHash(hash);
    if (!room) return null;
    const reply = await this.goTo(room, heading);
    this.last = reply;
    return reply;
  }

  // ------------------------------------------------------------------ dispatch

  private async dispatch(input: string): Promise<Reply> {
    const heading = normalize(input) || input.trim();
    const parsed = parse(input, this.options, this.mode);
    switch (parsed.type) {
      case "empty":
        return this.reply("", [p("Type a command, or help to learn how this works.")]);
      case "command":
        return this.handlers[parsed.id](parsed.args, heading);
      case "result":
        return this.selectResult(parsed.n, heading);
      case "exit":
        return this.moveThrough(parsed.exit, heading);
      case "ambiguousExit":
        return this.reply(heading, [p(this.ambiguousText(parsed.input, parsed.candidates))]);
      case "noSuchExit":
        return this.reply(heading, [p(`There is no ${expandExit(parsed.input)} exit here. ${this.exitsHint()}`)]);
      case "unknown": {
        const hint = parsed.suggestion ? ` Did you mean ${parsed.suggestion}?` : "";
        return this.reply(heading, [
          p(`I don't know the command ${parsed.input}.${hint} Type help for the list of commands.`),
        ]);
      }
    }
  }

  private readonly handlers: Record<CommandId, (args: string, heading: string) => Promise<Reply> | Reply> = {
    place: (a, h) => this.place(a, h),
    select: (a, h) => this.exitOrResult(a, h),
    more: (_a, h) => this.page(1, h),
    previous: (_a, h) => this.page(-1, h),
    results: (_a, h) => this.page(0, h),
    move: (a, h) => this.exitOrResult(a, h),
    back: (_a, h) => this.back(h),
    look: (_a, h) => this.look(h),
    step: (a, h) => this.step(a, h),
    goto: (a, h) => this.goToSquare(a, h),
    home: (_a, h) => this.goHome(h),
    survey: (_a, h) => this.survey(h),
    map: (a, h) => this.mapPicture(a, h),
    describe: (_a, h) => this.describe(h),
    exits: (_a, h) => this.listExits(h),
    direction: (a, h) => this.direction(a, h),
    world: (a, h) => this.world(a, h),
    regions: (_a, h) => this.regions(h),
    repeat: (_a, h) => this.repeat(h),
    stop: (_a, h) => this.stop(h),
    voice: (a, h) => this.voice(a, h),
    pagesize: (a, h) => this.pageSize(a, h),
    echo: (a, h) => this.echo(a, h),
    settings: (_a, h) => this.showSettings(h),
    help: (a, h) => this.help(a, h),
  };

  // ------------------------------------------------------------------ helpers

  private reply(heading: string, blocks: Block[], extra: Partial<Reply> = {}): Reply {
    return { heading, blocks, speak: true, ...extra };
  }

  private mapName(mapId: number): string {
    return this.maps.get(mapId)?.name ?? `map ${mapId}`;
  }

  private noRoom(heading: string): Reply {
    return this.reply(heading, [
      p("You are not in a room yet. Type place followed by a name to go somewhere, for example place drum."),
    ]);
  }

  private exitsHint(): string {
    if (!this.current) return "You are not in a room yet. Type place followed by a name, for example place drum.";
    if (!this.options.length) return "This room has no recorded exits. Type back, or place followed by a name.";
    return `Exits here: ${joinAnd([...new Set(this.options.map((o) => o.label))])}.`;
  }

  private ambiguousText(input: string, candidates: ExitOption[]): string {
    const parts = candidates.map((c) => `${c.label}, to ${this.exits[c.index]?.toShort ?? "an unknown room"}`);
    return `${capitalise(input)} could mean more than one exit: ${joinAnd(parts)}. Type the one you want.`;
  }

  /** The room as printed on arrival: title, type, where it is and what is nearby, then the exits line last. */
  private async fullRoomBlocks(room: Room, exits: Exit[]): Promise<Block[]> {
    const location = (await this.locationBlocks(room)).map((b) => (b.kind === "p" ? b.text : b.items.join(" ")));
    return roomBlock(room, exits, location).map(p);
  }

  /** Arrive in a room and print it. */
  private async goTo(room: Room, heading: string, before: Block[] = [], after: Block[] = [], remember = true): Promise<Reply> {
    if (remember && this.current && this.current.id !== room.id) this.backStack.push(this.current.id);
    if (this.backStack.length > 500) this.backStack.splice(0, this.backStack.length - 500);
    this.current = room;
    this.exits = await this.db.exits(room.id);
    this.options = exitOptions(this.exits);
    return this.reply(heading, [...before, ...(await this.fullRoomBlocks(room, this.exits)), ...after], { room });
  }

  private worldPos(room: Room): { x: number; y: number } | null {
    if (room.mapId === WORLD_MAP) return { x: room.x, y: room.y };
    const a = this.anchors.get(room.mapId);
    return a ? { x: a.worldX, y: a.worldY } : null;
  }

  private nearestLandmark(x: number, y: number): { lm: Landmark; d: number } | null {
    let best: { lm: Landmark; d: number } | null = null;
    for (const lm of this.landmarks) {
      const d = Math.hypot(lm.worldX - x, lm.worldY - y);
      if (!best || d < best.d) best = { lm, d };
    }
    return best;
  }

  // ------------------------------------------------------------------ searching

  private async place(args: string, heading: string): Promise<Reply> {
    if (!args) return this.reply(heading, [p("Type place followed by part of a room name, for example place drum.")]);
    let text = args;
    let area: { title: string; mapIds: number[] } | null = null;
    const brace = args.match(/\{([^}]*)\}?/);
    if (brace) {
      text = `${args.slice(0, brace.index)} ${args.slice((brace.index ?? 0) + brace[0].length)}`.replace(/\s+/g, " ").trim();
      const areaText = brace[1].trim();
      if (areaText) {
        area = await this.db.area(areaText);
        if (!area) {
          return this.reply(heading, [
            p(`I don't know the area ${areaText}. Areas use place shortcuts, such as am, ephebe, bp or uu. Type help place for more.`),
          ]);
        }
      }
    }
    // Like Quow: room titles are only searched with 3 or more letters, but a shortcut
    // (am, uu, bp, drum...) is always offered, as the last numbered result.
    const alias = area ? null : await this.db.alias(text);
    const shortcutRoom = alias ? await this.db.roomById(alias.room) : null;
    if (text.length < 3 && !shortcutRoom) {
      return this.reply(heading, [p("Type at least 3 letters to search, for example place drum.")]);
    }
    const hits = text.length < 3 ? [] : await this.db.search(text, area?.mapIds);
    if (alias && shortcutRoom) {
      hits.push({ id: shortcutRoom.id, short: shortcutRoom.short, mapId: shortcutRoom.mapId, mapName: this.mapName(shortcutRoom.mapId), shortcut: alias.title });
    }
    if (!hits.length) {
      const inArea = area ? ` in ${area.title}` : "";
      return this.reply(heading, [p(`No rooms match ${text}${inArea}. Try fewer letters or a different word.`)]);
    }
    this.results = { query: text, areaTitle: area?.title ?? null, hits, page: 0 };
    return this.listPage(heading);
  }

  private hitLine(h: SearchHit, n: number): string {
    return h.shortcut
      ? `${n}: place shortcut for ${h.shortcut}: ${h.mapName}, ${h.short}.`
      : `${n}: ${h.mapName}, ${h.short}.`;
  }

  private listPage(heading: string): Reply {
    const r = this.results;
    if (!r) return this.reply(heading, [p("There are no search results yet. Type place followed by a name, for example place drum.")]);
    const size = this.settings.pageSize;
    const pages = Math.max(1, Math.ceil(r.hits.length / size));
    r.page = Math.min(Math.max(r.page, 0), pages - 1);
    const start = r.page * size;
    const end = Math.min(start + size, r.hits.length);
    const shortcut = r.hits.findIndex((h) => h.shortcut);
    const rooms = shortcut >= 0 ? r.hits.length - 1 : r.hits.length;
    const where = r.areaTitle ? ` in ${r.areaTitle}` : "";
    const sentences: string[] = [];
    if (rooms > 0) sentences.push(`${plural(rooms, "room")} ${rooms === 1 ? "matches" : "match"} ${r.query}${where}.`);
    else if (r.query.length >= 3) sentences.push(`No room titles match ${r.query}${where}.`);
    // Said up front, because on a long search the shortcut is on the last page.
    if (shortcut >= 0) sentences.push(`Result ${shortcut + 1} is the place shortcut for ${r.hits[shortcut].shortcut}.`);
    const intro = sentences.join(" ");
    const range = pages > 1 ? ` Page ${r.page + 1} of ${pages}: results ${start + 1} to ${end}.` : "";
    const items = r.hits.slice(start, end).map((h, i) => this.hitLine(h, start + i + 1));
    let hint =
      r.hits.length === 1
        ? "Type 1 to go there."
        : "Type a number to go there.";
    if (end < r.hits.length) hint += " Type more for the next page.";
    if (r.page > 0) hint += " Type previous for the page before.";
    return this.reply(heading, [p(intro + range), list(items), p(hint)]);
  }

  private page(delta: number, heading: string): Reply {
    if (!this.results) return this.listPage(heading);
    const size = this.settings.pageSize;
    const pages = Math.ceil(this.results.hits.length / size);
    const next = this.results.page + delta;
    if (delta > 0 && next >= pages) {
      return this.reply(heading, [p(`That was the last page. Type previous for the page before, or results to hear this page again.`)]);
    }
    if (delta < 0 && next < 0) {
      return this.reply(heading, [p("This is the first page. Type more for the next page.")]);
    }
    this.results.page = next;
    return this.listPage(heading);
  }

  private outOfRange(n: number, total: number): string {
    const count = total === 1 ? "There is only 1 result. Type 1 to go there." : `There are ${total} results. Type a number from 1 to ${total}.`;
    return `There is no result ${n}. ${count}`;
  }

  private async selectResult(n: number, heading: string): Promise<Reply> {
    const r = this.results;
    if (!r) return this.reply(heading, [p("There are no search results yet. Type place followed by a name, for example place drum.")]);
    if (n < 1 || n > r.hits.length) return this.reply(heading, [p(this.outOfRange(n, r.hits.length))]);
    const room = await this.db.roomById(r.hits[n - 1].id);
    if (!room) return this.reply(heading, [p("That room is missing from the map data.")]);
    return this.goTo(room, heading);
  }

  // ------------------------------------------------------------------ moving

  private async exitOrResult(args: string, heading: string): Promise<Reply> {
    const target = args.replace(/^(to|the)\s+/, "").trim();
    if (!target) return this.reply(heading, [p("Type an exit, such as north, or a result number.")]);
    const n = readNumber(target);
    if (n !== null) return this.selectResult(n, heading);
    if (!this.current) return this.noRoom(heading);
    const m = matchExit(target, this.options);
    if (m.kind === "one") return this.moveThrough(m.exit, heading);
    if (m.kind === "many") return this.reply(heading, [p(this.ambiguousText(target, m.candidates))]);
    const what = COMPASS_WORDS.has(target) ? `no ${expandExit(target)} exit` : `no exit called ${target}`;
    return this.reply(heading, [p(`There is ${what} here. ${this.exitsHint()}`)]);
  }

  private async moveThrough(option: ExitOption, heading: string): Promise<Reply> {
    const exit = this.exits[option.index];
    const room = exit ? await this.db.roomById(exit.toId) : null;
    if (!room) return this.reply(heading, [p("That exit leads to a room missing from the map data.")]);
    return this.goTo(room, heading);
  }

  private async back(heading: string): Promise<Reply> {
    while (this.backStack.length) {
      const id = this.backStack.pop()!;
      const room = await this.db.roomById(id);
      if (room) return this.goTo(room, heading, [], [], false);
    }
    return this.reply(heading, [p("There is nowhere to go back to yet.")]);
  }

  // ------------------------------------------------------------------ grid

  private noGrid(heading: string): Reply {
    return this.reply(heading, [p("The map of the Disc is not available. Reload the page to try again.")]);
  }

  /** Describe the current grid square. */
  private async survey(heading: string): Promise<Reply> {
    const g = this.grid;
    if (!g) return this.noGrid(heading);
    const { col, row } = this.cell;
    return this.reply(heading, cellLines(this.squareData(col, row), col, row, g).map(p));
  }

  /** Move one square; the direction is the word typed ("n", "northeast"). */
  /**
   * Move one or more squares ("e", "east 5", "east five"); the direction is the word typed.
   * A long move stops at the edge of the map and says how far it got. Only the last square is described.
   */
  private async step(args: string, heading: string, word = heading.split(" ")[0]): Promise<Reply> {
    const g = this.grid;
    if (!g) return this.noGrid(heading);
    const dir = gridDirection(word);
    if (!dir) return this.reply(heading, [p("Type a direction, such as north or ne.")]);
    const count = args ? parseNumberWords(args) : 1;
    if (count === null || count < 1 || count > MAX_STEPS) {
      return this.reply(heading, [p(`Type a direction and a number of squares from 1 to ${MAX_STEPS}, for example ${dir} 5.`)]);
    }
    const [dc, dr] = GRID_STEPS[dir];
    let moved = 0;
    while (moved < count) {
      const col = this.cell.col + dc;
      const row = this.cell.row + dr;
      if (col < 1 || col > g.cols || row < 1 || row > g.rows) break;
      this.cell = { col, row };
      moved++;
    }
    const { col, row } = this.cell;
    if (moved === 0) return this.reply(heading, [p(blockedLine(dir, col, row, g)), p(positionLine(col, row, g))]);
    const lines = cellLines(this.squareData(col, row), col, row, g).map(p);
    if (count === 1) return this.reply(heading, lines);
    const summary = moved === count ? `You move ${plural(moved, "square")} ${dir}.` : `You move ${moved} of ${count} squares ${dir}, to the edge of the map.`;
    return this.reply(heading, [p(summary), ...lines]);
  }

  /**
   * go <row> <column> (also "go row 188 column 60", "go column 60 row 188").
   * "go north" and "go east 5" move instead.
   */
  private async goToSquare(args: string, heading: string): Promise<Reply> {
    const g = this.grid;
    if (!g) return this.noGrid(heading);
    const a = args.trim();
    const [first, ...rest] = a.split(" ");
    if (gridDirection(first ?? "")) return this.step(rest.join(" "), heading, first);
    const usage = `Type go, a row and a column, for example go ${g.startRow} ${g.startCol}. Rows go from 1 to ${g.rows} and columns from 1 to ${g.cols}.`;
    let row: number | null = null;
    let col: number | null = null;
    const labelled = a.match(/^(row|column|col)\s+(\S+)\s+(row|column|col)\s+(\S+)$/);
    if (labelled && (labelled[1] === "row") !== (labelled[3] === "row")) {
      const [x, y] = [parseNumberWords(labelled[2]), parseNumberWords(labelled[4])];
      [row, col] = labelled[1] === "row" ? [x, y] : [y, x];
    } else {
      const plain = a.match(/^(\S+)\s+(\S+)$/);
      if (plain) [row, col] = [parseNumberWords(plain[1]), parseNumberWords(plain[2])];
    }
    if (row === null || col === null) return this.reply(heading, [p(usage)]);
    if (row < 1 || row > g.rows || col < 1 || col > g.cols) {
      return this.reply(heading, [p(`There is no row ${row}, column ${col}. ${usage}`)]);
    }
    this.cell = { col, row };
    const lines = cellLines(this.squareData(col, row), col, row, g).map(p);
    return this.reply(heading, [p(`You go to row ${row}, column ${col}.`), ...lines]);
  }

  /** home: back to the starting square. */
  private async goHome(heading: string): Promise<Reply> {
    const g = this.grid;
    if (!g) return this.noGrid(heading);
    this.cell = { col: g.startCol, row: g.startRow };
    const lines = cellLines(this.squareData(g.startCol, g.startRow), g.startCol, g.startRow, g).map(p);
    return this.reply(heading, [p("You go back to the start."), ...lines]);
  }

  /** map on / map off: the picture for sighted helpers (drawn by the page, src/ui/map-view.ts). */
  private mapPicture(args: string, heading: string): Reply {
    const a = args.trim();
    if (a === "on" || a === "off") {
      this.settings.showMap = a === "on";
      this.hooks.saveSettings(this.settings);
      return this.reply(heading, [
        p(a === "on" ? "Map on. A picture of the map around your square is shown above the answers." : "Map off."),
      ]);
    }
    return this.reply(heading, [
      p(this.settings.showMap ? "The map picture is on. Type map off to hide it." : "The map picture is off. Type map on to show it."),
    ]);
  }

  // ------------------------------------------------------------------ looking

  /** Just the title and the exits line. */
  private look(heading: string): Reply {
    if (!this.current) return this.noRoom(heading);
    return this.reply(heading, roomBlock({ ...this.current, type: "" }, this.exits).map(p), { room: this.current });
  }

  /** Everything between the title and the exits: room type, where it is and what is nearby. */
  private async describe(heading: string): Promise<Reply> {
    if (!this.current) return this.noRoom(heading);
    const type = typeLine(this.current.type);
    const location = (await this.locationBlocks(this.current)).map((b) => (b.kind === "p" ? b.text : b.items.join(" ")));
    return this.reply(heading, [...(type ? [type] : []), ...location].map(p), { room: this.current });
  }

  private listExits(heading: string): Reply {
    if (!this.current) return this.noRoom(heading);
    if (!this.exits.length) return this.reply(heading, [p("There are no recorded exits here. Type back, or place followed by a name.")]);
    const here = this.current.mapId;
    const items = this.options.map((o) => {
      const e = this.exits[o.index];
      const onto = e.toMapId !== here ? `, on the ${this.mapName(e.toMapId)} map` : "";
      return `${o.label}: ${e.toShort}${onto}.`;
    });
    return this.reply(heading, [p(`${plural(items.length, "exit")}.`), list(items)]);
  }

  // ------------------------------------------------------------------ orientation

  private partAt(room: Room): MapPart | null {
    return (
      this.parts.find(
        (pt) => pt.mapId === room.mapId && room.x >= pt.x1 && room.x <= pt.x2 && room.y >= pt.y1 && room.y <= pt.y2,
      ) ?? null
    );
  }

  /** Compass direction from one room to another: straight line on the same map, else the walk's net direction. */
  private compassTo(from: Room, to: Room, steps: PathStep[]): string | null {
    if (from.mapId === to.mapId) {
      const c = compass(to.x - from.x, to.y - from.y);
      if (c) return c;
    }
    return headingForPath(summarisePath(steps.map((s) => s.exit)), steps.length);
  }

  /** "Short Street, 2 rooms north" / "Filigree Street, next door, through the east exit". */
  private nearbyItem(from: Room, name: string, n: NearbyRoom): string {
    if (n.steps.length === 1) return `${name}, next door, through the ${expandExit(n.steps[0].exit)} exit`;
    const dir = this.compassTo(from, n.room, n.steps);
    return `${name}, ${plural(n.steps.length, "room")} ${dir ?? "away"}`;
  }

  /**
   * The lines printed after the game-format room block, from Quow's minimap "describe":
   * which part of its map the room is in (and of the city a building belongs to), the street it is on,
   * and the nearest streets.
   */
  private async locationBlocks(room: Room): Promise<Block[]> {
    const map = this.maps.get(room.mapId);
    const around = await this.db.surroundings(room.id);
    const blocks: Block[] = [];
    const on = around.onStreets.length ? ` On ${joinAnd(around.onStreets)}.` : "";

    if (room.mapId === WORLD_MAP) {
      let line = `On the Disc map.${on}`;
      const near = this.nearestLandmark(room.x, room.y);
      if (near) {
        const dir = compass(near.lm.worldX - room.x, near.lm.worldY - room.y);
        line += near.d < 5 || !dir
          ? ` You are at ${near.lm.name}.`
          : ` The nearest named place is ${near.lm.name}, ${worldDistanceWords(near.d)} to the ${dir}, about ${Math.round(near.d)} miles.`;
      }
      blocks.push(p(line));
    } else {
      const part = this.partAt(room);
      const pos = map ? mapPosition(map, room.x, room.y, part) : null;
      let line = this.mapName(room.mapId);
      if (part) line += `, ${part.name} area`;
      if (pos) line += `, ${pos}`;
      const parentId = await this.db.parentRegion(room.mapId);
      const parent = parentId !== null ? this.maps.get(parentId) : undefined;
      line += ".";
      if (parent) {
        // Like Quow: find the nearest room on the parent map, and say where that is.
        const out = await this.db.nearestOnMap(room.id, parent.mapId);
        const outPos = out ? mapPosition(parent, out.room.x, out.room.y, this.partAt(out.room)) : null;
        line += ` Part of ${parent.name}${outPos ? `, ${outPos}` : ""}.`;
      } else if (!part && !pos) {
        const world = this.worldPos(room);
        const near = world ? this.nearestLandmark(world.x, world.y) : null;
        if (near && near.lm.name !== map?.name) line += ` Near ${near.lm.name} on the Disc map.`;
      }
      blocks.push(p(line + on));
    }

    if (around.isShop) blocks.push(p("There is a shop here."));
    if (around.streets.length) {
      blocks.push(p(`Streets nearby: ${around.streets.map((s) => this.nearbyItem(room, s.name, s)).join("; ")}.`));
    }
    return blocks;
  }

  /**
   * "Ephebe is to the southwest, 127 rooms away." The direction comes first; without a clear
   * compass direction: "... is 12 rooms away, mostly up."
   */
  private whereIs(subject: string, from: Room, to: Room, steps: PathStep[]): string {
    const rooms = plural(steps.length, "room");
    const summary = summarisePath(steps.map((s) => s.exit));
    let dir = from.mapId === to.mapId ? compass(to.x - from.x, to.y - from.y) : null;
    if (!dir) dir = headingForPath(summary, steps.length);
    if (dir) return `${subject} is to the ${dir}, ${rooms} away.`;
    if (summary.climb > 0) return `${subject} is ${rooms} away, mostly up.`;
    if (summary.climb < 0) return `${subject} is ${rooms} away, mostly down.`;
    return `${subject} is ${rooms} away, with no clear compass direction.`;
  }

  private async direction(args: string, heading: string): Promise<Reply> {
    const here = this.current;
    if (!here) return this.reply(heading, [p("Go to a room first. Type place followed by a name, for example place drum.")]);
    const query = args.replace(/^(to|the)\s+/, "").trim();
    if (!query) return this.reply(heading, [p("Type direction followed by a result number or a place name, for example direction ephebe.")]);

    let target: Room | null = null;
    let label = "";
    let steps: PathStep[] | null | undefined;
    let nearest = false;

    const n = readNumber(query);
    if (n !== null) {
      const r = this.results;
      if (!r) return this.reply(heading, [p("There are no search results yet. Type place followed by a name first.")]);
      if (n < 1 || n > r.hits.length) return this.reply(heading, [p(this.outOfRange(n, r.hits.length))]);
      target = await this.db.roomById(r.hits[n - 1].id);
      label = `Result ${n}, ${r.hits[n - 1].short},`;
    }
    if (!target) {
      const alias = await this.db.alias(query);
      if (alias) {
        target = await this.db.roomById(alias.room);
        label = alias.title;
      }
    }
    if (!target) {
      const q = query.replace(/^the\s+/, "");
      const lm = this.landmarks.find((l) => l.name.toLowerCase().replace(/^the\s+/, "") === q);
      if (lm) {
        target = await this.db.roomById(lm.room);
        label = lm.name;
      }
    }
    if (!target) {
      if (query.length < 3) return this.reply(heading, [p("Type at least 3 letters of a place name, for example direction drum.")]);
      const found = await this.db.nearestMatch(here.id, query);
      if (found) {
        target = found.room;
        steps = found.steps;
        nearest = true;
        label = `The nearest room matching ${query}, ${found.room.short},`;
      } else {
        const hits = await this.db.search(query);
        if (!hits.length) return this.reply(heading, [p(`No rooms match ${query}.`)]);
        return this.reply(heading, [
          p(`${plural(hits.length, "room")} ${hits.length === 1 ? "matches" : "match"} ${query}, but none can be reached on foot from here. Type place ${query} to list them.`),
        ]);
      }
    }
    if (!target) return this.reply(heading, [p("That place is missing from the map data.")]);
    if (target.id === here.id) return this.reply(heading, [p(nearest ? `You are in a room matching ${query} now.` : "You are already there.")]);

    if (steps === undefined) steps = await this.db.path(here.id, target.id);
    const name = capitalise(label);
    const targetMap = this.mapName(target.mapId);
    const region =
      target.mapId !== here.mapId && !targetMap.toLowerCase().includes(label.replace(/,$/, "").toLowerCase())
        ? ` It is on the ${targetMap} map.`
        : "";

    if (steps && steps.length) {
      if (steps.length === 1) {
        return this.reply(heading, [p(`${name} is right next door, through the ${expandExit(steps[0].exit)} exit.${region}`)]);
      }
      return this.reply(heading, [p(`${this.whereIs(name, here, target, steps)}${region}`)]);
    }

    let text = `No walking route is known from here to ${label.replace(/,$/, "")}. It may need a boat or another special route.`;
    const from = this.worldPos(here);
    const to = this.worldPos(target);
    if (from && to) {
      const d = Math.hypot(to.x - from.x, to.y - from.y);
      const dir = compass(to.x - from.x, to.y - from.y);
      if (dir && d >= 5) {
        text += ` On the Disc map it lies ${worldDistanceWords(d)} to the ${dir}, roughly ${Math.round(d)} miles away in a straight line.`;
      }
    } else if (!to) {
      text += " Its position on the Disc map is not known.";
    }
    return this.reply(heading, [p(text + region)]);
  }

  private world(args: string, heading: string): Reply {
    if (!args) return this.reply(heading, [...WORLD_SUMMARY, WORLD_MORE].map(p));
    const section = findSection(args);
    if (!section) {
      return this.reply(heading, [
        p(`I don't have an overview of ${args}. You can ask about: ${joinAnd(OVERVIEW_SECTIONS.map((s) => s.id))}.`),
      ]);
    }
    return this.reply(heading, [p(`${section.title}.`), ...section.paragraphs.map(p)]);
  }

  private regions(heading: string): Reply {
    const all = [...this.maps.values()].filter((m) => m.mapId !== WORLD_MAP);
    const main = all.filter((m) => m.geographic).sort((a, b) => a.name.localeCompare(b.name));
    const other = all.filter((m) => !m.geographic).sort((a, b) => a.name.localeCompare(b.name));
    return this.reply(heading, [
      p(`${main.length} main maps, plus the whole-Disc map of roads and open country:`),
      list(main.map((m) => `${m.name}, ${plural(m.roomCount, "room")}.`)),
      p(`${other.length} maps of buildings and special areas:`),
      list(other.map((m) => `${m.name}, ${plural(m.roomCount, "room")}.`)),
    ]);
  }

  // ------------------------------------------------------------------ speech and settings

  private repeat(heading: string): Reply {
    if (!this.last) return this.reply(heading, [p("There is nothing to repeat yet.")]);
    return { ...this.last, heading };
  }

  private stop(heading: string): Reply {
    this.hooks.speech.stop();
    return this.reply(heading, [p("Stopped.")], { speak: false });
  }

  private save(): void {
    this.hooks.saveSettings(this.settings);
  }

  private voice(args: string, heading: string): Reply {
    const v = this.settings.voice;
    const speech = this.hooks.speech;
    const a = args.trim();
    if (!a) {
      return this.reply(heading, [
        p(`The built-in voice is ${v.enabled ? "on" : "off"}, at rate ${v.rate}${v.name ? `, using ${v.name}` : ""}. Type voice on or voice off.`),
      ]);
    }
    if (a === "on") {
      if (!speech.available()) return this.reply(heading, [p("This browser has no built-in voice. Use your screen reader instead.")]);
      v.enabled = true;
      this.save();
      return this.reply(heading, [p("Voice on. If you also use a screen reader, you will hear answers twice; type voice off to turn it off.")]);
    }
    if (a === "off") {
      if (speech.sayOff) speech.sayOff();
      else speech.stop();
      v.enabled = false;
      this.save();
      return this.reply(heading, [p("Voice off.")], { speak: false });
    }
    const rate = a.match(/^(?:rate|speed)\s+(.+)$/);
    if (rate) {
      const r = Number(rate[1]);
      if (!Number.isFinite(r) || r < 0.5 || r > 2) return this.reply(heading, [p("Type voice rate followed by a number from 0.5 to 2. 1 is normal speed.")]);
      v.rate = r;
      this.save();
      return this.reply(heading, [p(`Voice rate ${r}.`)]);
    }
    const voices = speech.voices();
    if (a === "list" || a === "voices") {
      if (!voices.length) return this.reply(heading, [p("No voices are available in this browser.")]);
      return this.reply(heading, [
        p(`${plural(voices.length, "voice")}. Type voice and a number to choose one.`),
        list(voices.map((name, i) => `${i + 1}: ${name}.`)),
      ]);
    }
    const n = readNumber(a);
    if (n !== null) {
      if (n < 1 || n > voices.length) return this.reply(heading, [p(`Type voice and a number from 1 to ${voices.length}. Type voice list to hear them.`)]);
      v.name = voices[n - 1];
      this.save();
      return this.reply(heading, [p(`Voice set to ${v.name}.`)]);
    }
    return this.reply(heading, [p("Type voice on, voice off, voice rate and a number, voice list, or voice and a number.")]);
  }

  private pageSize(args: string, heading: string): Reply {
    const n = readNumber(args);
    if (n === null || n < 1 || n > 50) {
      return this.reply(heading, [p(`Type page size followed by a number from 1 to 50. It is now ${this.settings.pageSize}.`)]);
    }
    this.settings.pageSize = n;
    this.save();
    if (this.results) this.results.page = 0;
    return this.reply(heading, [p(`Search results will be read ${n} at a time.`)]);
  }

  private echo(args: string, heading: string): Reply {
    const a = args.trim();
    if (a === "on" || a === "off") {
      this.settings.echo = a === "on";
      this.save();
      return this.reply(heading, [
        p(a === "on" ? "Echo on. Each answer will start with what you typed." : "Echo off."),
      ]);
    }
    return this.reply(heading, [
      p(`Echo is ${this.settings.echo ? "on" : "off"}. Type echo on to hear what you typed before each answer, or echo off.`),
    ]);
  }

  private showSettings(heading: string): Reply {
    const v = this.settings.voice;
    return this.reply(heading, [
      p(`Built-in voice ${v.enabled ? "on" : "off"}. Voice rate ${v.rate}. Voice ${v.name ?? "default"}.${this.mode === "rooms" ? ` Page size ${this.settings.pageSize}.` : ""} Echo ${this.settings.echo ? "on" : "off"}.${this.mode === "grid" ? ` Map ${this.settings.showMap ? "on" : "off"}.` : ""}`),
    ]);
  }

  // ------------------------------------------------------------------ help

  private commandLabel(def: CommandDef): string {
    if (def.id === "select") return "a number";
    if (def.id === "move") return "an exit name";
    if (def.id === "step") return "a direction";
    return def.names[0];
  }

  private help(args: string, heading: string): Reply {
    const a = args.trim();
    if (!a) {
      return this.reply(heading, [
        ...GENERAL_HELP.map(p),
        ...this.commandListBlocks(),
        p(HELP_PAGE_NOTE),
      ]);
    }
    let def = findCommandForHelp(a, this.mode);
    if (this.mode === "grid") {
      if (!def && /^(directions?|moving|move|compass|map|grid|squares?)$/.test(a)) def = commandById("step");
    } else {
      if (!def && (COMPASS_WORDS.has(a) || /^(exit|exits names?|numbers?|result numbers?)$/.test(a))) {
        def = commandById(/^num|^res/.test(a) ? "select" : "move");
      }
      if (!def && this.options.some((o) => o.expanded === a || o.raw === a)) def = commandById("move");
    }
    if (!def) return this.reply(heading, [p(`There is no help for ${a}. Type help for the list of commands.`)]);
    return this.reply(heading, this.commandHelp(def));
  }

  private commandHelp(def: CommandDef): Block[] {
    const blocks: Block[] = def.short ? [] : [p(`${capitalise(this.commandLabel(def))}: ${def.summary}`), p(`Type: ${def.syntax}.`)];
    blocks.push(...def.details.map(p));
    const others = def.names.slice(1);
    // The directions' syntax already lists every way to type them.
    if (others.length && !def.short && def.id !== "step") blocks.push(p(`Other ways to type it: ${joinAnd(others)}.`));
    blocks.push(list(def.examples.map((e) => `For example, ${e.input}: ${e.reply}`)));
    const names = def.seeAlso
      .map((id) => commandById(id))
      .filter((d): d is CommandDef => !!d && (!d.mode || d.mode === this.mode))
      .map((d) => `help ${d.id === "select" ? "numbers" : d.id === "move" || d.id === "step" ? "north" : d.names[0]}`);
    if (names.length) blocks.push(p(`See also: ${joinAnd(names)}.`));
    if (def.footer) blocks.push(...def.footer.map(p));
    return blocks;
  }

  /** Every command with its one-line summary, grouped by category (part of `help`). */
  private commandListBlocks(): Block[] {
    const blocks: Block[] = [];
    // Help itself is left out: you are already in it.
    for (const cat of CATEGORIES.filter((c) => c !== "Help")) {
      const defs = commandsFor(this.mode).filter((c) => c.category === cat);
      if (!defs.length) continue;
      blocks.push(p(`${cat}:`));
      blocks.push(list(defs.map((d) => `${this.commandLabel(d)}: ${d.summary}`)));
    }
    return blocks;
  }
}

/** Plain text of a reply, for the screen reader announcer and the built-in voice. */
export function replyText(reply: Reply): string {
  return reply.blocks.map((b) => (b.kind === "p" ? b.text : b.items.join("\n"))).join("\n");
}
