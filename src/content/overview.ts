/**
 * World overview. DRAFT, written from Quow's whole-Disc terrain map and reports/bearings.txt.
 * Needs review for accuracy by a Discworld MUD player.
 * Directions are as on the map: north is up. Distances are approximate, about a mile per world-map room.
 */

export interface OverviewSection {
  id: string;
  title: string;
  /** Words that open this section with `overview <word>`. */
  keywords: string[];
  paragraphs: string[];
}

/** What `world` says (and world.html shows): a brief overview of the map. The longer text is WORLD_FULL. */
export const WORLD_SUMMARY: string[] = [
  "You are looking at a map of the Discworld.",
  "At its centre, deep in the Ramtop Mountains, is the Hub. West of the Hub, the known lands surround the Circle Sea, which opens to the north into the Rim Ocean.",
  "Ankh-Morpork, the biggest city, is on the east shore of the Circle Sea. East of it lie the farmland of the Sto Plains, then the Ramtops, home of Lancre, with Uberwald to the south of them.",
  "Across the Circle Sea to the west are the hot Klatchian lands: Al Khali, Djelibeybi and Ephebe on the coast, with deserts inland. South of the sea is a green country of forests, rivers and small villages.",
  "Beyond the Ramtops, ice fields reach the Widdershins Ocean. Far to the northeast, across the Turnwise Ocean, is the Counterweight Continent, with Bes Pelargic, capital of the Agatean Empire.",
];

/**
 * The longer world description, kept as written with the user (2026-12-08) when `world` was shortened.
 * Not used by the app at the moment.
 */
export const WORLD_FULL: string[] = [
  "You are looking at a map of the Discworld.",
  "The map shows the oceans, rivers, mountains, roads and open country between towns and villages. Each room on it is roughly a mile across.",
  "At the edge of the map, the seas pour over the Rim in a waterfall that never ends, falling forever into the stars. Nearer in, land takes shape.",
  "At the centre, deep in the Ramtop Mountains, lies the Hub: an extremely cold place, at whose heart stands Cori Celesti, the mountain home of the gods.",
  "West of the Hub, the lands are arranged around the Circle Sea, a round inland sea that opens to the north into the Rim Ocean.",
  "Ankh-Morpork, the biggest city, sits on the east shore of the Circle Sea, where the river Ankh flows through it on its way down from the Ramtops. Roads fan out from its gates in every direction. The coast road runs north to the town of Holywood, where the Circle Sea meets the Rim Ocean, then follows the coast northeast to the city of Pseudopolis, north of the Carrack Mountains.",
  "East of the city lies the farmland of the Sto Plains, chequered with fields. The main road east passes through Sto-Lat and follows the Ankh upstream past small riverside towns and around the northern end of the Carrack Mountains.",
  "Beyond the Carracks rise the Ramtops, a vast range covering much of the middle of the map. The main road from Ankh-Morpork follows the Ankh on into the mountains, climbing its valley to Lancre, a small kingdom of towns and villages in the western Ramtops. The Gloomy Forest marks its western edge, the market town of Ohulan-Cutash stands at its centre, and further east lie Lancre Town and its castle. Beyond Lancre, rough mountain tracks wind higher toward the Hub. On the range's northern flank, a high country of pine forests and hills spills down from the peaks.",
  "Southeast of the Sto Plains, a road runs to the southern end of the Carrack Mountains, where a trail plunges south through the Skund Forest. Beyond it, south of the Ramtops, lies Uberwald, a land of dark forests and hills ringed by great mountains, with the town of Escrow at its heart. A long road winds down to it through the mountains from Lancre.",
  "South of the Circle Sea is a wide green country of forests and rivers, mountains and small villages. From Ankh-Morpork, a road follows the shore southwest through a string of fishing villages. Further southwest, the green fields give way to grassy plains with a large jungle at their heart, bordered by the Ephebian Desert to the north. Beyond them rise great mountain ranges, broken by patches of open land.",
  "Across the Circle Sea to the west, the land turns gold and shimmers with heat: these are the Klatchian lands. The coast road rounds the southwest corner of the sea and turns north to Ephebe, with the Ephebian Desert stretching away behind it. Past a scattering of small islands offshore, it reaches Djelibeybi, where the river Djel flows in from the west. Further north lies Al Khali, at the mouth of a river that winds down from the Mountains of the Sun to the northwest.",
  "Inland, roads follow both rivers. From Djelibeybi, one runs west along the Djel between the deserts, with the vast Tsortean Desert stretching away to the north. From Al Khali, the other runs northwest along its river towards the mountains, then turns north across wide grasslands broken by a long mountain ridge and dark patches of rainforest, until they give way to the Eritian Desert.",
  "East of the Hub, past the Ramtops, the ice fields stretch away and break up into islands along the coast of the Widdershins Ocean. South of the ice fields, where the Ramtops meet the sea, lies a rugged land of fjords, its coast torn into inlets and scattered with islands. North of the ice fields, a wide band of land separates the Widdershins Ocean from the Turnwise Ocean. Further northeast, the Widdershins Ocean opens into the Agatean Sea.",
  "Far to the northeast, across the Turnwise Ocean, lies the Counterweight Continent, home of the Agatean Empire. Its capital, Bes Pelargic, sits on the continent's west coast facing the Turnwise Ocean, while the Agatean Sea washes its eastern side. The island of Ecalpon lies off its southwestern shore, and Thursday's Island lies far to the north.",
  "Far to the southeast, across the Widdershins Ocean, lies the continent of Fourecks.",
];

/** Said after WORLD_SUMMARY by the world command (not on world.html). */
export const WORLD_MORE =
  "Type overview followed by a region for more: circle sea, ankh-morpork, sto plains, ramtops, skund, uberwald, south, klatch, agatean, or elsewhere.";

export const OVERVIEW_SECTIONS: OverviewSection[] = [
  {
    id: "circle sea",
    title: "The Circle Sea and the oceans",
    keywords: ["circle", "sea", "seas", "ocean", "oceans", "rim ocean", "water"],
    paragraphs: [
      "The Circle Sea is the centre of the known lands, about 500 miles across. Its north side opens into the Rim Ocean.",
      "Ankh-Morpork is on its east shore. Ephebe and Djelibeybi are on its west shore, about 500 miles from Ankh-Morpork across the water. Al Khali is on the northwest shore.",
      "Small towns line the south shore, including Kom, Zelah, Smarl, Tulip and Chirm.",
      "Holywood lies on the coast northwest of Ankh-Morpork, where the Circle Sea meets the Rim Ocean.",
      "In the far east of the map are the Turnwise Ocean, between the Sto Plains side and the Counterweight Continent, the Widdershins Ocean to the southeast, and the Agatean Sea east of the Counterweight Continent.",
    ],
  },
  {
    id: "ankh-morpork",
    title: "Ankh-Morpork",
    keywords: ["ankh", "morpork", "am", "ankh morpork", "city"],
    paragraphs: [
      "Ankh-Morpork is the largest city, on the east shore of the Circle Sea where the river Ankh meets it. It has its own street map, and many more maps for its buildings, guilds, docks, temples and Unseen University.",
      "Sto-Lat is the nearest town, about 40 miles to the east. Death's Domain is marked just southwest of the city, and the village of Nowhere is about 130 miles to the south.",
      "Holywood is about 150 miles to the northwest, on the coast.",
      "Roads lead east from the city across the Sto Plains.",
    ],
  },
  {
    id: "sto plains",
    title: "The Sto Plains",
    keywords: ["sto", "plains", "sto-lat", "stolat", "sto lat", "dinky", "scrogden", "sheepridge", "holywood", "bleak prospect", "hillshire", "pekan ford", "nowhere"],
    paragraphs: [
      "The Sto Plains are flat farmland and cabbage fields east of Ankh-Morpork, between the Circle Sea and the Ramtops.",
      "Sto-Lat is about 40 miles east of Ankh-Morpork. Sheepridge and Dinky are about 120 miles east, Scrogden about 180, and Bleak Prospect about 250.",
      "Hillshire and Pekan Ford are about 360 miles east, a little south, near the edge of the Skund Forest.",
      "Nowhere is south of Ankh-Morpork, near the Morpork Mountains. Holywood is northwest of the city on the coast.",
    ],
  },
  {
    id: "ramtops",
    title: "The Ramtops and Lancre",
    keywords: ["ramtops", "ramtop", "mountains", "lancre", "bad ass", "ohulan", "ohulan-cutash", "creel springs", "slice", "razorback", "mad stoat", "brass neck", "gloomy forest", "copperhead", "slippery hollow", "monks"],
    paragraphs: [
      "The Ramtops are high mountains east of the Sto Plains, about 700 to 900 miles east of Ankh-Morpork. They have their own region map.",
      "Gloomy Forest and Ohulan-Cutash are on the western side. Lancre and its castle are a little further east, with Bad Ass, Mad Stoat and Brass Neck to the north of Lancre.",
      "Creel Springs, Razorback, Slice and Mad Wolf are further east. Slippery Hollow and Copperhead are also reached from the Ramtops map.",
      "Soyin and the Listening Monks are about 900 to 1100 miles east of Ankh-Morpork. The Monks of Cool are to the south, about 950 miles southeast of Ankh-Morpork.",
    ],
  },
  {
    id: "uberwald",
    title: "Uberwald",
    keywords: ["uberwald", "escrow", "blackglass", "black glass", "magpyr", "magpyrs"],
    paragraphs: [
      "Uberwald is a dark, forested land southeast of the Ramtops, about 1100 miles southeast of Ankh-Morpork.",
      "Escrow is its main town. Magpyr's Castle is just northeast of Escrow.",
      "Blackglass is on the Uberwald region map, near the Ramtops.",
      "A Barbarian winter camp lies far to the southeast of Escrow.",
    ],
  },
  {
    id: "skund",
    title: "The Skund Forest",
    keywords: ["skund", "forest", "wolf trail", "grflx", "hedge wizards"],
    paragraphs: [
      "The Skund Forest is southeast of the Sto Plains, about 350 miles southeast of Ankh-Morpork, beyond Hillshire and Pekan Ford.",
      "The Skund wolf trail runs south into it, past the Grflx caves and the Grflx hut.",
    ],
  },
  {
    id: "south",
    title: "South of the Circle Sea",
    keywords: ["south", "southern", "kom", "zelah", "smarl", "tulip", "chirm", "istanzia", "goverek"],
    paragraphs: [
      "South of the Circle Sea is a wide green country crossed by winding rivers.",
      "Kom, Zelah, Smarl, Tulip and Chirm are on the south shore of the sea. The Morpork Mountains rise between Chirm and Nowhere.",
      "Further south are towns such as Istanzia, Kynance, Lostwithiel, Goverek and Chyandour.",
    ],
  },
  {
    id: "klatch",
    title: "Klatch and the lands west of the Circle Sea",
    keywords: ["klatch", "klatchian", "djelibeybi", "djb", "ephebe", "al khali", "desert", "deserts", "il drim", "foreign legion", "tsort", "west"],
    paragraphs: [
      "West of the Circle Sea are the hot Klatchian lands, about 500 to 1100 miles west of Ankh-Morpork.",
      "Al Khali is on the northwest shore of the Circle Sea, with the Monolith and some ruins nearby.",
      "Djelibeybi lies on the west shore where the river Djel flows into the sea, with the Trading Post and the Klatchian Foreign Legion fort a little to the west.",
      "Ephebe is on the west shore, a short way south of Djelibeybi. Il Drim and Kom are further south along the same coast.",
      "Beyond them to the west are deserts: the Ephebian desert, the Tsortean desert with Tsort, Sandstone Rock and Huge Rock, and further north the Mountains of the Sun and the Windswept Ruins.",
    ],
  },
  {
    id: "agatean",
    title: "The Counterweight Continent",
    keywords: ["agatean", "counterweight", "bes pelargic", "bp", "empire", "thursday", "thursday's island", "turnwise"],
    paragraphs: [
      "The Counterweight Continent is far to the northeast, about 3400 miles from Ankh-Morpork, across the Turnwise Ocean.",
      "The Agatean Empire and its capital Bes Pelargic are on its west coast. Bes Pelargic has its own street map, with buildings, estates and the Ninja Guild.",
      "Thursday's Island is far to the north of Bes Pelargic.",
      "There is no walking route from Ankh-Morpork in the map data. Use place bp to go there.",
    ],
  },
  {
    id: "elsewhere",
    title: "Places not on the whole-Disc map",
    keywords: ["elsewhere", "other", "genua", "bois", "brown islands", "pumpkin town", "netherworld", "boat", "boats", "special"],
    paragraphs: [
      "Some places have their own maps but no position on the whole-Disc map: Genua and its sewers, Bois, the Brown Islands, Pumpkin Town, the Netherworld, the SS Unsinkable, the Travelling Shop and some special areas.",
      "They are reached by boat, by portal or by other special routes in the game. Use place to jump to them, for example place genua.",
    ],
  },
];

export function findSection(text: string): OverviewSection | undefined {
  const t = text.trim().toLowerCase();
  return (
    OVERVIEW_SECTIONS.find((s) => s.id === t || s.keywords.includes(t)) ??
    OVERVIEW_SECTIONS.find((s) => s.title.toLowerCase().includes(t) || s.keywords.some((k) => k.startsWith(t)))
  );
}
