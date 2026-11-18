import { beforeEach, describe, expect, it } from "vitest";
import { replyText } from "../../src/commands/engine";
import { ROOMS, makeEngine, openStore, type TestEngine } from "./helpers";

let t: TestEngine;
beforeEach(async () => {
  t = await makeEngine();
});

async function goTo(hash: string): Promise<void> {
  const r = await t.engine.openRoomByHash(hash);
  expect(r).not.toBeNull();
}

/** Open a room and return what is printed on arrival. */
async function arrive(hash: string): Promise<string> {
  const r = await t.engine.openRoomByHash(hash);
  expect(r).not.toBeNull();
  return replyText(r!);
}

describe("data build", () => {
  it("kept every room and exit", () => {
    const store = openStore();
    expect(store.maps().reduce((n, m) => n + m.roomCount, 0)).toBe(18763);
    expect(store.exits(store.roomByHash(ROOMS.drumWest)!.id)).toHaveLength(3);
  });

  it("resolves every landmark and alias to a room", () => {
    const store = openStore();
    for (const lm of store.landmarks()) expect(store.roomById(lm.room), lm.name).not.toBeNull();
    for (const a of store.aliases()) expect(store.roomById(a.room), a.alias).not.toBeNull();
  });
});

describe("rooms", () => {
  it("prints title and type, then where the room is, and the exits line always last", async () => {
    const lines = (await arrive(ROOMS.drumWest)).split("\n");
    expect(lines.slice(0, 3)).toEqual([
      "western part of the Mended Drum.",
      "Inside.",
      "Ankh-Morpork Buildings. Part of Ankh-Morpork, south of centre.",
    ]);
    expect(lines[lines.length - 1]).toBe("There are three obvious exits: north, east and southeast.");
    expect(lines.filter((l) => l.includes("obvious exit"))).toHaveLength(1);
  });

  it("describes a building: its city and nearby streets, with no list of nearby shops (Quow's describe)", async () => {
    expect((await arrive(ROOMS.drumBar)).split("\n")).toEqual([
      "bar of the Mended Drum.",
      "Inside.",
      "Ankh-Morpork Buildings. Part of Ankh-Morpork, south of centre.",
      "There is a shop here.",
      "Streets nearby: Short Street, 2 rooms south; Filigree Street, 3 rooms southeast; Minger Way, 4 rooms southeast.",
      "There are four obvious exits: north, south, west and up.",
    ]);
  });

  it("names the street you are on and leaves it out of the nearby list", async () => {
    await goTo(ROOMS.shortStreet);
    const text = await t.say("n");
    expect(text).toContain("entrance to the Mended Drum");
    const street = (await t.say("back")).split("\n");
    expect(street[2]).toBe("Ankh-Morpork, south of centre. On Short Street.");
    expect(street[3]).toMatch(/^Streets nearby: Filigree Street, next door, through the east exit; /);
    expect(street[3]).not.toContain("Short Street");
    expect(street.join("\n")).not.toContain("Shops nearby");
    expect(street[street.length - 1]).toBe("There are four obvious exits: north, east, south and west.");
  });

  it("look prints only the title and the exits", async () => {
    await goTo(ROOMS.drumBar);
    expect((await t.say("look")).split("\n")).toEqual([
      "bar of the Mended Drum.",
      "There are four obvious exits: north, south, west and up.",
    ]);
    expect(await t.say("l")).toBe(await t.say("look"));
  });

  it("describe prints the room type, where it is and what is nearby, without title or exits", async () => {
    await goTo(ROOMS.drumBar);
    const describe = await t.say("describe");
    expect(describe.split("\n")).toEqual([
      "Inside.",
      "Ankh-Morpork Buildings. Part of Ankh-Morpork, south of centre.",
      "There is a shop here.",
      "Streets nearby: Short Street, 2 rooms south; Filigree Street, 3 rooms southeast; Minger Way, 4 rooms southeast.",
    ]);
    expect(await t.say("where")).toBe(describe);
    expect(await t.say("Where am I?")).toBe(describe);
    expect(await t.say("here")).toBe(describe);
  });

  it("on the Disc map, names the road and the nearest landmark", async () => {
    const road = await arrive("a570dc4d600f32c4c56bb58225ebe952f0252038"); // Eritian Desert road
    expect(road.split("\n")[2]).toMatch(
      /^On the Disc map\. On Eritian Desert road\. The nearest named place is .+, .+ to the \w+, about \d+ miles\.$/,
    );
  });

  it("a town inside a region names both", async () => {
    expect((await arrive(ROOMS.stoLat)).split("\n")[2]).toMatch(/^Sto-Lat, .+\. Part of Sto Plains Region, .+\./);
  });

  it("has no peek, npcs or shop commands", async () => {
    await goTo(ROOMS.drumBar);
    for (const c of ["peek n", "npcs", "shop"]) expect(await t.say(c)).toMatch(/^I don't know the command /);
  });

  it("walks through exits and back", async () => {
    await goTo(ROOMS.drumWest);
    expect(await t.say("e")).toContain("bar of the Mended Drum");
    expect(await t.say("back")).toContain("western part of the Mended Drum");
    expect(await t.say("North.")).toContain("outside the Drum's back door");
    expect(await t.say("Back.")).toContain("western part of the Mended Drum");
    expect(await t.say("go north")).toBe(
      "I don't know the command go north. Did you mean north? Type help for the list of commands.",
    );
    expect(await t.say("go back")).toContain("Did you mean back?");
  });

  it("explains a missing exit and lists the real ones", async () => {
    await goTo(ROOMS.drumWest);
    expect(await t.say("w")).toBe("There is no west exit here. Exits here: north, east and southeast.");
  });

  it("lists exits with destinations", async () => {
    await goTo(ROOMS.drumWest);
    expect(await t.say("exits")).toBe(
      "3 exits.\nnorth: outside the Drum's back door.\neast: bar of the Mended Drum.\nsoutheast: entrance to the Mended Drum.",
    );
  });
});

describe("place search (Quow semantics)", () => {
  it("lists all 15 drum rooms in Quow's order, with the shortcut as result 16", async () => {
    const text = await t.say("place drum");
    expect(text.split("\n")[0]).toBe("15 rooms match drum. Result 16 is the place shortcut for The Drum.");
    // Same order and numbers as the game's "mm place drum": Quow sorts "AM Buildings" before "Ankh-Morpork".
    expect(text).toContain("1: Ankh-Morpork Buildings, back wall of the Mended Drum.");
    expect(text).toContain("2: Ankh-Morpork Buildings, bar of the Mended Drum.");
    expect(text).toContain("8: Ankh-Morpork Buildings, outside the Drum's back door.");
    expect(text).toContain("14: Ankh-Morpork Buildings, western part of the Mended Drum.");
    expect(text).toContain("15: Ankh-Morpork, north end of Short Street outside the Mended Drum.");
    expect(text).toContain("16: place shortcut for The Drum: Ankh-Morpork, north end of Short Street outside the Mended Drum.");
    expect(text).not.toContain("Page 1");
    // Listing does not move you; choosing a number does.
    expect(await t.say("look")).toContain("You are not in a room yet");
    expect(await t.say("2")).toContain("bar of the Mended Drum");
  });

  it("pages long lists and goes to a numbered result", async () => {
    await t.say("page size 10");
    const text = await t.say("mm place mended drum");
    expect(text).toMatch(/^\d+ rooms match mended drum\. Page 1 of 2/);
    expect(text).toContain("2: Ankh-Morpork Buildings, bar of the Mended Drum.");
    expect(await t.say("more")).toContain("Page 2 of 2");
    expect(await t.say("more")).toContain("That was the last page");
    expect(await t.say("2")).toContain("bar of the Mended Drum");
    expect(await t.say("info 1")).toMatch(/^I don't know the command info/);
  });

  it("lists a single match instead of going there", async () => {
    const text = await t.say("place outside the drum's back door");
    expect(text).toBe(
      "1 room matches outside the drum's back door.\n1: Ankh-Morpork Buildings, outside the Drum's back door.\nType 1 to go there.",
    );
  });

  it("filters by area, including the region group", async () => {
    const text = await t.say("place bar {ephebe}");
    expect(text).toContain("in Ephebe");
    expect(text).not.toContain("Ankh-Morpork");
  });

  it("offers the ephebe shortcut up front, even when it is on the last page", async () => {
    const text = await t.say("place ephebe");
    expect(text).toMatch(/^122 rooms match ephebe\. Result 123 is the place shortcut for Ephebe\. Page 1 of 5/);
    const room = await t.say("123");
    expect(room).toContain("Impartiality Avenue");
    expect(room).toContain("\nEphebe, ");
  });

  it("accepts 2-letter shortcuts such as uu", async () => {
    const text = await t.say("place uu");
    expect(text).not.toContain("No room titles");
    expect(text).toContain("Result 1 is the place shortcut for Unseen University, Ankh-Morpork.");
    expect(text).toContain("1: place shortcut for Unseen University, Ankh-Morpork: Unseen University, the centre of the Great Hall.");
  });

  it("rejects short searches and unknown areas", async () => {
    expect(await t.say("place dr")).toBe("Type at least 3 letters to search, for example place drum.");
    expect(await t.say("place bar {nowhereland}")).toContain("I don't know the area nowhereland");
  });

  it("reports out-of-range result numbers", async () => {
    await t.say("place mended drum");
    expect(await t.say("99")).toMatch(/There is no result 99\. There are \d+ results\. Type a number from 1 to \d+\./);
  });
});

describe("direction", () => {
  it("next door", async () => {
    await goTo(ROOMS.drumWest);
    expect(await t.say("direction bar of the mended drum")).toBe(
      "The nearest room matching bar of the mended drum, bar of the Mended Drum, is right next door, through the east exit.",
    );
  });

  it("Sto-Lat is southeast-ish, 56 rooms", async () => {
    await goTo(ROOMS.drumWest);
    const text = await t.say("direction sto-lat");
    expect(text).toMatch(/^Sto-Lat is to the (east|southeast), \d+ rooms away\./);
  });

  it("Ephebe Gate is 121 rooms southwest", async () => {
    await goTo(ROOMS.drumWest);
    expect(await t.say("direction ephebe gate")).toContain("is to the southwest, 121 rooms away.");
  });

  it("finds the nearest matching room", async () => {
    await goTo(ROOMS.shortStreet);
    expect(await t.say("dir toilets")).toContain("The nearest room matching toilets, toilets of the Mended Drum,");
  });

  it("gives a Disc-map heading when no walking route exists", async () => {
    await goTo(ROOMS.drumWest);
    const text = await t.say("direction bp");
    expect(text).toContain("No walking route is known from here to Bes Pelargic");
    expect(text).toContain("to the northeast");
  });

  it("works with result numbers", async () => {
    await goTo(ROOMS.drumWest);
    await t.say("place mended drum");
    await t.say("place toilets of the mended");
    expect(await t.say("results")).toContain("1:");
  });
});

describe("echo", () => {
  it("is off by default, and when on starts each answer with what was typed", async () => {
    expect(t.settings.echo).toBe(false);
    expect(await t.say("place drum")).toMatch(/^15 rooms match drum\./);
    expect(await t.say("echo")).toContain("Echo is off.");
    expect(await t.say("echo on")).toBe("You typed: echo on.\nEcho on. Each answer will start with what you typed.");
    expect(t.settings.echo).toBe(true);
    // Shows the command as understood: lower case, trailing full stop dropped (as dictated).
    expect(await t.say("Place Frum.")).toBe("You typed: place frum.\nNo rooms match frum. Try fewer letters or a different word.");
    expect(await t.say("settings")).toContain("Echo on.");
    // repeat replays the earlier answer, not a second echo of it.
    const again = await t.say("repeat");
    expect(again.split("\n")[0]).toBe("You typed: repeat.");
    expect(again.match(/You typed:/g)).toHaveLength(1);
    expect(await t.say("echo off")).toBe("Echo off.");
    expect(await t.say("look")).not.toContain("You typed");
  });
});

describe("help", () => {
  it("has general help, topics, per-command help and the command list", async () => {
    expect(await t.say("help")).not.toContain("This is a text map");
    expect(replyText(t.engine.welcome()).split("\n")).toEqual([
      "Welcome, this is a text map of Discworld MUD.",
      "The built-in voice is on. Disable it by typing voice off. Type help voice for more voice commands.",
      "Type a command and press Enter. Type repeat to hear the last answer again.",
      "Type help for commands, world for an overview of the Disc, or place followed by a name to find somewhere, for example: place drum.",
    ]);
    expect(await t.say("help topics")).toContain("There is no help for topics.");
    const place = await t.say("help mm place");
    expect(place).toContain("Place: Find rooms by name");
    expect(place).toContain("Type: place <part of a room name> {area}.");
    expect(await t.say("help north")).toContain("An exit name: Walk through an exit");
    expect(await t.say("help direction")).toContain("Direction: Hear roughly which way a place is");
    const help = (await t.say("help")).split("\n");
    expect(help.slice(0, 3)).toEqual([
      "Type a command and press Enter. Type repeat to hear the last answer again.",
      "Type help and a command name for details, for example help place.",
      "Orientation:",
    ]);
    for (const gone of ["Help:", "Topics:", "Keys:"]) expect(help).not.toContain(gone);
    expect(help.join("\n")).not.toMatch(/^(info|keys): /m);
    expect(await t.say("help keys")).toBe("There is no help for keys. Type help for the list of commands.");
    expect(await t.say("help info")).toBe("There is no help for info. Type help for the list of commands.");
    expect(help.at(-1)).toBe("All of this help is also written out as a normal page, help.html, next to this page's address.");
    expect(help.join("\n")).not.toContain("Type world for an overview");
    expect(await t.say("commands")).toContain("I don't know the command commands. Did you mean help?");
    expect(await t.say("topics")).toContain("Did you mean help?");
    expect((await t.say("help voice")).split("\n")).toEqual([
      "Type voice on to have answers read aloud by the browser, and voice off to stop. Or, press Escape to turn the voice on or off.",
      "Type stop to stop the current speech.",
      "Voice rate followed by a number sets the speed, from 0.5 to 2. 1 is normal.",
      "Voice list names the voices your device has. Voice followed by a number picks one.",
      "For example, voice on: Voice on.",
      "For example, voice rate 1.5: Voice rate 1.5.",
      "See also: help settings.",
      "Your choices are remembered in this browser.",
    ]);
    expect(await t.say("help xyzzy")).toContain("There is no help for xyzzy");
  });

  it("suggests corrections", async () => {
    await goTo(ROOMS.drumWest);
    expect(await t.say("nrth")).toBe(
      "I don't know the command nrth. Did you mean north? Type help for the list of commands.",
    );
  });
});

describe("settings and speech", () => {
  it("changes voice and page size", async () => {
    expect(await t.say("voice on")).toContain("Voice on.");
    expect(t.settings.voice.enabled).toBe(true);
    expect(await t.say("voice rate 1.5")).toBe("Voice rate 1.5.");
    expect(await t.say("voice list")).toContain("1: Alpha.");
    expect(await t.say("voice 2")).toBe("Voice set to Beta.");
    expect(await t.say("page size 5")).toBe("Search results will be read 5 at a time.");
    expect(await t.say("settings")).toBe("Built-in voice on. Voice rate 1.5. Voice Beta. Page size 5. Echo off.");
    await t.say("stop");
    expect(t.stopped).toBe(1);
  });

  it("repeats the last answer", async () => {
    await goTo(ROOMS.drumWest);
    const look = await t.say("look");
    expect(await t.say("repeat")).toBe(look);
  });
});
