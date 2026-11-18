import { describe, expect, it } from "vitest";
import { compass, exitVector, headingForPath, summarisePath } from "../../src/describe/bearing";
import { expandExit, joinAnd, numberWord, parseNumberWords } from "../../src/describe/directions";
import { mapPosition, sameStreet, streetNames } from "../../src/describe/location";
import { exitsLine, roomBlock, typeLine } from "../../src/describe/room";
import type { MapInfo } from "../../src/data/types";

describe("exit names", () => {
  it("expands compass abbreviations, also inside longer exits", () => {
    expect(expandExit("se")).toBe("southeast");
    expect(expandExit("u")).toBe("up");
    expect(expandExit("journey w")).toBe("journey west");
    expect(expandExit("walk ne")).toBe("walk northeast");
    expect(expandExit("enter stall")).toBe("enter stall");
    expect(expandExit("out")).toBe("out");
  });

  it("writes numbers and lists like the game", () => {
    expect(numberWord(3)).toBe("three");
    expect(numberWord(10)).toBe("ten");
    expect(numberWord(21)).toBe("twenty-one");
    expect(joinAnd(["a"])).toBe("a");
    expect(joinAnd(["a", "b"])).toBe("a and b");
    expect(joinAnd(["a", "b", "c"])).toBe("a, b and c");
  });

  it("reads dictated number words", () => {
    expect(parseNumberWords("two")).toBe(2);
    expect(parseNumberWords("twenty one")).toBe(21);
    expect(parseNumberWords("twenty-one")).toBe(21);
    expect(parseNumberWords("12")).toBe(12);
    expect(parseNumberWords("north")).toBeNull();
  });
});

describe("room block (game format)", () => {
  it("prints the Mended Drum example exactly", () => {
    const block = roomBlock(
      { short: "western part of the Mended Drum", type: "inside" },
      [{ exit: "se" }, { exit: "e" }, { exit: "n" }],
    );
    expect(block).toEqual([
      "western part of the Mended Drum.",
      "Inside.",
      "There are three obvious exits: southeast, east and north.",
    ]);
  });

  it("handles no exits, one exit and many exits", () => {
    expect(exitsLine([])).toBe("There are no obvious exits.");
    expect(exitsLine([{ exit: "n" }])).toBe("There is one obvious exit: north.");
    expect(exitsLine([{ exit: "journey w" }, { exit: "enter stall" }])).toBe(
      "There are two obvious exits: journey west and enter stall.",
    );
  });

  it("lists duplicate exit names once, as the game would", () => {
    expect(exitsLine([{ exit: "w" }, { exit: "w" }, { exit: "e" }])).toBe("There are two obvious exits: west and east.");
  });

  it("prints the room type, and leaves it out when unknown", () => {
    expect(typeLine("outside")).toBe("Outside.");
    expect(typeLine("underwater")).toBe("Underwater.");
    expect(typeLine("unknown")).toBeNull();
    expect(typeLine("0")).toBeNull();
    expect(typeLine("")).toBeNull();
    // Titles get a full stop, but not a second one, and stray spaces are trimmed.
    expect(roomBlock({ short: " a room!", type: "" }, [])[0]).toBe("a room!");
    expect(roomBlock({ short: "Mr. Jones's shop.", type: "" }, [])[0]).toBe("Mr. Jones's shop.");
    expect(roomBlock({ short: "unknown location", type: "unknown" }, [])).toEqual([
      "unknown location.",
      "There are no obvious exits.",
    ]);
  });
});

describe("compass maths", () => {
  it("covers all 8 sectors (y grows south)", () => {
    expect(compass(0, -1)).toBe("north");
    expect(compass(1, -1)).toBe("northeast");
    expect(compass(1, 0)).toBe("east");
    expect(compass(1, 1)).toBe("southeast");
    expect(compass(0, 1)).toBe("south");
    expect(compass(-1, 1)).toBe("southwest");
    expect(compass(-1, 0)).toBe("west");
    expect(compass(-1, -1)).toBe("northwest");
    expect(compass(0, 0)).toBeNull();
  });

  it("turns exits into vectors", () => {
    expect(exitVector("journey w")).toEqual([-1, 0]);
    expect(exitVector("ne")).toEqual([1, -1]);
    expect(exitVector("up")).toEqual([0, 0]);
    expect(exitVector("enter stall")).toEqual([0, 0]);
  });

  it("finds no heading for walks that are mostly up or down", () => {
    const s = summarisePath(["u", "u", "u", "u", "n"]);
    expect(s.climb).toBe(4);
    expect(headingForPath(s, 5)).toBe("north");
    expect(headingForPath(summarisePath(["u", "u", "u", "u"]), 4)).toBeNull();
  });
});

describe("location (Quow's describe)", () => {
  it("finds street names in room titles", () => {
    expect(streetNames("north end of Short Street outside the Mended Drum")).toEqual(["Short Street"]);
    expect(streetNames("junction of Filigree Street and Baker Street")).toEqual(["Filigree Street", "Baker Street"]);
    expect(streetNames("Kings road")).toEqual(["Kings road"]);
    expect(streetNames("western edge of Sator Square")).toEqual(["Sator Square"]);
    expect(streetNames("a doorway by the fireplace")).toEqual([]);
    expect(streetNames("a narrow street")).toEqual([]);
  });

  it("treats a longer name containing a shorter one as the same street", () => {
    expect(sameStreet("Harbour Market", "Ephebian Harbour Market")).toBe(true);
    expect(sameStreet("Short Street", "Filigree Street")).toBe(false);
    expect(sameStreet("Lancre Square", "Lancre Town square")).toBe(false);
  });

  const city = { geographic: 1, spacingX: 14, spacingY: 14, imageW: 1400, imageH: 1400 } as MapInfo; // 100 rooms across
  const town = { geographic: 1, spacingX: 14, spacingY: 14, imageW: 280, imageH: 280 } as MapInfo; // 20 rooms across

  it("splits city-sized maps into fifths, like Quow", () => {
    expect(mapPosition(city, 700, 700)).toBe("centre");
    expect(mapPosition(city, 700, 900)).toBe("south of centre");
    expect(mapPosition(city, 100, 100)).toBe("far northwest");
    expect(mapPosition(city, 900, 900)).toBe("southeast of centre");
    expect(mapPosition(city, 900, 100)).toBe("far north, east of centre");
  });

  it("splits small maps into thirds", () => {
    expect(mapPosition(town, 140, 140)).toBe("centre");
    expect(mapPosition(town, 20, 20)).toBe("northwest");
    expect(mapPosition(town, 140, 260)).toBe("south");
  });

  it("measures inside a named area, and says nothing for maps that are not to scale", () => {
    const part = { mapId: 1, name: "Lancre", x1: 0, y1: 0, x2: 280, y2: 280 };
    expect(mapPosition(city, 20, 20, part)).toBe("northwest");
    expect(mapPosition({ ...city, geographic: 0 }, 700, 700)).toBeNull();
    expect(mapPosition({ ...city, imageW: 1400 * 10, spacingX: 1, spacingY: 1, imageH: 14000 }, 10, 10)).toBeNull();
  });
});
