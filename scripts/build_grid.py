#!/usr/bin/env python3
"""
Whole-Disc grid: cuts Quow's whole-Disc terrain map (maps/discwhole.png, one pixel per mile) into
20-mile cells and records, for each cell, its terrain, seas, towns, and the roads and rivers that
cross its edges (with where each road leads and which way each river flows).

Called from build_db.py, which passes the open output database (for map-99 rooms); writes
public/data/grid.<hash>.json, the only data the page loads at start, and reports/grid.txt.
Needs Pillow and NumPy (see scripts/requirements.txt).

Reference data, hand-edited and reviewed by a player, lives in scripts/grid/:
  terrain_legend.json  colour -> kind and default terrain name
  terrain_rules.json   wiki terrain names for colours that differ by region
  regions.json         coarse regions used by those rules
  areas.json           named areas (the Carrack Mountains, the Skund Forest, ...)
  waters.json          names for seas and rivers
  places.json          extra town names for red town markers without a Quow hot zone
  wiki-terrains.md     the wiki answer these names come from
"""
from __future__ import annotations

import collections
import hashlib
import json
import math
import sqlite3
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
GRID_DIR = ROOT / "scripts" / "grid"
IMAGE = ROOT / "maps" / "discwhole.png"
REPORT = ROOT / "reports" / "grid.txt"
OUT_DIR = ROOT / "public" / "data"

CELL = 20
# Aligned so Ankh-Morpork's cell is x 1165-1184, y 3725-3744: its 10x10 red marker (x 1170-1179,
# y 3730-3739) plus the first miles of every road and river leaving it.
ORIGIN_X, ORIGIN_Y = -15, -15
START = (1174, 3734)
SMALL_BLACK = 2000  # enclosed black blobs smaller than this are text labels, not unknown land
ROAD_SEARCH_LIMIT = 4000  # pixels; a road search that goes further gives up
# Quow's "Ramtops region" hot zone sits on Lancre's cluster of town markers.
PLACE_NAMES = {"the Ramtops": "Lancre"}
ZONE_REACH = 20  # a town marker this close to a hot zone's label takes its name
UNNAMED = "a small settlement"
STUB = 5  # a road that goes fewer pixels than this past a square's edge, to nowhere, is not listed

UNKNOWN, WATER, ROAD, TOWN, TERRAIN, LABEL = range(6)
KINDS = {"unknown": UNKNOWN, "water": WATER, "road": ROAD, "town": TOWN, "terrain": TERRAIN, "label": LABEL}
NEIGH8 = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
COMPASS8 = ["east", "southeast", "south", "southwest", "west", "northwest", "north", "northeast"]


def compass(dx: float, dy: float) -> str:
    """8-point compass; image y grows southward."""
    a = math.degrees(math.atan2(dy, dx)) % 360
    return COMPASS8[int((a + 22.5) // 45) % 8]


def load(name: str):
    return json.loads((GRID_DIR / name).read_text())


# --------------------------------------------------------------------------- array helpers

def shift(a: np.ndarray, dy: int, dx: int, fill=False) -> np.ndarray:
    """out[y, x] = a[y - dy, x - dx]; cells shifted in from outside get `fill`."""
    out = np.full_like(a, fill)
    h, w = a.shape
    out[max(dy, 0):h + min(dy, 0), max(dx, 0):w + min(dx, 0)] = a[max(-dy, 0):h + min(-dy, 0), max(-dx, 0):w + min(-dx, 0)]
    return out


def dilate(m: np.ndarray, n: int = 1) -> np.ndarray:
    for _ in range(n):
        r = m.copy()
        for dy, dx in NEIGH8:
            r |= shift(m, dy, dx)
        m = r
    return m


def erode(m: np.ndarray, n: int = 1) -> np.ndarray:
    for _ in range(n):
        r = m.copy()
        for dy, dx in NEIGH8:
            r &= shift(m, dy, dx)
        m = r
    return m


def label(mask: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """8-connected components (run-length union-find). Returns (labels, sizes); label 0 is background."""
    h, w = mask.shape
    pad = np.zeros((h, w + 2), np.int8)
    pad[:, 1:-1] = mask
    d = np.diff(pad, axis=1)
    sy, sx = np.nonzero(d == 1)
    _ey, ex = np.nonzero(d == -1)
    n = len(sy)
    parent = list(range(n))

    def find(a: int) -> int:
        root = a
        while parent[root] != root:
            root = parent[root]
        while parent[a] != root:
            parent[a], a = root, parent[a]
        return root

    rs = np.searchsorted(sy, np.arange(h + 1)).tolist()
    sxl, exl = sx.tolist(), ex.tolist()
    for y in range(1, h):
        a0, a1, b0, b1 = rs[y - 1], rs[y], rs[y], rs[y + 1]
        if a0 == a1 or b0 == b1:
            continue
        j = a0
        for i in range(b0, b1):
            s, e = sxl[i], exl[i]
            while j < a1 and exl[j] < s:  # previous-row run ends before this one starts (8-connected)
                j += 1
            k = j
            while k < a1 and sxl[k] <= e:
                ra, rb = find(i), find(k)
                if ra != rb:
                    parent[max(ra, rb)] = min(ra, rb)
                k += 1
    ids: dict[int, int] = {}
    lab = np.zeros((h, w), np.int32)
    syl = sy.tolist()
    for i in range(n):
        lab[syl[i], sxl[i]:exl[i]] = ids.setdefault(find(i), len(ids) + 1)
    return lab, np.bincount(lab.ravel(), minlength=len(ids) + 1)


def fill_from_neighbours(idx: np.ndarray, fill: np.ndarray, sources: np.ndarray) -> np.ndarray:
    """Grow colours from `sources` pixels into `fill` pixels; returns what could not be filled."""
    fill = fill.copy()
    while True:
        todo = fill.copy()
        for dy, dx in NEIGH8:
            take = todo & shift(sources & ~fill, dy, dx)
            if take.any():
                idx[take] = shift(idx, dy, dx)[take]
                todo &= ~take
        if (todo == fill).all():
            return todo
        fill = todo


def nearest(mask: np.ndarray, x: int, y: int, radius: int) -> tuple[int, int] | None:
    h, w = mask.shape
    x0, x1, y0, y1 = max(0, x - radius), min(w, x + radius + 1), max(0, y - radius), min(h, y + radius + 1)
    ys, xs = np.nonzero(mask[y0:y1, x0:x1])
    if len(xs) == 0:
        return None
    i = int(np.argmin((xs + x0 - x) ** 2 + (ys + y0 - y) ** 2))
    return int(xs[i] + x0), int(ys[i] + y0)


def bfs_distance(mask: np.ndarray, sources: np.ndarray) -> dict[int, int]:
    """Steps from `sources` along 8-connected `mask` pixels, keyed by flat index."""
    w = mask.shape[1]
    inside = set(np.flatnonzero(mask).tolist())
    dist = {p: 0 for p in np.flatnonzero(sources & mask).tolist()}
    q = collections.deque(dist)
    offs = [dy * w + dx for dy, dx in NEIGH8]
    while q:
        p = q.popleft()
        d = dist[p] + 1
        px = p % w
        for o in offs:
            n = p + o
            if n in inside and n not in dist and abs(n % w - px) <= 1:
                dist[n] = d
                q.append(n)
    return dist


# --------------------------------------------------------------------------- build

def build(out: sqlite3.Connection, hotzones: list[dict]) -> dict:
    legend = {k: v for k, v in load("terrain_legend.json").items() if not k.startswith("_")}
    rules = {k: v for k, v in load("terrain_rules.json").items() if not k.startswith("_")}
    regions = load("regions.json")["regions"]
    areas = load("areas.json")["areas"]
    waters = load("waters.json")
    extra_places = load("places.json")["places"]

    im = Image.open(IMAGE)
    idx = np.asarray(im).copy()
    pal = im.getpalette()
    h, w = idx.shape
    hex_of = {int(i): "%02x%02x%02x" % tuple(pal[3 * i:3 * i + 3]) for i in np.unique(idx)}
    idx_of = {v: k for k, v in hex_of.items()}
    colour_px = {hex_of[int(i)]: int(n) for i, n in zip(*np.unique(idx, return_counts=True))}
    unidentified = {c: n for c, n in colour_px.items() if c not in legend}

    kind_lut = np.full(256, LABEL, np.int8)  # unidentified colours are filled like labels
    for i, c in hex_of.items():
        if c in legend:
            kind_lut[i] = KINDS[legend[c]["kind"]]

    # 1. Labels: small enclosed black blobs are text; markers and label colours too. Fill them from
    #    the terrain around them (then from anything), so what stays black is true unknown.
    black = idx == idx_of["000000"]
    blab, bsizes = label(black)
    border = set(np.unique(np.concatenate([blab[0], blab[-1], blab[:, 0], blab[:, -1]])).tolist())
    small = bsizes < SMALL_BLACK
    small[0] = False
    small[list(border)] = False
    text = small[blab]
    fill = text | (kind_lut[idx] == LABEL)
    labels_filled = int(fill.sum())
    rest = fill_from_neighbours(idx, fill, kind_lut[idx] == TERRAIN)
    fill_from_neighbours(idx, rest, np.ones_like(rest))
    kind = kind_lut[idx]
    del blab, black, text, fill, rest

    # 2. Water: thick water is sea (or a lake); 1-2 px lines are rivers.
    water = kind == WATER
    sea = dilate(erode(water, 2), 2) & water
    river = water & ~sea
    slab, ssizes = label(sea)
    # Seas that run into each other (the Circle Sea opens into the Rim Ocean) are one connected body
    # of water, so each pixel takes the name of the nearest seed in its body of water.
    sea_names: list[str] = [""]
    seeds_by_comp: dict[int, list] = collections.defaultdict(list)
    unmatched: list[str] = []
    for s in waters["seas"]:
        p = nearest(sea, s["x"], s["y"], 60)
        if p:
            seeds_by_comp[int(slab[p[1], p[0]])].append((s["x"], s["y"], s["name"]))
        else:
            unmatched.append(f"sea {s['name']} at {s['x']},{s['y']}")
    sea_nm = np.zeros((h, w), np.int16)
    for comp in range(1, len(ssizes)):
        seeds = seeds_by_comp.get(comp)
        if not seeds:
            continue
        rows_any = np.flatnonzero(np.any(slab == comp, axis=1))
        y0, y1 = int(rows_any[0]), int(rows_any[-1]) + 1
        m = slab[y0:y1] == comp
        cols_any = np.flatnonzero(m.any(axis=0))
        x0, x1 = int(cols_any[0]), int(cols_any[-1]) + 1
        m = m[:, x0:x1]
        yy, xx = np.ogrid[y0:y1, x0:x1]
        best = np.full(m.shape, np.inf, np.float32)
        pick = np.zeros(m.shape, np.int16)
        for sx, sy, name in seeds:
            sea_names.append(name)
            d = ((xx - sx) ** 2 + (yy - sy) ** 2).astype(np.float32)
            closer = d < best
            best[closer] = d[closer]
            pick[closer] = len(sea_names) - 1
        sea_nm[y0:y1, x0:x1][m] = pick[m]
    sea_names += ["a lake", "the sea"]
    lake_id, open_sea_id = len(sea_names) - 2, len(sea_names) - 1
    unnamed = sea & (sea_nm == 0)
    if unnamed.any():
        small_comp = ssizes < 30000
        sea_nm[unnamed] = np.where(small_comp[slab[unnamed]], lake_id, open_sea_id)

    town = kind == TOWN
    rbridged = dilate(river, 1) & ~sea  # bridges the 1-px gaps where roads cross rivers
    # Rivers run through towns (the Ankh through Ankh-Morpork), so towns join river pieces together.
    rconn = (rbridged | dilate(town, 2)) & ~sea
    rlab, rsizes = label(rconn)
    river_names: dict[int, str] = {}
    for r in waters["rivers"]:
        if "rooms" in r:
            pos = out.execute("SELECT AVG(xpos), AVG(ypos) FROM rooms WHERE map_id = 99 AND room_short = ?",
                              (r["rooms"],)).fetchone()
            if pos[0] is None:
                unmatched.append(f"river {r['name']}: no rooms titled {r['rooms']}")
                continue
            x, y = int(pos[0]), int(pos[1])
        else:
            x, y = r["x"], r["y"]
        p = nearest(river, x, y, r.get("radius", 20))
        if p:
            river_names.setdefault(int(rlab[p[1], p[0]]), r["name"])
        else:
            unmatched.append(f"river {r['name']} near {x},{y}")
    to_sea = bfs_distance(rconn, dilate(sea, 1))

    # 2b. Terrain names: the wiki's names, chosen by region (terrain_rules.json, regions.json).
    reg_img = Image.new("L", (w, h), 0)
    draw = ImageDraw.Draw(reg_img)
    for i, r in enumerate(regions, start=1):
        draw.polygon([tuple(p) for p in r["polygon"]], fill=i)
    reg = np.asarray(reg_img)
    names: list[str] = [""]
    name_id: dict[str, int] = {}

    def nid(name: str) -> int:
        if name not in name_id:
            name_id[name] = len(names)
            names.append(name)
        return name_id[name]

    nreg = len(regions) + 1
    combo = idx.astype(np.int32) * nreg + reg
    combo_px = np.bincount(combo.ravel(), minlength=256 * nreg)
    lut = np.zeros(256 * nreg, np.int16)
    uncertain: collections.Counter = collections.Counter()
    for c, info in legend.items():
        if info["kind"] != "terrain" or c not in idx_of:
            continue
        cands = rules.get(c, [])
        for ri in range(nreg):
            count = int(combo_px[idx_of[c] * nreg + ri])
            if not count:
                continue
            rid = regions[ri - 1]["id"] if ri else "none"
            grp = regions[ri - 1]["group"] if ri else "none"
            match = [k for k in cands if rid in k["regions"] or grp in k["regions"]]
            if len(match) == 1:
                lut[idx_of[c] * nreg + ri] = nid(match[0]["name"])
            else:
                lut[idx_of[c] * nreg + ri] = nid(info["name"])
                if cands:
                    uncertain[(c, info["name"], rid)] += count
    tname = lut[combo]
    del combo
    area = np.zeros((h, w), np.int16)
    area_names: list[str] = [""]
    for a in areas:
        x1, y1, x2, y2 = a["box"]
        crop = idx[y1:y2, x1:x2] == idx_of.get(a["colour"], -1)
        p = nearest(crop, a["x"] - x1, a["y"] - y1, 200)
        if not p:
            unmatched.append(f"area {a['name']} near {a['x']},{a['y']}")
            continue
        alab, _ = label(crop)
        sel = alab == alab[p[1], p[0]]
        area_names.append(a["name"])
        area[y1:y2, x1:x2][sel] = len(area_names) - 1

    # 3. Places. Red town markers within a few miles of each other are one town. Each takes the name
    #    of the nearest Quow hot-zone label (ZONE_REACH), then places.json; unnamed ones are small
    #    settlements. Hot zones with no town marker nearby (the Oasis, Sandstone Rock, ...) are placed
    #    at their label. A road search stops at the first place it reaches, named or not.
    rooms99 = {rid: (x, y, t) for rid, x, y, t in out.execute(
        "SELECT id, xpos, ypos, room_short FROM rooms WHERE map_id = 99")}
    zones = [dict(z, name=PLACE_NAMES.get(z["name"], z["name"])) for z in hotzones]

    def rect_dist(z: dict, x: float, y: float) -> float:
        return math.hypot(max(z["x1"] - x, 0, x - z["x2"]), max(z["y1"] - y, 0, y - z["y2"]))

    clab, _csizes = label(dilate(town, 4))
    tys, txs = np.nonzero(town)
    tids = clab[tys, txs]
    order = np.argsort(tids, kind="stable")
    tys, txs, tids = tys[order], txs[order], tids[order]
    places: list[dict] = []
    target = np.zeros((h, w), np.int16)  # place index + 1, where a road search stops
    named_zones: set[str] = set()
    for t in np.unique(tids).tolist():
        lo, hi = np.searchsorted(tids, [t, t + 1])
        ys, xs = tys[lo:hi], txs[lo:hi]
        cx, cy = float(xs.mean()), float(ys.mean())
        z = min(zones, key=lambda z: (rect_dist(z, cx, cy), math.hypot(z["world_x"] - cx, z["world_y"] - cy)))
        best = rect_dist(z, cx, cy)
        name = z["name"] if best <= ZONE_REACH else None
        if name is None:
            near = [(math.hypot(e["x"] - cx, e["y"] - cy), e) for e in extra_places]
            near = [(d, e) for d, e in near if d <= e.get("radius", 6)]
            if near:
                name = min(near, key=lambda t: t[0])[1]["name"]
        if name:
            named_zones.add(name)
        places.append({"name": name, "x": cx, "y": cy, "town": True})
        # Every town, named or not, ends a road search: the closest town is what a road heads towards.
        bx0, by0 = max(0, int(xs.min()) - 2), max(0, int(ys.min()) - 2)
        bx1, by1 = min(w, int(xs.max()) + 3), min(h, int(ys.max()) + 3)
        local = np.zeros((by1 - by0, bx1 - bx0), bool)
        local[ys - by0, xs - bx0] = True
        tgt = target[by0:by1, bx0:bx1]
        tgt[dilate(local, 2) & (tgt == 0)] = len(places)
    for z in zones:
        if z["name"] in named_zones:
            continue
        x, y = z["world_x"], z["world_y"]
        places.append({"name": z["name"], "x": float(x), "y": float(y), "town": False})
        x0, y0 = max(0, int(z["x1"]) - 2), max(0, int(z["y1"]) - 2)
        tgt = target[y0:int(z["y2"]) + 3, x0:int(z["x2"]) + 3]
        tgt[tgt == 0] = len(places)

    # 4. Road names: each road pixel takes the title of the nearest map-99 room along the road.
    road = kind == ROAD
    road_title: dict[int, str] = {}
    q = collections.deque()
    for _rid, (x, y, title) in rooms99.items():
        p = nearest(road, int(x), int(y), 2)
        if p:
            f = p[1] * w + p[0]
            if f not in road_title:
                road_title[f] = title
                q.append(f)
    road_flat = set(np.flatnonzero(road).tolist())
    offs = [dy * w + dx for dy, dx in NEIGH8]
    while q:
        f = q.popleft()
        fx = f % w
        for o in offs:
            n = f + o
            if n in road_flat and n not in road_title and abs(n % w - fx) <= 1:
                road_title[n] = road_title[f]
                q.append(n)

    road_words = ("road", "way", "loop", "trail", "track", "path", "pass", "street", "route", "highway")

    def road_label(title: str | None) -> tuple[str | None, str]:
        """A road's name ("Kings road", "Leggit Loop") and kind; terrain titles ("Uberwald forest")
        and plain descriptions ("road through farmland") give no name."""
        if not title:
            return None, "road"
        low = title.lower()
        kind_word = "trail" if "trail" in low else "track" if "track" in low else "path" if "path" in low else "road"
        named = title[:1].isupper() and any(wd in low.split() or low.endswith(wd) for wd in road_words)
        return (title if named else None), kind_word

    unknown_flat = kind == UNKNOWN

    def follow_road(starts: list[int], box: tuple[int, int, int, int], skip: set[int]) -> tuple[str | None, int | None, bool]:
        """Search outward along the road from `starts` (outside the cell) to the first place that is
        not one of this cell's own places (`skip`). Returns (place, steps, False) when one is found,
        else (None, road pixels explored, whether it ran into unknown land or off the map)."""
        bx0, by0, bx1, by1 = box
        seen = set(starts)
        dq = collections.deque((s, 1) for s in starts)
        touched_unknown = False
        while dq:
            f, d = dq.popleft()
            if d > ROAD_SEARCH_LIMIT:
                break
            fx, fy = f % w, f // w
            t = int(target[fy, fx])
            if t and t - 1 not in skip:
                return places[t - 1]["name"] or UNNAMED, d, False
            for o in offs:
                n = f + o
                nx, ny = n % w, n // w
                if abs(nx - fx) > 1 or not (0 <= ny < h) or n in seen:
                    continue
                if bx0 <= nx < bx1 and by0 <= ny < by1:
                    continue
                tn = int(target[ny, nx])
                if tn and tn - 1 not in skip:
                    return places[tn - 1]["name"] or UNNAMED, d + 1, False
                if unknown_flat[ny, nx]:
                    touched_unknown = True
                if n in road_flat:
                    seen.add(n)
                    dq.append((n, d + 1))
            if fx in (0, w - 1) or fy in (0, h - 1):
                touched_unknown = True
        return None, len(seen), touched_unknown

    # 5. Cells.
    cols = math.ceil((w - ORIGIN_X) / CELL)
    rows = math.ceil((h - ORIGIN_Y) / CELL)
    start_col = (START[0] - ORIGIN_X) // CELL + 1
    start_row = (START[1] - ORIGIN_Y) // CELL + 1
    sea_adj = dilate(sea, 1)
    cells: list[tuple[int, int, str]] = []
    samples: dict[tuple[int, int], dict] = {}

    def crossings(mask: np.ndarray, x0: int, y0: int, x1: int, y1: int) -> list[list[tuple[int, int, list[int]]]]:
        """Pixels of `mask` on the cell's edge that continue outside it, grouped into crossings.
        Each crossing is a list of (x, y, outside-neighbour flat indices)."""
        ring: list[tuple[int, int]] = []
        ring += [(x, y0) for x in range(x0, x1)]
        ring += [(x1 - 1, y) for y in range(y0 + 1, y1)]
        ring += [(x, y1 - 1) for x in range(x1 - 2, x0 - 1, -1)]
        ring += [(x0, y) for y in range(y1 - 2, y0, -1)]
        hits: list[tuple[int, int, list[int]] | None] = []
        for x, y in ring:
            outside: list[int] = []
            if mask[y, x]:
                for dy, dx in NEIGH8:
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < w and 0 <= ny < h and not (x0 <= nx < x1 and y0 <= ny < y1) and mask[ny, nx]:
                        outside.append(ny * w + nx)
            hits.append((x, y, outside) if outside else None)
        groups: list[list] = []
        cur: list = []
        for hit in hits + [None]:
            if hit:
                cur.append(hit)
            elif cur:
                groups.append(cur)
                cur = []
        if len(groups) > 1 and hits and hits[0] and hits[-1]:  # the ring wraps around
            groups[0] = groups.pop() + groups[0]
        return groups

    for r in range(rows):
        y0 = ORIGIN_Y + r * CELL
        cy0, cy1 = max(0, y0), min(h, y0 + CELL)
        for c in range(cols):
            x0 = ORIGIN_X + c * CELL
            cx0, cx1 = max(0, x0), min(w, x0 + CELL)
            k = kind[cy0:cy1, cx0:cx1]
            total = CELL * CELL
            known = int((k != UNKNOWN).sum())
            if known == 0:
                continue
            ccx, ccy = x0 + CELL / 2 - 0.5, y0 + CELL / 2 - 0.5
            data: dict = {}
            unknown_pct = round(100 * (total - known) / total)
            if unknown_pct:
                data["u"] = unknown_pct
            # terrain
            tm = k == TERRAIN
            if tm.any():
                keys = (area[cy0:cy1, cx0:cx1][tm].astype(np.int32) << 16) | tname[cy0:cy1, cx0:cx1][tm].astype(np.int32)
                vals, counts = np.unique(keys, return_counts=True)
                terr = []
                for v, n in sorted(zip(vals.tolist(), counts.tolist()), key=lambda t: -t[1]):
                    pct = round(100 * n / total)
                    if pct < 5 and terr:
                        continue
                    item = {"n": names[v & 0xFFFF], "p": max(pct, 1)}
                    if v >> 16:
                        item["a"] = area_names[v >> 16]
                    terr.append(item)
                data["t"] = terr[:3]
            # seas and lakes
            sl = sea_nm[cy0:cy1, cx0:cx1]
            if sl.any():
                wv, wn = np.unique(sl[sl > 0], return_counts=True)
                ws = []
                for v, n in sorted(zip(wv.tolist(), wn.tolist()), key=lambda t: -t[1]):
                    pct = round(100 * n / total)
                    if pct < 3:
                        continue
                    ys, xs = np.nonzero(sl == v)
                    item = {"n": sea_names[v], "p": pct}
                    if pct < 70:
                        item["d"] = compass(xs.mean() + cx0 - ccx, ys.mean() + cy0 - ccy)
                    ws.append(item)
                if ws:
                    data["w"] = ws
            # places (one entry per name; a town's markers can be split)
            here = [i for i, p in enumerate(places) if cx0 <= p["x"] < cx1 and cy0 <= p["y"] < cy1]
            here_names = {places[i]["name"] for i in here if places[i]["name"]}
            skip = {i for i, p in enumerate(places) if i in here or (p["name"] and p["name"] in here_names)}
            ps, seen_names = [], set()
            for i in here:
                p = places[i]
                n = p["name"] or UNNAMED
                if n in seen_names:
                    continue
                seen_names.add(n)
                dx, dy = p["x"] - ccx, p["y"] - ccy
                ps.append({"n": n, "d": "centre" if math.hypot(dx, dy) < 4 else compass(dx, dy)})
            if ps:
                data["pl"] = ps
            # roads
            if road[cy0:cy1, cx0:cx1].any():
                rs = []
                for g in crossings(road, cx0, cy0, cx1, cy1):
                    gx = sum(p[0] for p in g) / len(g)
                    gy = sum(p[1] for p in g) / len(g)
                    starts = sorted({o for p in g for o in p[2]})
                    titles = collections.Counter(road_title.get(p[1] * w + p[0]) for p in g)
                    name, kw = road_label(titles.most_common(1)[0][0])
                    to, steps, unk = follow_road(starts, (cx0, cy0, cx1, cy1), skip)
                    if not to and not unk and steps < STUB:
                        continue  # a stub poking a few pixels past the edge, such as a quay into the sea
                    item = {"d": compass(gx - ccx, gy - ccy)}
                    if name:
                        item["n"] = name
                    if kw != "road":
                        item["k"] = kw
                    if to:
                        item["to"] = to
                    elif unk:
                        item["u"] = 1
                    else:
                        item["e"] = 1  # the road ends without reaching a town
                    rs.append(item)
                if rs:
                    data["r"] = rs
            # rivers
            if rbridged[cy0:cy1, cx0:cx1].any():
                by_river: dict[int, list] = collections.defaultdict(list)
                for g in crossings(rbridged, cx0, cy0, cx1, cy1):
                    gx = sum(p[0] for p in g) / len(g)
                    gy = sum(p[1] for p in g) / len(g)
                    comp = int(rlab[g[0][1], g[0][0]])
                    dist = min((to_sea.get(p[1] * w + p[0], 10 ** 9) for p in g), default=10 ** 9)
                    by_river[comp].append((dist, compass(gx - ccx, gy - ccy)))
                rv = []
                rl = rlab[cy0:cy1, cx0:cx1]
                for comp, xs_ in by_river.items():
                    if rsizes[comp] < 15:
                        continue
                    item = {"n": river_names.get(comp, "a river")}
                    in_cell = (rl == comp) & sea_adj[cy0:cy1, cx0:cx1]
                    if in_cell.any():
                        near_sea = sea_nm[cy0:cy1, cx0:cx1][dilate(in_cell, 1) & (sea_nm[cy0:cy1, cx0:cx1] > 0)]
                        item["mouth"] = sea_names[int(np.bincount(near_sea).argmax())] if near_sea.size else "the sea"
                        item["in"] = [d for _, d in xs_]
                    elif all(dist >= 10 ** 9 for dist, _ in xs_):
                        item["runs"] = [d for _, d in xs_]
                    else:
                        xs_.sort()
                        item["out"] = [xs_[0][1]]
                        item["in"] = [d for _, d in xs_[1:]]
                    rv.append(item)
                if rv:
                    data["v"] = rv
            js = json.dumps(data, separators=(",", ":"))
            cells.append((c + 1, r + 1, js))
            samples[(c + 1, r + 1)] = data

    # The grid is its own small file, so the page can open without the room database.
    # Cells are keyed "col,row"; missing cells are unknown.
    grid = {"cell": CELL, "cols": cols, "rows": rows, "originX": ORIGIN_X, "originY": ORIGIN_Y,
            "startCol": start_col, "startRow": start_row,
            "cells": {f"{c},{r}": json.loads(js) for c, r, js in cells}}
    body = json.dumps(grid, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    name = f"grid.{hashlib.sha256(body).hexdigest()[:12]}.json"
    for old in OUT_DIR.glob("grid.*.json"):
        if old.name != name:
            old.unlink()
    (OUT_DIR / name).write_bytes(body)

    write_report(cols, rows, start_col, start_row, colour_px, legend, unidentified, uncertain, unmatched,
                 places, river_names, sea_names, samples, labels_filled, area_names)
    return {"file": name, "bytes": len(body), "cells": len(cells)}


def cell_of(x: float, y: float) -> tuple[int, int]:
    return int((x - ORIGIN_X) // CELL) + 1, int((y - ORIGIN_Y) // CELL) + 1


def write_report(cols, rows, start_col, start_row, colour_px, legend, unidentified, uncertain, unmatched,
                 places, river_names, sea_names, samples, labels_filled, area_names) -> None:
    REPORT.parent.mkdir(exist_ok=True)
    L: list[str] = []
    L.append("Whole-Disc grid report (generated by scripts/build_grid.py; review with scripts/grid/*.json)")
    L.append("")
    L.append(f"Grid: {cols} columns x {rows} rows of {CELL} x {CELL} miles; start cell column {start_col}, row {start_row}.")
    L.append(f"Cells stored (not entirely unknown): {len(samples)}. Label/marker pixels filled: {labels_filled}.")
    L.append("")
    L.append("Colours:")
    for c, n in sorted(colour_px.items(), key=lambda t: -t[1]):
        info = legend.get(c)
        L.append(f"  #{c} {n:9d} px  " + (f"{info['kind']}: {info['name']}" if info else "UNIDENTIFIED (filled like a label)"))
    if unidentified:
        L.append("")
        L.append("Unidentified colours: " + ", ".join(f"#{c} ({n} px)" for c, n in unidentified.items()))
    L.append("")
    L.append("Uncertain terrain (no single wiki name for this colour in this region; default name used):")
    for (c, name, rid), n in sorted(uncertain.items(), key=lambda t: -t[1]):
        L.append(f"  #{c} in {rid}: {n} px, called '{name}'")
    if not uncertain:
        L.append("  none")
    L.append("")
    L.append("Named areas: " + ", ".join(area_names[1:]))
    L.append("Named rivers found: " + ", ".join(sorted(set(river_names.values()))))
    L.append("Named seas: " + ", ".join(n for n in sea_names[1:] if n not in ("a lake", "the sea")))
    if unmatched:
        L.append("Seeds that matched nothing: " + "; ".join(unmatched))
    L.append("")
    towns = [p for p in places if p["town"]]
    L.append(f"Town markers: {len(towns)} ({sum(1 for p in towns if not p['name'])} unnamed). Unnamed ones, to name in places.json:")
    for p in towns:
        if not p["name"]:  # shown as "a small settlement"
            c, r = cell_of(p["x"], p["y"])
            L.append(f"  x {p['x']:.0f}, y {p['y']:.0f} (column {c}, row {r})")
    L.append("")
    L.append("Named places: " + ", ".join(sorted({p["name"] for p in places if p["name"]})))
    L.append("")
    L.append("Sample cells:")
    where = {p["name"]: (p["x"], p["y"]) for p in places if p["name"]}
    for label_ in ["Ankh-Morpork", "Sto-Lat", "Holywood", "Djelibeybi", "Ephebe", "Ohulan-Cutash", "Lancre",
                   "Escrow", "Bes Pelargic", "the Hub", "top-left (unknown)"]:
        x, y = where.get(label_, {"the Hub": (2848, 3635), "top-left (unknown)": (40, 40)}.get(label_, (0, 0)))
        c, r = cell_of(x, y)
        L.append(f"  {label_}: column {c}, row {r}: {json.dumps(samples.get((c, r), 'unknown'))}")
    REPORT.write_text("\n".join(L) + "\n")
    # Every place, for scripts/mark_settlements.py (which draws the unnamed ones for a player to name).
    (REPORT.parent / "grid_places.json").write_text(json.dumps(
        [{"name": p["name"], "x": round(p["x"], 1), "y": round(p["y"], 1), "town": p["town"]} for p in places], indent=1) + "\n")
