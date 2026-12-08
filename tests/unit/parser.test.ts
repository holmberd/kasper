import { describe, expect, it } from "vitest";
import { exitOptions, normalize, parse, suggest } from "../../src/commands/parser";
import { COMMANDS, commandsFor, findCommandForHelp, type CommandDef } from "../../src/commands/registry";

const drumWest = exitOptions([{ exit: "se" }, { exit: "e" }, { exit: "n" }]);
const market = exitOptions([{ exit: "n" }, { exit: "enter stall" }, { exit: "entrance" }, { exit: "journey w" }, { exit: "stairs" }]);

describe("normalize", () => {
  it("handles dictation: capitals, trailing punctuation, extra spaces", () => {
    expect(normalize("  Go   North. ")).toBe("go north");
    expect(normalize("Where am I?")).toBe("where am i");
    expect(normalize("?")).toBe("?");
  });
});

describe("parse", () => {
  it("recognises exits by short form, full name and raw name", () => {
    expect(parse("n", drumWest)).toMatchObject({ type: "exit", exit: { raw: "n" } });
    expect(parse("north", drumWest)).toMatchObject({ type: "exit", exit: { raw: "n" } });
    expect(parse("Southeast.", drumWest)).toMatchObject({ type: "exit", exit: { raw: "se" } });
    expect(parse("journey w", market)).toMatchObject({ type: "exit", exit: { raw: "journey w" } });
    expect(parse("journey west", market)).toMatchObject({ type: "exit", exit: { raw: "journey w" } });
  });

  it("accepts unique prefixes of long exit names, and lists ambiguous ones", () => {
    expect(parse("sta", market)).toMatchObject({ type: "exit", exit: { raw: "stairs" } });
    const amb = parse("ent", market);
    expect(amb.type).toBe("ambiguousExit");
    if (amb.type === "ambiguousExit") expect(amb.candidates.map((c) => c.raw)).toEqual(["enter stall", "entrance"]);
  });

  it("never treats a compass word as a prefix", () => {
    expect(parse("s", market)).toEqual({ type: "noSuchExit", input: "s" });
    expect(parse("west", drumWest)).toEqual({ type: "noSuchExit", input: "west" });
  });

  it("reads numbers, including dictated ones", () => {
    expect(parse("3", drumWest)).toEqual({ type: "result", n: 3 });
    expect(parse("Two.", drumWest)).toEqual({ type: "result", n: 2 });
    expect(parse("number 4", drumWest)).toEqual({ type: "result", n: 4 });
  });

  it("parses commands and aliases with arguments", () => {
    expect(parse("place drum", drumWest)).toEqual({ type: "command", id: "place", args: "drum" });
    expect(parse("mm place drum", drumWest)).toEqual({ type: "command", id: "place", args: "drum" });
    expect(parse("minimap place drum {am}", drumWest)).toEqual({ type: "command", id: "place", args: "drum {am}" });
    expect(parse("North.", drumWest)).toMatchObject({ type: "exit", exit: { raw: "n" } });
    expect(parse("go north", drumWest).type).toBe("unknown"); // there is no go command
    expect(parse("l", drumWest)).toEqual({ type: "command", id: "look", args: "" });
    expect(parse("dir 2", drumWest)).toEqual({ type: "command", id: "direction", args: "2" });
    expect(parse("?", drumWest)).toEqual({ type: "command", id: "help", args: "" });
    expect(parse("page size 5", drumWest)).toEqual({ type: "command", id: "pagesize", args: "5" });
  });

  it("keeps priority commands ahead of a room exit with the same name", () => {
    const odd = exitOptions([{ exit: "help" }, { exit: "repeat" }, { exit: "where" }]);
    expect(parse("help", odd)).toEqual({ type: "command", id: "help", args: "" });
    expect(parse("repeat", odd)).toEqual({ type: "command", id: "repeat", args: "" });
    // A normal command loses to an exact exit.
    expect(parse("where", odd)).toMatchObject({ type: "exit", exit: { raw: "where" } });
  });

  it("numbers duplicate exits", () => {
    const dup = exitOptions([{ exit: "w" }, { exit: "w" }, { exit: "e" }]);
    expect(dup.map((o) => o.label)).toEqual(["west 1", "west 2", "east"]);
    expect(parse("w", dup).type).toBe("ambiguousExit");
    expect(parse("west 2", dup)).toMatchObject({ type: "exit", exit: { index: 1 } });
  });

  it("suggests but never runs a correction", () => {
    expect(parse("nrth", drumWest)).toEqual({ type: "unknown", input: "nrth", suggestion: "north" });
    expect(suggest("plce drum", drumWest)).toBe("place drum");
    expect(parse("xyzzy", drumWest)).toMatchObject({ type: "unknown", suggestion: null });
  });
});

describe("registry", () => {
  it("documents every command", () => {
    for (const c of COMMANDS as readonly CommandDef[]) {
      expect(c.summary, c.id).toBeTruthy();
      expect(c.details.length, c.id).toBeGreaterThan(0);
      expect(c.examples.length, c.id).toBeGreaterThan(0);
      expect(c.syntax, c.id).toBeTruthy();
    }
  });

  it("has unique command names within each mode", () => {
    for (const mode of ["rooms", "grid"] as const) {
      const names = commandsFor(mode).flatMap((c) => c.names);
      expect(new Set(names).size, mode).toBe(names.length);
    }
  });

  it("finds help by alias", () => {
    expect(findCommandForHelp("mm place")?.id).toBe("place");
    expect(findCommandForHelp("find")?.id).toBe("place");
    expect(findCommandForHelp("dir")?.id).toBe("direction");
  });

  it("in room mode uses no single-letter names except l and ?, since n s e w u d are exits", () => {
    const short = commandsFor("rooms").flatMap((c) => c.names).filter((n) => n.length === 1);
    expect(short.sort()).toEqual(["?", "l"]);
  });

  it("in grid mode the compass letters move, and room commands are hidden", () => {
    const short = commandsFor("grid").flatMap((c) => c.names).filter((n) => n.length === 1);
    expect(short.sort()).toEqual(["?", "e", "l", "n", "s", "w"]);
    expect(parse("ne", [], "grid")).toEqual({ type: "command", id: "step", args: "" });
    expect(parse("look", [], "grid")).toEqual({ type: "command", id: "survey", args: "" });
    expect(parse("place drum", [], "grid")).toMatchObject({ type: "unknown" });
    expect(parse("3", [], "grid")).toMatchObject({ type: "unknown" });
    expect(suggest("go north", [], "grid")).toBe("north");
  });
});
