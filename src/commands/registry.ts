/**
 * The single source of truth for every command: names, help text and examples.
 * The parser, `help`, did-you-mean suggestions and help.html are all built from this list.
 * Each id must have a handler in engine.ts (enforced by the type checker).
 *
 * The map runs in one of two modes. "grid" (the default) moves across the whole Disc in 20-mile
 * squares. "rooms" walks Quow's rooms and searches places; it is hidden from players for now but
 * kept, with its database, and still tested.
 */

export type Mode = "grid" | "rooms";

export type Category = "Searching" | "Moving" | "Looking" | "Orientation" | "Speech and settings" | "Help";

export const CATEGORIES: readonly Category[] = [
  "Orientation", "Searching", "Moving", "Looking", "Speech and settings", "Help",
];

export interface Example {
  input: string;
  reply: string;
}

export interface CommandDef {
  id: string;
  /** Words that start this command. First is the main name. Empty for commands with no keyword (numbers, exits). */
  names: string[];
  category: Category;
  syntax: string;
  summary: string;
  details: string[];
  examples: Example[];
  seeAlso: string[];
  /** Always recognised first, even if a room has an exit with the same name. */
  priority?: boolean;
  /** Said after the "See also" line of `help <command>`. */
  footer?: string[];
  /** `help <command>` starts with the details, leaving out the summary, syntax and other names. */
  short?: boolean;
  /** Only available in this mode; commands without a mode work in both. */
  mode?: Mode;
}

export const COMMANDS = [
  // ---------------------------------------------------------------- Searching
  {
    id: "place",
    mode: "rooms",
    names: ["place", "mm place", "minimap place", "mm", "minimap", "find", "search"],
    category: "Searching",
    syntax: "place <part of a room name> {area}",
    summary: "Find rooms by name, then choose one by number.",
    details: [
      "Searches every room title for the words you give, ignoring capital letters. Type at least 3 letters.",
      "You hear how many rooms match, then a numbered list. Type a number to go there.",
      "If your words are also a place shortcut, such as am, uu, drum or ephebe, the shortcut is added as the last result, and you hear its number first.",
      "Add an area in curly brackets to search only there, for example place bar {am}.",
    ],
    examples: [
      { input: "place drum", reply: "15 rooms match drum. Result 16 is the place shortcut for The Drum. Then the list, starting 1: Ankh-Morpork Buildings, back wall of the Mended Drum." },
      { input: "place bar {am}", reply: "Lists the rooms in Ankh-Morpork whose title contains bar." },
      { input: "mm place mended drum", reply: "Lists the rooms of the Mended Drum." },
    ],
    seeAlso: ["select", "more", "results"],
  },
  {
    id: "select",
    mode: "rooms",
    names: [],
    category: "Searching",
    syntax: "<number>",
    summary: "Go to that result from the last search.",
    details: [
      "Type just the number of a search result to go there. Number 3 also works.",
      "The result list stays available, so you can go to another result afterwards.",
    ],
    examples: [{ input: "2", reply: "Goes to result 2 and prints the room." }],
    seeAlso: ["place", "results"],
  },
  {
    id: "more",
    mode: "rooms",
    names: ["more", "next"],
    category: "Searching",
    syntax: "more",
    summary: "Hear the next page of search results.",
    details: ["Search results are read a page at a time. Change the page size with page size."],
    examples: [{ input: "more", reply: "Reads results 11 to 20." }],
    seeAlso: ["previous", "results", "pagesize"],
  },
  {
    id: "previous",
    mode: "rooms",
    names: ["previous", "prev"],
    category: "Searching",
    syntax: "previous",
    summary: "Hear the previous page of search results.",
    details: ["Goes back one page in the current result list."],
    examples: [{ input: "previous", reply: "Reads results 1 to 10 again." }],
    seeAlso: ["more", "results"],
  },
  {
    id: "results",
    mode: "rooms",
    names: ["results", "list"],
    category: "Searching",
    syntax: "results",
    summary: "Hear the current page of search results again.",
    details: ["Useful when you have forgotten the list. You do not need to search again."],
    examples: [{ input: "results", reply: "Reads the current page of results." }],
    seeAlso: ["place", "more"],
  },
  // ---------------------------------------------------------------- Moving
  {
    id: "move",
    mode: "rooms",
    names: [],
    category: "Moving",
    syntax: "<exit>",
    summary: "Walk through an exit by typing its name.",
    details: [
      "Type the exit as the game shows it, or its short form: north or n, southeast or se, up or u, down or d.",
      "Longer exits work too, such as journey west, journey w, enter stall or out.",
      "You can type the start of a long exit name if only one exit starts that way, for example ent for enter stall.",
    ],
    examples: [
      { input: "n", reply: "Walks north and prints the new room." },
      { input: "journey w", reply: "Takes the journey west exit." },
    ],
    seeAlso: ["exits", "back", "look"],
  },
  {
    id: "back",
    mode: "rooms",
    names: ["back", "return"],
    category: "Moving",
    syntax: "back",
    summary: "Return to the room you were in before.",
    details: ["You can go back several times. The browser's Back button does the same."],
    examples: [{ input: "back", reply: "Returns to the previous room and prints it." }],
    seeAlso: ["move", "look"],
  },
  // ---------------------------------------------------------------- Looking
  {
    id: "look",
    mode: "rooms",
    names: ["look", "l"],
    category: "Looking",
    syntax: "look",
    summary: "Print the current room's short description.",
    details: [
      "Prints the room title, then the exits line, as in the game.",
      "Type describe to hear whether the room is inside or outside, where it is and what is nearby.",
    ],
    examples: [
      {
        input: "look",
        reply: "bar of the Mended Drum. There are four obvious exits: north, south, west and up.",
      },
    ],
    seeAlso: ["describe", "exits"],
  },
  {
    id: "describe",
    mode: "rooms",
    names: ["describe", "where", "where am i", "here"],
    category: "Looking",
    syntax: "describe",
    summary: "Describe the current location and what is nearby.",
    details: [
      "First whether the room is inside, outside or underwater.",
      "Then where it is: the map, which part of the map, and for a building, which part of the city it opens onto. On the Disc map, the nearest town or landmark.",
      "Then up to three streets within 10 rooms' walk, nearest first, with how many rooms away and which way. If the room is a shop, it says so.",
      "All of this is also printed when you arrive in a room, between the title and the exits.",
    ],
    examples: [
      {
        input: "describe",
        reply: "Inside. Ankh-Morpork Buildings. Part of Ankh-Morpork, south of centre. There is a shop here. Streets nearby: Short Street, 2 rooms south; and so on.",
      },
    ],
    seeAlso: ["look", "direction"],
  },

  {
    id: "exits",
    mode: "rooms",
    names: ["exits"],
    category: "Looking",
    syntax: "exits",
    summary: "List each exit and the room it leads to.",
    details: [
      "Gives the number of exits first, then each exit with the title of the room beyond it.",
      "Exits that lead onto a different map say so.",
    ],
    examples: [{ input: "exits", reply: "3 exits. southeast: entrance to the Mended Drum. east: bar of the Mended Drum. north: outside the Drum's back door." }],
    seeAlso: ["look", "move"],
  },


  // ---------------------------------------------------------------- Grid
  {
    id: "step",
    mode: "grid",
    names: ["north", "n", "northeast", "ne", "east", "e", "southeast", "se", "south", "s", "southwest", "sw", "west", "w", "northwest", "nw"],
    category: "Moving",
    syntax: "north, northeast, east, southeast, south, southwest, west or northwest, or n, ne, e, se, s, sw, w or nw, optionally followed by a number of squares",
    summary: "Move across the map of the Disc, one square or several.",
    details: [
      "The map of the Disc is divided into squares 20 miles across. You start over Ankh-Morpork.",
      "Each move describes the new square: towns and cities with a brief description, terrain, rivers, roads and the town each leads to, then your position. Row 1 is the north edge and column 1 the west edge.",
      "Parts of the map that have not been mapped are unknown. You can still move across them.",
      "Add a number to move several squares at once, for example east 5 or e 5. You hear only the square you end on. A long move stops at the edge of the map.",
      "At the edge of the map you stay where you are, and hear which edge it is.",
    ],
    examples: [
      { input: "e", reply: "Sto-Lat is here. The nearest town to Ankh-Morpork, on the Sto Plains. ... Terrain: mostly plains. Roads: east towards Sto Kerrig; west towards Ankh-Morpork. Row 188 of 251, column 62 of 292." },
      { input: "nw", reply: "Moves one square northwest and describes it." },
      { input: "w 10", reply: "You move 10 squares west. Then the square you end on." },
    ],
    seeAlso: ["survey", "world"],
  },
  {
    id: "goto",
    mode: "grid",
    names: ["go", "go to", "goto", "jump", "jump to"],
    category: "Moving",
    syntax: "go <row> <column>",
    summary: "Go straight to a square by its row and column.",
    details: [
      "Give the row first, then the column, as in the position line: go 188 60 is row 188, column 60, over Ankh-Morpork.",
      "You can also say which is which: go row 188 column 60, or go column 60 row 188.",
      "Rows count from 1 at the north edge, columns from 1 at the west edge.",
      "Go followed by a direction moves that way instead, for example go north or go east 5.",
    ],
    examples: [
      { input: "go 188 62", reply: "You go to row 188, column 62. Sto-Lat is here. ..." },
      { input: "go row 100 column 200", reply: "You go to row 100, column 200, and hear that square." },
    ],
    seeAlso: ["step", "survey"],
  },
  {
    id: "home",
    mode: "grid",
    names: ["home", "start", "go home"],
    category: "Moving",
    syntax: "home",
    summary: "Go back to the starting square, over Ankh-Morpork.",
    details: ["Takes you straight back to where the map starts: row 188, column 60, over Ankh-Morpork."],
    examples: [{ input: "home", reply: "You go back to the start. Ankh-Morpork is here. ..." }],
    seeAlso: ["goto", "step"],
  },
  {
    id: "survey",
    mode: "grid",
    names: ["look", "l", "where", "where am i", "here"],
    category: "Looking",
    syntax: "look",
    summary: "Describe the square you are on.",
    details: [
      "Towns and cities first, each with a brief description, then terrain and water, then rivers and which way they flow, then roads and the first town each leads to.",
      "Then whether this is an edge of the map, and last your position: row and column, out of the total.",
    ],
    examples: [
      { input: "look", reply: "Ankh-Morpork is here. The biggest city on the Disc: ... Terrain: mostly cabbage fields. River: the river Ankh flows in from the east and out to the west. Roads: ... Row 188 of 251, column 60 of 292." },
    ],
    seeAlso: ["step"],
  },
  {
    id: "map",
    mode: "grid",
    names: ["map"],
    category: "Looking",
    syntax: "map on, or map off",
    summary: "Show or hide a picture of the map around your square.",
    details: [
      "Map on shows Quow's map of the Disc above the answers, with the grid of squares drawn over it and your square outlined in yellow. It follows you as you move.",
      "The picture is for sighted helpers. Everything it shows is also in the answers. It is off by default, and your choice is remembered in this browser.",
    ],
    examples: [
      { input: "map on", reply: "Map on. A picture of the map around your square is shown above the answers." },
      { input: "map off", reply: "Map off." },
    ],
    seeAlso: ["survey", "settings"],
  },
  // ---------------------------------------------------------------- Orientation
  {
    id: "world",
    names: ["world", "overview", "disc"],
    category: "Orientation",
    syntax: "world, or overview <region>",
    summary: "Overview of the Discworld.",
    details: [
      "World gives a short summary of how the lands fit together.",
      "Overview followed by a region gives that part in more detail, for example overview klatch.",
    ],
    examples: [
      { input: "world", reply: "A short summary, then the list of regions you can ask about." },
      { input: "overview ramtops", reply: "The Ramtops in detail." },
    ],
    seeAlso: ["survey", "regions", "look"],
  },
  {
    id: "regions",
    mode: "rooms",
    names: ["regions", "maps"],
    category: "Orientation",
    syntax: "regions",
    summary: "List the region maps.",
    details: ["Lists the main region maps first, then buildings and special areas."],
    examples: [{ input: "regions", reply: "17 main maps: Ankh-Morpork, Bes Pelargic, ..." }],
    seeAlso: ["world", "place"],
  },
  {
    id: "direction",
    mode: "rooms",
    names: ["direction", "dir", "towards", "how far", "howfar", "distance", "way to"],
    category: "Orientation",
    syntax: "direction <result number or place name>",
    summary: "Hear roughly which way a place is, and how many rooms away.",
    details: [
      "Gives the general compass direction, then the number of rooms on the shortest walk.",
      "The place can be a search result number, a place shortcut such as ephebe, or any part of a room name. With a room name you get the nearest matching room.",
      "If no walking route is known, for example across the sea, you hear the direction on the Disc map instead.",
    ],
    examples: [
      { input: "direction ephebe", reply: "Ephebe is to the southwest, 128 rooms away." },
      { input: "dir 2", reply: "Direction and distance to search result 2." },
      { input: "direction bar", reply: "The nearest room matching bar, how far away it is, and which way." },
    ],
    seeAlso: ["look", "place"],
  },
  // ---------------------------------------------------------------- Speech and settings
  {
    id: "repeat",
    names: ["repeat", "again", "say again"],
    category: "Speech and settings",
    syntax: "repeat",
    summary: "Hear the last answer again.",
    details: ["Repeats the last answer without running the command again."],
    examples: [{ input: "repeat", reply: "Repeats the last answer." }],
    seeAlso: ["stop"],
    priority: true,
  },
  {
    id: "stop",
    names: ["stop", "quiet", "hush", "shh"],
    category: "Speech and settings",
    syntax: "stop",
    summary: "Stop the built-in voice speaking. To turn it off, press Escape or type voice off.",
    details: ["Only affects the built-in voice. Your screen reader has its own key to stop speech."],
    examples: [{ input: "stop", reply: "The built-in voice stops." }],
    seeAlso: ["voice"],
    priority: true,
  },
  {
    id: "voice",
    names: ["voice", "speech"],
    category: "Speech and settings",
    syntax: "voice on, voice off, voice rate <0.5 to 2>, voice list, voice <number>",
    summary: "Turn the built-in voice on or off and adjust it.",
    details: [
      "Type voice on to have answers read aloud by the browser, and voice off to stop. Or, press Escape to turn the voice on or off.",
      "Type stop to stop the current speech.",
      "Voice rate followed by a number sets the speed, from 0.5 to 2. 1 is normal.",
      "Voice list names the voices your device has. Voice followed by a number picks one.",
    ],
    examples: [
      { input: "voice on", reply: "Voice on." },
      { input: "voice rate 1.5", reply: "Voice rate 1.5." },
    ],
    seeAlso: ["settings"],
    footer: ["Your choices are remembered in this browser."],
    short: true,
    priority: true,
  },
  {
    id: "pagesize",
    mode: "rooms",
    names: ["page size", "pagesize"],
    category: "Speech and settings",
    syntax: "page size <1 to 50>",
    summary: "Set how many search results are read at a time.",
    details: ["The default is 30."],
    examples: [{ input: "page size 5", reply: "Search results will be read 5 at a time." }],
    seeAlso: ["more", "settings"],
    priority: true,
  },
  {
    id: "echo",
    names: ["echo"],
    category: "Speech and settings",
    syntax: "echo on, or echo off",
    summary: "Echoes each command.",
    details: [
      "With echo on, every answer starts with You typed, then your command, so you can tell what your phone heard when you dictate.",
      "It is off by default, because your screen reader already reads what you type.",
    ],
    examples: [
      { input: "echo on", reply: "Echo on. Each answer will start with what you typed." },
      { input: "place drum, with echo on", reply: "You typed: place drum. 15 rooms match drum. ..." },
    ],
    seeAlso: ["settings", "repeat"],
    priority: true,
  },
  {
    id: "settings",
    names: ["settings", "options"],
    category: "Speech and settings",
    syntax: "settings",
    summary: "Hear all current settings.",
    details: ["Settings are remembered in this browser."],
    examples: [{ input: "settings", reply: "Built-in voice on. Voice rate 1. Voice default. Page size 30. Echo off." }],
    seeAlso: ["voice", "pagesize", "echo", "map"],
    priority: true,
  },
  // ---------------------------------------------------------------- Help
  {
    id: "help",
    names: ["help", "?"],
    category: "Help",
    syntax: "help, or help <command>",
    summary: "How to use the map and the list of commands, or details about one command.",
    details: [
      "Help on its own explains how to use the map, lists every command with a one-line summary, grouped: orientation, searching, moving, looking, and speech and settings.",
      "Help followed by a command, such as help place, explains that command.",
    ],
    examples: [
      { input: "help", reply: "How to use the map, then every command, by group." },
      { input: "help place", reply: "Everything about the place command." },
    ],
    seeAlso: ["survey", "step", "look", "direction"],
    priority: true,
  },
] as const satisfies readonly CommandDef[];

export type CommandId = (typeof COMMANDS)[number]["id"];

export function commandById(id: string): CommandDef | undefined {
  return (COMMANDS as readonly CommandDef[]).find((c) => c.id === id);
}

/** The commands a player can use in this mode. */
export function commandsFor(mode: Mode): readonly CommandDef[] {
  return (COMMANDS as readonly CommandDef[]).filter((c) => !c.mode || c.mode === mode);
}

/** Find the command a help request refers to: by name, alias or id ("help mm place", "help find"). */
export function findCommandForHelp(text: string, mode: Mode = "rooms"): CommandDef | undefined {
  const t = text.trim().toLowerCase();
  return commandsFor(mode).find((c) => c.id === t || c.names.includes(t));
}
