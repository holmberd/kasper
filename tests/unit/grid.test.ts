import { beforeAll, describe, expect, it } from "vitest";
import { replyText } from "../../src/commands/engine";
import type { GridInfo } from "../../src/data/types";
import { blockedLine, cellLines, edgeLine, gridDirection } from "../../src/describe/grid";
import { makeEngine, openStore, type TestEngine } from "./helpers";

const info: GridInfo = { cell: 20, originX: -15, originY: -15, cols: 292, rows: 251, startCol: 60, startRow: 188 };

describe("grid wording", () => {
  it("reads directions typed in full or short", () => {
    expect(gridDirection("N")).toBe("north");
    expect(gridDirection("sw")).toBe("southwest");
    expect(gridDirection("up")).toBeNull();
  });

  it("orders a cell: places, terrain, rivers, roads, edge, position last", () => {
    const lines = cellLines(
      {
        pl: [{ n: "Sto-Lat", d: "centre" }, { n: "a small settlement", d: "north" }],
        r: [
          { d: "west", to: "Ankh-Morpork" },
          { d: "east", n: "Kings road", to: "Sheepridge" },
          { d: "northeast", n: "Kings road", to: "Sheepridge" },
          { d: "south", k: "trail", u: 1 },
          { d: "southwest", e: 1 },
        ],
        v: [{ n: "the river Ankh", in: ["east"], out: ["west"] }, { n: "a river", mouth: "the Circle Sea", in: ["north"] }],
        t: [
          { n: "plains", p: 70 },
          { n: "hilly mountain range", p: 12, a: "the Carrack Mountains" },
          { n: "mountains", p: 8, a: "the Ramtops" },
        ],
        w: [{ n: "the Circle Sea", p: 10, d: "west" }],
        u: 25,
      },
      1, 100, info,
    );
    expect(lines).toEqual([
      "Sto-Lat is here. The nearest town to Ankh-Morpork, on the Sto Plains. It has the Academy of Artificers, a cabbage warehouse and sewers.",
      "There is a small settlement here, in the north.",
      "Terrain: mostly plains, some of the Carrack Mountains and some mountains of the Ramtops. The Circle Sea lies to the west. Part of this area is unknown.",
      "Rivers: the river Ankh flows in from the east and out to the west; a river flows in from the north and into the Circle Sea here.",
      "Roads: Kings road northeast and east towards Sheepridge; a trail south, into unknown parts; southwest, to a dead end; west towards Ankh-Morpork.",
      "This is the west edge of the map.",
      "Row 100 of 251, column 1 of 292.",
    ]);
  });

  it("says Unknown for a cell with no data, and names map edges and corners", () => {
    expect(cellLines(null, 3, 3, info)).toEqual(["Unknown.", "Row 3 of 251, column 3 of 292."]);
    expect(edgeLine(1, 1, info)).toBe("This is the northwest corner of the map.");
    expect(edgeLine(292, 251, info)).toBe("This is the southeast corner of the map.");
    expect(edgeLine(5, 5, info)).toBeNull();
    expect(blockedLine("west", 1, 5, info)).toBe("You can't go further west: this is the west edge of the map.");
    expect(blockedLine("northwest", 1, 1, info)).toBe("You can't go further northwest: this is the northwest corner of the map.");
  });
});

describe("grid data", () => {
  it("covers the whole map in 20-mile squares, starting over Ankh-Morpork", () => {
    const store = openStore();
    expect(store.gridInfo()).toEqual(info);
    expect(store.gridCell(3, 3)).toBeNull(); // the black top-left of Quow's map
    const am = store.gridCell(60, 188)!;
    expect(am.pl).toContainEqual({ n: "Ankh-Morpork", d: "centre" });
    expect(am.v).toContainEqual({ n: "the river Ankh", in: ["east"], out: ["west"] });
  });
});

describe("grid navigation", () => {
  let t: TestEngine;
  beforeAll(async () => {
    t = await makeEngine("grid");
  });

  it("welcomes with look and directions instead of place", () => {
    expect(replyText(t.engine.welcome()).split("\n")).toEqual([
      "Welcome, this is a map of Discworld.",
      "Type a command and press Enter. Type repeat to hear the last answer again.",
      "Type help for commands.",
      "Type world, for an overview of the Disc.",
      "Type look, to hear where you are, starting over Ankh-Morpork.",
      "Type a direction, such as north, to move across the map.",
    ]);
  });

  it("starts over Ankh-Morpork and describes it", async () => {
    const lines = (await t.say("look")).split("\n");
    expect(lines[0]).toMatch(/^Ankh-Morpork is here\. The biggest city on the Disc: /);
    expect(lines).toContain("River: the river Ankh flows in from the east and out to the west.");
    const roads = lines.find((l) => l.startsWith("Roads: "))!;
    expect(roads).toContain("east towards Sto-Lat");
    expect(roads).not.toMatch(/miles/);
    // Every road says where it goes: no bare direction such as "; southwest;".
    expect(roads).toBe("Roads: northeast and east towards Sto Kerrig; east towards Sto-Lat; southeast towards Nowhere; southwest towards Chirm; northwest towards Beach Hut.");
    expect(lines[0]).toContain("It is surrounded by a city wall with gates on every side");
    expect(lines.at(-1)).toBe("Row 188 of 251, column 60 of 292.");
    expect(await t.say("where")).toBe(await t.say("l"));
  });

  it("moves one square at a time, by full or short direction", async () => {
    await t.say("east");
    const stoLat = (await t.say("e")).split("\n");
    expect(stoLat[0]).toMatch(/^Sto-Lat is here\. The nearest town to Ankh-Morpork/);
    expect(stoLat.at(-1)).toBe("Row 188 of 251, column 62 of 292.");
    await t.say("w");
    expect((await t.say("West.")).split("\n")[0]).toMatch(/^Ankh-Morpork is here\./);
    expect(t.engine.gridCell).toEqual({ col: 60, row: 188 });
  });

  it("stays put at the edge of the map and says which edge", async () => {
    for (let i = 0; i < 59; i++) await t.say("w");
    const edge = (await t.say("w")).split("\n");
    expect(edge).toEqual([
      "You can't go further west: this is the west edge of the map.",
      "Row 188 of 251, column 1 of 292.",
    ]);
    expect((await t.say("look")).split("\n").slice(-2)).toEqual([
      "This is the west edge of the map.",
      "Row 188 of 251, column 1 of 292.",
    ]);
    for (let i = 0; i < 59; i++) await t.say("e");
    expect(t.engine.gridCell).toEqual({ col: 60, row: 188 });
  });

  it("moves several squares at once, saying how far, and stops at the edge", async () => {
    const two = (await t.say("e 2")).split("\n");
    expect(two[0]).toBe("You move 2 squares east.");
    expect(two[1]).toMatch(/^Sto-Lat is here\./);
    expect(two.at(-1)).toBe("Row 188 of 251, column 62 of 292.");
    expect((await t.say("West two.")).split("\n")[0]).toBe("You move 2 squares west.");
    expect(t.engine.gridCell).toEqual({ col: 60, row: 188 });
    const far = (await t.say("west 100")).split("\n");
    expect(far[0]).toBe("You move 59 of 100 squares west, to the edge of the map.");
    expect(far.slice(-2)).toEqual(["This is the west edge of the map.", "Row 188 of 251, column 1 of 292."]);
    expect(await t.say("w 3")).toBe("You can't go further west: this is the west edge of the map.\nRow 188 of 251, column 1 of 292.");
    await t.say("e 59");
    expect(t.engine.gridCell).toEqual({ col: 60, row: 188 });
    for (const bad of ["e 0", "e 301", "e lots"]) {
      expect(await t.say(bad), bad).toMatch(/^Type a direction and a number of squares from 1 to 300, for example east 5\./);
    }
    expect(t.engine.gridCell).toEqual({ col: 60, row: 188 });
  });

  it("goes straight to a row and column, and go with a direction moves", async () => {
    const lines = (await t.say("go 100 200")).split("\n");
    expect(lines[0]).toBe("You go to row 100, column 200.");
    expect(lines.at(-1)).toBe("Row 100 of 251, column 200 of 292.");
    expect((await t.say("go row 188 column 62")).split("\n")[1]).toMatch(/^Sto-Lat is here\./);
    expect((await t.say("Go column 60 row 188.")).split("\n")[1]).toMatch(/^Ankh-Morpork is here\./);
    expect((await t.say("jump to 3 3")).split("\n").slice(1)).toEqual(["Unknown.", "Row 3 of 251, column 3 of 292."]);
    expect(await t.say("go 252 1")).toBe(
      "There is no row 252, column 1. Type go, a row and a column, for example go 188 60. Rows go from 1 to 251 and columns from 1 to 292.",
    );
    expect(await t.say("go somewhere")).toMatch(/^Type go, a row and a column, for example go 188 60\./);
    expect(t.engine.gridCell).toEqual({ col: 3, row: 3 });
    await t.say("go 188 60");
    expect((await t.say("go east 2")).split("\n")[0]).toBe("You move 2 squares east.");
    expect((await t.say("go west")).split("\n").at(-1)).toBe("Row 188 of 251, column 61 of 292.");
    await t.say("w");
    expect(t.engine.gridCell).toEqual({ col: 60, row: 188 });
  });

  it("goes home to the starting square from anywhere", async () => {
    await t.say("go 3 3");
    const lines = (await t.say("home")).split("\n");
    expect(lines[0]).toBe("You go back to the start.");
    expect(lines[1]).toMatch(/^Ankh-Morpork is here\./);
    expect(lines.at(-1)).toBe("Row 188 of 251, column 60 of 292.");
    await t.say("e 4");
    expect((await t.say("Go home.")).split("\n")[0]).toBe("You go back to the start.");
    expect(t.engine.gridCell).toEqual({ col: 60, row: 188 });
    expect(await t.say("help home")).toContain("Home: Go back to the starting square, over Ankh-Morpork.");
  });

  it("hides the room commands", async () => {
    for (const c of ["place drum", "exits", "back", "describe", "direction ephebe", "regions", "page size 5", "3"]) {
      expect(await t.say(c), c).toMatch(/^I don't know the command /);
    }
    expect(await t.say("help place")).toBe("There is no help for place. Type help for the list of commands.");
  });

  it("lists only grid commands in help and settings", async () => {
    const help = await t.say("help");
    expect(help).toContain("a direction: Move across the map of the Disc, one square or several.");
    expect(help).toContain("look: Describe the square you are on.");
    const lines = help.split("\n");
    for (const hidden of ["place:", "exits:", "regions:", "direction:", "page size:", "back:", "describe:"]) {
      expect(lines.some((l) => l.startsWith(hidden)), hidden).toBe(false);
    }
    expect(await t.say("settings")).toBe("Built-in voice off. Voice rate 1. Voice default. Echo off. Map off.");
    expect(await t.say("help north")).toContain("The map of the Disc is divided into squares 20 miles across.");
  });
});

describe("town and city descriptions", () => {
  it("are all for places on the grid, so none is silently unused", async () => {
    const { PLACE_DESCRIPTIONS } = await import("../../src/content/places");
    const store = openStore();
    const g = store.gridInfo()!;
    const names = new Set<string>();
    for (let row = 1; row <= g.rows; row++) {
      for (let col = 1; col <= g.cols; col++) for (const p of store.gridCell(col, row)?.pl ?? []) names.add(p.n);
    }
    for (const name of Object.keys(PLACE_DESCRIPTIONS)) expect(names.has(name), name).toBe(true);
  });
});

describe("map picture command", () => {
  it("turns the picture on and off, remembers it, and gives the page the current square", async () => {
    const t = await makeEngine("grid");
    expect(await t.say("map")).toBe("The map picture is off. Type map on to show it.");
    expect(await t.say("map on")).toBe("Map on. A picture of the map around your square is shown above the answers.");
    expect(t.settings.showMap).toBe(true);
    await t.say("e");
    expect(t.engine.gridView).toMatchObject({ col: 61, row: 188, info: { cell: 20, originX: -15, originY: -15 } });
    expect(await t.say("settings")).toContain("Map on.");
    expect(await t.say("map off")).toBe("Map off.");
    expect(t.settings.showMap).toBe(false);
  });

  it("is not a command in room mode", async () => {
    const t = await makeEngine("rooms");
    expect(await t.say("map on")).toMatch(/^I don't know the command map on/);
    expect(t.engine.gridView).toBeNull();
  });
});

