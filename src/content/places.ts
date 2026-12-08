/**
 * Brief descriptions of towns and cities, said when you are on their square of the whole-Disc grid.
 * DRAFT for review by a Discworld MUD player. Each comes from one of these sources, noted per entry:
 *   domain: the starturtle.net domain pages (~Am, ~Klatch, ~Ram)
 *   world: the project's world overview text written with the user (src/content/overview.ts)
 *   quow: Quow's map data (its maps and room titles, such as "Il Drim tavern")
 * Keys are the place names the grid uses (Quow's hot zones, scripts/grid/places.json).
 */
export const PLACE_DESCRIPTIONS: Readonly<Record<string, string>> = {
  // domain (~Am): twin cities, bridges, commerce centre for the Sto Plains and the Circle Sea.
  // quow: the city gates on Endless Street, inside the wall; sides from their positions on the city map.
  "Ankh-Morpork":
    "The biggest city on the Disc: really two cities, proud Ankh and pestilential Morpork, joined by many bridges over the river Ankh. It is surrounded by a city wall with gates on every side, among them the Deosil Gate to the north, the Hubwards Gate to the southeast and the Widdershins Gate to the south. It is the centre of trade for the Sto Plains and the Circle Sea.",
  // quow: Sto-Lat's maps are the Academy of Artificers, the Cabbage Warehouse and the Sto-Lat Sewers
  "Sto-Lat": "The nearest town to Ankh-Morpork, on the Sto Plains. It has the Academy of Artificers, a cabbage warehouse and sewers.",
  // world
  Holywood: "A town on the coast of the Sto Plains, where the Circle Sea meets the Rim Ocean.",
  // quow: "Sheepridge village square"
  Sheepridge: "A village on the Sto Plains, with a village square.",
  // quow: "Dinky shop"
  Dinky: "A village on the Sto Plains, with a shop.",
  // quow: "Scrogden bridge"
  Scrogden: "A village on the Sto Plains, at a bridge.",
  // quow: "road on the outskirts of Bleak Prospect"
  "Bleak Prospect": "A village on the eastern Sto Plains.",
  // quow: "village of Hillshire", "store in Hillshire", West Skund road junction
  Hillshire: "A village on the eastern Sto Plains near the Skund Forest, with a store, where the West Skund road meets the Hillshire road.",
  // world
  "Pekan Ford": "A village on the eastern Sto Plains, near the Skund Forest.",
  // world; quow: "the road to Nowhere"
  Nowhere: "A village south of Ankh-Morpork, near the Morpork Mountains, at the end of the road to Nowhere.",
  // domain (~Klatch/djel)
  Djelibeybi:
    "A kingdom on the Circle Sea coast of Klatch, two miles wide and 150 miles long along the river Djel, and almost entirely under water in the flood season. It grows melons, garlic and pyramids.",
  // domain (~Klatch/ephebe)
  Ephebe:
    "A white marble city of about 50,000 people, coiled around a rock overlooking the Circle Sea, with an ancient labyrinth beyond the wall at its peak. It exports ideas, and cabbage.",
  // domain (~Klatch): fishing village southeast of Ephebe; quow: jetty, tavern, general store
  "Il Drim": "A little fishing village southeast of Ephebe, with a jetty, a tavern and a general store.",
  // quow: "just inside the gates of Calh-Nhad", "clearing at the edge of a forest outside Calh-Nhad"
  "Calh-Nhad": "A gated town in the far west of Klatch, at the edge of a forest.",
  // domain (~Ram): Escrow in the deep, dark forests of Uberwald; quow: Escrow Town Hall
  Escrow: "The main town of Uberwald, in its deep, dark forests, with a town hall.",
  // domain (~Ram): "by Ramtops standards" a metropolis; world: market town of Lancre; quow: bridge, Dock Street
  "Ohulan-Cutash": "The market town of Lancre and, by Ramtops standards, a metropolis, with a bridge and docks on the river.",
  // world; quow: Lancre Town, Lancre Castle across Lancre Gorge, the Lancre Hunters
  Lancre:
    "A small kingdom of villages in the western Ramtops: Lancre Town, Lancre Castle across a gorge, and the Lancre Hunters.",
  // quow: Blackglass farmlands, cobbled road, a strange shop
  Blackglass: "A village with farmlands near the Ramtops, with a cobbled road and a strange shop.",
  // world; quow: post office, money changers, Culture Institute, Ninja Guild map
  "Bes Pelargic":
    "The capital of the Agatean Empire, on the west coast of the Counterweight Continent. It has a post office, money changers, a Culture Institute and a Ninja Guild.",
  // world
  "Thursday's Island": "An island far to the north of Bes Pelargic.",
};
