#!/usr/bin/env python3
"""Build the trimmed browser database for the Discworld map reader.

Reads (never writes) maps/map_database.db and the Lua tables in QuowMinimap.xml,
and writes public/data/discworld.<hash>.db, public/data/map.<hash>.png (Quow's whole-Disc map, for the
map picture) and public/data/manifest.json.
Also writes reports/bearings.txt, the source material for the world overview.

Usage: python3 scripts/build_db.py
"""
from __future__ import annotations

import collections
import hashlib
import json
import math
import re
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC_DB = ROOT / "maps" / "map_database.db"
SRC_LUA = ROOT / "QuowMinimap.xml"
OUT_DIR = ROOT / "public" / "data"
REPORT_DIR = ROOT / "reports"
WORLD_MAP = 99
START_ROOM = "4b11616f93c94e3c766bb5ad9cba3b61dcc73979"  # Short Street outside the Mended Drum


# ---------------------------------------------------------------------------
# Lua table parsing
# ---------------------------------------------------------------------------

def lua_block(text: str, name: str) -> list[str]:
    """Return the lines of a top-level `name = { ... }` table."""
    lines = text.splitlines()
    start = next(i for i, l in enumerate(lines) if l.startswith(f"{name} = {{"))
    out = []
    for line in lines[start + 1:]:
        if line.startswith("}"):
            break
        out.append(line)
    return out


def sub_block(lines: list[str], key: int) -> list[str]:
    """Return the lines of `  [key] = {` ... `  },` inside a table block."""
    out, inside = [], False
    for line in lines:
        if not inside and re.match(rf"^\s*\[{key}\]\s*=\s*\{{\s*$", line):
            inside = True
            continue
        if inside:
            if re.match(r"^\s*\},?\s*$", line):
                break
            out.append(line)
    return out


def num(expr: str) -> int:
    """Evaluate small integer sums like '3726+132'."""
    return sum(int(p) for p in re.findall(r"-?\d+", expr))


def parse_mapfiles(text: str) -> dict[int, dict]:
    maps = {}
    pat = re.compile(r'^\s*\[(\d+)\]\s*=\s*\{\s*"([^"]*)",\s*"([^"]*)",\s*(\d+),\s*(\d+),\s*(-?\d+),\s*(-?\d+),\s*"([^"]*)"')
    for line in lua_block(text, "sQuowMapfiles"):
        m = pat.match(line)
        if m:
            mid = int(m[1])
            # Tail of the entry: ..., <group>, <bool>, <colour>, <image width>, <image height>, <geographic>, }
            tail = re.search(r'"[^"]*",\s*(?:true|false),\s*\d+,\s*(\d+),\s*(\d+),\s*(true|false),\s*\},?\s*$', line)
            maps[mid] = {
                "file": m[2], "quow_name": m[3], "name": friendly_name(m[3]), "default_x": int(m[6]),
                "default_y": int(m[7]), "group_name": m[8], "geographic": bool(tail and tail[3] == "true"),
                # Room spacing in pixels and the map image size: Quow's "describe" positions rooms with these.
                "spacing_x": int(m[4]), "spacing_y": int(m[5]),
                "image_w": int(tail[1]) if tail else None, "image_h": int(tail[2]) if tail else None,
            }
    return maps


ABBREVIATIONS = [
    (r"^IIL - ", ""), (r"\bAM\b", "Ankh-Morpork"), (r"\bBP\b", "Bes Pelargic"), (r"\bDJB\b", "Djelibeybi"),
    (r"\bUU\b", "Unseen University"), (r"\bAoA\b", "Academy of Artificers"), (r"\bCTF\b", "Capture the Flag"),
    (r"\bPK\b", "Player Killer"), (r"\bGRFLX\b", "Grflx"), (r"\bSS\b", "S.S."),
]


def friendly_name(name: str) -> str:
    """Spell out abbreviations so screen readers say them sensibly ("AM Docks" -> "Ankh-Morpork Docks")."""
    for pat, rep in ABBREVIATIONS:
        name = re.sub(pat, rep, name)
    return name.strip()


def parse_place_lookups(text: str) -> list[dict]:
    pat = re.compile(r'^\s*\["([^"]+)"\]\s*=\s*\{(\d+),\s*"([^"]*)"(?:,\s*(-?\d+),\s*(-?\d+))?\}')
    out = []
    for line in lua_block(text, "sQuowPlaceLookups"):
        m = pat.match(line)
        if m:
            out.append({
                "alias": m[1].lower(), "map_id": int(m[2]), "title": m[3],
                "x": int(m[4]) if m[4] else None, "y": int(m[5]) if m[5] else None,
            })
    return out


def parse_world_hotzones(text: str) -> list[dict]:
    pat = re.compile(r"\{\s*([-\d+]+),\s*([-\d+]+),\s*([-\d+]+),\s*([-\d+]+),\s*'([0-9a-f]{40})'\s*\},?\s*--\s*(.+?)\s*$")
    out = []
    for line in sub_block(lua_block(text, "sQuowHotZones"), WORLD_MAP):
        m = pat.search(line)
        if m:
            x1, y1, x2, y2 = (num(m[i]) for i in range(1, 5))
            out.append({"name": LANDMARK_NAMES.get(m[6], m[6]), "world_x": (x1 + x2) / 2, "world_y": (y1 + y2) / 2,
                        "x1": min(x1, x2), "y1": min(y1, y2), "x2": max(x1, x2), "y2": max(y1, y2), "room_id": m[5]})
    return out


LANDMARK_NAMES = {
    "AM": "Ankh-Morpork", "DJB": "Djelibeybi", "OC": "Ohulan-Cutash", "CTF": "the Capture the Flag arena",
    "PK Arena": "the Player Killer arena", "Gloomy": "Gloomy Forest", "Giants": "the Giants' valley",
    "Hut (grflx)": "the Grflx hut", "GRFLX": "the Grflx caves", "Magpyrs": "Magpyr's Castle",
    "Ramtops region": "the Ramtops", "Barb summer camp (ramtops)": "the Barbarian summer camp in the Ramtops",
    "Barb winter camp (escrow)": "the Barbarian winter camp near Escrow", "Bes Pelargic (tuna road)": "Bes Pelargic",
    "Huge Rock (north part of klatch)": "Huge Rock", "Ruins": "the ruins near Al Khali", "Monolith": "the Monolith",
    "Oasis": "the Oasis", "Trading Post": "the Trading Post", "Foreign Legion": "the Klatchian Foreign Legion",
    "Black Glass": "Blackglass", "Dave Tree": "Dave's tree", "Windswept ruins": "the Windswept Ruins",
    "Sandstone rock": "Sandstone Rock", "Listening Monks": "the Listening Monks", "Wolf Trail": "the Skund wolf trail",
    "Death's Domain": "Death's Domain", "Hunter's Camp": "the Hunter's Camp", "Lancre Pool": "Lancre pool",
}


def parse_map_parts(text: str) -> list[dict]:
    pat = re.compile(r"\{\s*([-\d+]+),\s*([-\d+]+),\s*([-\d+]+),\s*([-\d+]+),\s*'([^']+)'\s*\}")
    out, current = [], None
    for line in lua_block(text, "sQuowMapPart"):
        mk = re.match(r"^\s*\[(\d+)\]\s*=\s*\{\s*$", line)
        if mk:
            current = int(mk[1])
            continue
        m = pat.search(line)
        if m and current is not None:
            x1, y1, x2, y2 = (num(m[i]) for i in range(1, 5))
            out.append({"map_id": current, "name": m[5], "x1": x1, "y1": y1, "x2": x2, "y2": y2})
    return out


def parse_region_groups(text: str) -> list[tuple[int, int]]:
    out = []
    for line in lua_block(text, "sRegionLinkGroups"):
        m = re.match(r"^\s*\[(\d+)\]\s*=\s*\{(.*)\}", line)
        if m:
            gid = int(m[1])
            for mid in re.findall(r"\[(\d+)\]\s*=\s*true", m[2]):
                out.append((gid, int(mid)))
    return out


# ---------------------------------------------------------------------------
# Geometry helpers (shared wording with src/describe/bearing.ts)
# ---------------------------------------------------------------------------

COMPASS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"]


def compass(dx: float, dy: float) -> str:
    """Screen coordinates: y grows southward."""
    ang = math.degrees(math.atan2(dx, -dy)) % 360
    return COMPASS[int((ang + 22.5) // 45) % 8]


EXIT_RANK = {d: i for i, d in enumerate(
    ["n", "north", "ne", "northeast", "e", "east", "se", "southeast", "s", "south", "sw", "southwest",
     "w", "west", "nw", "northwest", "u", "up", "d", "down"])}


def exit_sort_key(exit_name: str, pos: int) -> tuple[int, int, int]:
    """Plain compass exits first (clockwise from north, then up, down), then journey/walk X, then named exits."""
    tokens = exit_name.lower().split()
    if len(tokens) == 1 and tokens[0] in EXIT_RANK:
        return (0, EXIT_RANK[tokens[0]] // 2, pos)
    if len(tokens) == 2 and tokens[0] in ("journey", "walk") and tokens[1] in EXIT_RANK:
        return (1, EXIT_RANK[tokens[1]] // 2, pos)
    return (2, 0, pos)


# ---------------------------------------------------------------------------
# Build
# ---------------------------------------------------------------------------

def main() -> int:
    lua = SRC_LUA.read_text(encoding="latin-1")
    src = sqlite3.connect(f"file:{SRC_DB}?mode=ro", uri=True)

    mapfiles = parse_mapfiles(lua)
    aliases = parse_place_lookups(lua)
    hotzones = parse_world_hotzones(lua)
    parts = parse_map_parts(lua)
    groups = parse_region_groups(lua)

    rooms = {r[0]: r for r in src.execute("SELECT room_id, map_id, xpos, ypos, room_short, room_type FROM rooms")}
    exits = list(src.execute("SELECT room_id, connect_id, exit, guessed FROM room_exits ORDER BY rowid"))
    # Only which rooms are shops is needed ("There is a shop here."), not what they sell.
    shop_rooms = [r[0] for r in src.execute("SELECT DISTINCT room_id FROM shop_items")]

    problems: list[str] = []

    # --- maps with bounds -------------------------------------------------
    bounds = {r[0]: r[1:] for r in src.execute(
        "SELECT map_id, MIN(xpos), MAX(xpos), MIN(ypos), MAX(ypos), COUNT(*) FROM rooms GROUP BY map_id")}
    for mid in bounds:
        if mid not in mapfiles:
            problems.append(f"map {mid} has rooms but no entry in sQuowMapfiles")

    rooms_by_map: dict[int, list] = collections.defaultdict(list)
    for r in rooms.values():
        rooms_by_map[r[1]].append(r)

    def nearest_room(map_id: int, x: float, y: float) -> str | None:
        cands = rooms_by_map.get(map_id)
        if not cands:
            return None
        return min(cands, key=lambda r: (r[2] - x) ** 2 + (r[3] - y) ** 2)[0]

    # --- aliases -> rooms ---------------------------------------------------
    for a in aliases:
        mf = mapfiles.get(a["map_id"], {})
        x = a["x"] if a["x"] is not None else mf.get("default_x", 0)
        y = a["y"] if a["y"] is not None else mf.get("default_y", 0)
        a["room_id"] = nearest_room(a["map_id"], x, y)
        if a["room_id"] is None:
            problems.append(f"alias {a['alias']!r} -> map {a['map_id']} has no rooms (skipped)")

    # --- landmarks ------------------------------------------------------------
    for h in hotzones:
        if h["room_id"] not in rooms:
            problems.append(f"landmark {h['name']!r} room {h['room_id']} missing")

    # --- world anchors per map ------------------------------------------------
    adj_maps: dict[int, set[int]] = collections.defaultdict(set)
    link_pos: dict[int, list[tuple[int, int]]] = collections.defaultdict(list)
    for rid, cid, _ex, _g in exits:
        a, b = rooms[rid], rooms[cid]
        if a[1] != b[1]:
            adj_maps[a[1]].add(b[1])
            adj_maps[b[1]].add(a[1])
            if a[1] == WORLD_MAP:
                link_pos[b[1]].append((a[2], a[3]))
            if b[1] == WORLD_MAP:
                link_pos[a[1]].append((b[2], b[3]))

    anchors: dict[int, tuple[float, float, str]] = {}
    lm_by_map: dict[int, list[dict]] = collections.defaultdict(list)
    for h in hotzones:
        if h["room_id"] in rooms:
            lm_by_map[rooms[h["room_id"]][1]].append(h)
    for mid in bounds:
        if mid == WORLD_MAP:
            continue
        if lm_by_map.get(mid):
            pts = lm_by_map[mid]
            anchors[mid] = (sum(p["world_x"] for p in pts) / len(pts), sum(p["world_y"] for p in pts) / len(pts), "landmark")
        elif link_pos.get(mid):
            pts = link_pos[mid]
            anchors[mid] = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts), "world-link")
    # Inherit through cross-map links (BFS over the map graph), then region groups.
    changed = True
    while changed:
        changed = False
        for mid in bounds:
            if mid == WORLD_MAP or mid in anchors:
                continue
            for nb in sorted(adj_maps[mid]):
                if nb in anchors:
                    anchors[mid] = (anchors[nb][0], anchors[nb][1], f"via map {nb}")
                    changed = True
                    break
    group_of = collections.defaultdict(list)
    for gid, mid in groups:
        group_of[mid].append(gid)
    for mid in bounds:
        if mid != WORLD_MAP and mid not in anchors:
            for gid in group_of.get(mid, []):
                if gid in anchors:
                    anchors[mid] = (anchors[gid][0], anchors[gid][1], f"group {gid}")
                    break
    for mid in bounds:
        if mid != WORLD_MAP and mid not in anchors:
            problems.append(f"map {mid} ({mapfiles.get(mid, {}).get('name')}) has no world anchor")

    # --- write output DB -----------------------------------------------------
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    tmp = OUT_DIR / "discworld.tmp.db"
    tmp.unlink(missing_ok=True)
    out = sqlite3.connect(tmp)
    out.executescript("""
    PRAGMA page_size = 4096;
    CREATE TABLE rooms (id INTEGER PRIMARY KEY, room_id TEXT NOT NULL UNIQUE, map_id INTEGER NOT NULL,
                        xpos INTEGER NOT NULL, ypos INTEGER NOT NULL, room_short TEXT NOT NULL,
                        room_type TEXT NOT NULL);
    CREATE TABLE exits (from_id INTEGER NOT NULL, exit_order INTEGER NOT NULL, exit TEXT NOT NULL,
                        to_id INTEGER NOT NULL, guessed INTEGER NOT NULL,
                        PRIMARY KEY (from_id, exit_order)) WITHOUT ROWID;
    CREATE TABLE shops (room INTEGER PRIMARY KEY);
    CREATE TABLE maps (map_id INTEGER PRIMARY KEY, name TEXT NOT NULL, quow_name TEXT NOT NULL,
                       group_name TEXT NOT NULL, geographic INTEGER NOT NULL,
                       default_x INTEGER, default_y INTEGER, min_x INTEGER, max_x INTEGER,
                       min_y INTEGER, max_y INTEGER, room_count INTEGER NOT NULL,
                       spacing_x INTEGER, spacing_y INTEGER, image_w INTEGER, image_h INTEGER);
    CREATE TABLE place_aliases (alias TEXT PRIMARY KEY, map_id INTEGER NOT NULL, title TEXT NOT NULL,
                                x INTEGER, y INTEGER, room INTEGER NOT NULL);
    CREATE TABLE landmarks (name TEXT NOT NULL, world_x REAL NOT NULL, world_y REAL NOT NULL, room INTEGER NOT NULL);
    CREATE TABLE map_parts (map_id INTEGER NOT NULL, name TEXT NOT NULL, x1 INTEGER, y1 INTEGER, x2 INTEGER, y2 INTEGER);
    CREATE TABLE region_groups (group_id INTEGER NOT NULL, map_id INTEGER NOT NULL, PRIMARY KEY (group_id, map_id));
    CREATE TABLE map_world_anchor (map_id INTEGER PRIMARY KEY, world_x REAL NOT NULL, world_y REAL NOT NULL, source TEXT NOT NULL);
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    """)
    # Stable integer ids: rooms sorted by (map, y, x, hash) so ids are deterministic between builds.
    ordered = sorted(rooms.values(), key=lambda r: (r[1], r[3], r[2], r[0]))
    rid_of = {r[0]: i + 1 for i, r in enumerate(ordered)}
    out.executemany("INSERT INTO rooms VALUES (?,?,?,?,?,?,?)", [(rid_of[r[0]],) + tuple(r) for r in ordered])
    # The source DB does not record the order the game prints exits in, so use a fixed, predictable order:
    # compass exits clockwise from north, then up/down; then journey/walk exits the same way; then named exits.
    by_room: dict[str, list] = collections.defaultdict(list)
    for pos, (rid, cid, ex, g) in enumerate(exits):
        by_room[rid].append((exit_sort_key(ex, pos), ex, cid, g))
    exit_rows = []
    for rid, items in by_room.items():
        for order, (_k, ex, cid, g) in enumerate(sorted(items)):
            exit_rows.append((rid_of[rid], order, ex, rid_of[cid], g))
    out.executemany("INSERT INTO exits VALUES (?,?,?,?,?)", exit_rows)
    out.executemany("INSERT OR IGNORE INTO shops VALUES (?)", [(rid_of[r],) for r in shop_rooms if r in rid_of])
    for mid, (mnx, mxx, mny, mxy, cnt) in sorted(bounds.items()):
        mf = mapfiles.get(mid, {"name": f"Map {mid}", "quow_name": f"Map {mid}", "group_name": "",
                                "geographic": False, "default_x": None, "default_y": None})
        out.execute("INSERT INTO maps VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (mid, mf["name"], mf["quow_name"], mf["group_name"], int(mf["geographic"]), mf["default_x"],
                     mf["default_y"], mnx, mxx, mny, mxy, cnt, mf.get("spacing_x"), mf.get("spacing_y"),
                     mf.get("image_w"), mf.get("image_h")))
    out.executemany("INSERT OR REPLACE INTO place_aliases VALUES (?,?,?,?,?,?)",
                    [(a["alias"], a["map_id"], a["title"], a["x"], a["y"], rid_of[a["room_id"]])
                     for a in aliases if a["room_id"]])
    out.executemany("INSERT INTO landmarks VALUES (?,?,?,?)",
                    [(h["name"], h["world_x"], h["world_y"], rid_of[h["room_id"]]) for h in hotzones if h["room_id"] in rid_of])
    out.executemany("INSERT INTO map_parts VALUES (:map_id,:name,:x1,:y1,:x2,:y2)", parts)
    out.executemany("INSERT OR IGNORE INTO region_groups VALUES (?,?)", groups)
    out.executemany("INSERT INTO map_world_anchor VALUES (?,?,?,?)",
                    [(m, a[0], a[1], a[2]) for m, a in sorted(anchors.items())])
    out.commit()

    # The whole-Disc grid (scripts/build_grid.py): cells of Quow's terrain map, for grid navigation.
    import build_grid
    grid = build_grid.build(out, hotzones)

    counts = {t: out.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
              for t in ("rooms", "exits", "shops", "maps", "place_aliases", "landmarks",
                        "map_parts", "region_groups", "map_world_anchor")}
    counts["grid_cells"] = grid["cells"]
    out.execute("INSERT INTO meta VALUES ('counts', ?)", (json.dumps(counts),))
    out.commit()
    out.execute("VACUUM")
    out.close()

    digest = hashlib.sha256(tmp.read_bytes()).hexdigest()[:12]
    for old in OUT_DIR.glob("discworld.*.db"):
        if old != tmp:
            old.unlink()
    final = OUT_DIR / f"discworld.{digest}.db"
    tmp.rename(final)
    # Quow's whole-Disc map image, for the `map on` picture (the owner chose to publish it with the site).
    map_src = ROOT / "maps" / "discwhole.png"
    map_bytes = map_src.read_bytes()
    map_name = f"map.{hashlib.sha256(map_bytes).hexdigest()[:12]}.png"
    for old in OUT_DIR.glob("map.*.png"):
        if old.name != map_name:
            old.unlink()
    (OUT_DIR / map_name).write_bytes(map_bytes)
    (OUT_DIR / "manifest.json").write_text(json.dumps(
        {"db": final.name, "version": digest, "bytes": final.stat().st_size, "map": map_name,
         "grid": grid["file"], "gridBytes": grid["bytes"], "counts": counts},
        indent=2) + "\n")

    # --- sanity checks -----------------------------------------------------------
    src_rooms = src.execute("SELECT COUNT(*) FROM rooms").fetchone()[0]
    src_exits = src.execute("SELECT COUNT(*) FROM room_exits").fetchone()[0]
    if counts["rooms"] != src_rooms:
        problems.append(f"room count {counts['rooms']} != source {src_rooms}")
    if counts["exits"] != src_exits:
        problems.append(f"exit count {counts['exits']} != source {src_exits}")

    write_report(rooms, exits, hotzones, anchors, mapfiles, bounds, problems)

    print(f"Wrote {final.relative_to(ROOT)} ({final.stat().st_size / 1e6:.1f} MB)")
    for k, v in counts.items():
        print(f"  {k}: {v}")
    if problems:
        print("Problems:")
        for p in problems:
            print("  -", p)
    return 1 if any("count" in p for p in problems) else 0


def write_report(rooms, exits, hotzones, anchors, mapfiles, bounds, problems) -> None:
    REPORT_DIR.mkdir(exist_ok=True)
    adj = collections.defaultdict(list)
    for rid, cid, _ex, _g in exits:
        adj[rid].append(cid)
    seen = {START_ROOM}
    q = collections.deque([START_ROOM])
    while q:
        u = q.popleft()
        for v in adj[u]:
            if v not in seen:
                seen.add(v)
                q.append(v)

    lines = ["BEARINGS REPORT (source material for src/content/overview.ts)", ""]
    lines.append("Directions use the whole-Disc map: north is up, y grows southward. Distances are map pixels.")
    lines.append("")
    lines.append("Landmarks on the whole-Disc map (world x, y):")
    for h in sorted(hotzones, key=lambda h: (h["world_y"], h["world_x"])):
        mid = rooms[h["room_id"]][1] if h["room_id"] in rooms else None
        walk = "walkable from AM" if h["room_id"] in seen else "NOT walkable from AM"
        lines.append(f"  {h['name']:<36} ({h['world_x']:.0f}, {h['world_y']:.0f})  map {mid}  {walk}")
    lines.append("")
    am = next(h for h in hotzones if h["name"] == "Ankh-Morpork")
    lines.append("From Ankh-Morpork (AM) to each landmark:")
    for h in sorted(hotzones, key=lambda h: math.dist((am["world_x"], am["world_y"]), (h["world_x"], h["world_y"]))):
        if h is am:
            continue
        d = math.dist((am["world_x"], am["world_y"]), (h["world_x"], h["world_y"]))
        lines.append(f"  {h['name']:<36} {compass(h['world_x'] - am['world_x'], h['world_y'] - am['world_y']):<10} {d:6.0f}")
    lines.append("")
    lines.append("Pairwise bearings between landmarks (from -> to: direction, distance):")
    for a in hotzones:
        for b in hotzones:
            if a is b:
                continue
            d = math.dist((a["world_x"], a["world_y"]), (b["world_x"], b["world_y"]))
            if d < 600:
                lines.append(f"  {a['name']} -> {b['name']}: {compass(b['world_x'] - a['world_x'], b['world_y'] - a['world_y'])}, {d:.0f}")
    lines.append("")
    lines.append("Map world anchors and walkability from AM:")
    total = collections.Counter(r[1] for r in rooms.values())
    reach = collections.Counter(rooms[r][1] for r in seen)
    for mid in sorted(bounds):
        name = mapfiles.get(mid, {}).get("name", f"Map {mid}")
        a = anchors.get(mid)
        apos = f"({a[0]:.0f}, {a[1]:.0f}) {a[2]}" if a else "-"
        lines.append(f"  {mid:>3} {name:<36} rooms {total[mid]:>5}  walkable {reach[mid]:>5}  anchor {apos}")
    lines.append("")
    lines.append("World-map room names (roads and terrain), most common:")
    names = collections.Counter(r[4] for r in rooms.values() if r[1] == WORLD_MAP)
    for n, c in names.most_common(60):
        lines.append(f"  {c:>5}  {n}")
    if problems:
        lines.append("")
        lines.append("Problems:")
        lines.extend(f"  - {p}" for p in problems)
    (REPORT_DIR / "bearings.txt").write_text("\n".join(lines) + "\n")


if __name__ == "__main__":
    sys.exit(main())
