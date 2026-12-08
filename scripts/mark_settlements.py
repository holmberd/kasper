#!/usr/bin/env python3
"""
Draws the unnamed town markers ("small settlements") on Quow's whole-Disc map so a player can name them.

Run after `npm run data` (which writes reports/grid_places.json). Writes reports/settlements/:
  overview.png        the whole map, small, with the close-up areas A, B, C... outlined
  A.png, B.png, ...   close-ups: each unnamed settlement in a yellow box (S1, S2, ...), named places in white
  settlements.txt     every label with its position, the nearest named place, and nearby room titles

Names go into scripts/grid/places.json as {"name": ..., "x": ..., "y": ...}; then rebuild with `npm run data`.
"""
from __future__ import annotations

import json
import math
import sqlite3
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

import build_grid

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "reports" / "settlements"
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"

# Close-up areas (x1, y1, x2, y2 in map pixels = miles). Every unnamed settlement must fall in one.
AREAS = {
    "A": ("northern Klatch", (0, 2800, 1000, 3800)),
    "B": ("southern Klatch and the south coast", (0, 3800, 1100, 4750)),
    "C": ("the Sto Plains", (900, 3300, 1800, 4000)),
    "D": ("south of the Sto Plains", (1100, 4000, 1900, 4800)),
    "E": ("the Ramtops and Uberwald", (1900, 3300, 2700, 4900)),
    "F": ("east of Uberwald", (2850, 3950, 3450, 4950)),
}


def font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    try:
        return ImageFont.truetype(FONT, size)
    except OSError:
        return ImageFont.load_default()


def main() -> None:
    places = json.loads((ROOT / "reports" / "grid_places.json").read_text())
    unnamed = sorted((p for p in places if p["town"] and not p["name"]), key=lambda p: (p["x"], p["y"]))
    named = [p for p in places if p["name"]]
    manifest = json.loads((ROOT / "public" / "data" / "manifest.json").read_text())
    db = sqlite3.connect(f"file:{ROOT / 'public' / 'data' / manifest['db']}?mode=ro", uri=True)
    rooms = db.execute("SELECT xpos, ypos, room_short FROM rooms WHERE map_id = 99").fetchall()
    im = Image.open(build_grid.IMAGE).convert("RGB")
    OUT.mkdir(parents=True, exist_ok=True)

    for s in unnamed:
        s["area"] = next((k for k, (_t, (x1, y1, x2, y2)) in AREAS.items() if x1 <= s["x"] < x2 and y1 <= s["y"] < y2), None)
        if s["area"] is None:
            raise SystemExit(f"settlement at {s['x']}, {s['y']} is in no close-up area; add one to AREAS")
    # Numbered image by image, in reading order (north to south, then west to east, in 100-mile bands).
    order = list(AREAS)
    unnamed.sort(key=lambda s: (order.index(s["area"]), int(s["y"] // 100), s["x"]))
    for i, s in enumerate(unnamed, start=1):
        s["id"] = f"S{i}"

    # Close-ups.
    for key, (title, (x1, y1, x2, y2)) in AREAS.items():
        crop = im.crop((x1, y1, x2, y2))
        scale = min(3.0, 1800 / max(x2 - x1, y2 - y1))
        crop = crop.resize((round((x2 - x1) * scale), round((y2 - y1) * scale)), Image.NEAREST)
        d = ImageDraw.Draw(crop)
        small, big = font(15), font(20)
        for p in named:
            if x1 <= p["x"] < x2 and y1 <= p["y"] < y2:
                px, py = (p["x"] - x1) * scale, (p["y"] - y1) * scale
                d.text((px + 6, py - 8), p["name"], font=small, fill="white", stroke_width=3, stroke_fill="black")
        for s in unnamed:
            if s["area"] != key:
                continue
            px, py = (s["x"] - x1) * scale, (s["y"] - y1) * scale
            d.ellipse((px - 9, py - 9, px + 9, py + 9), outline="yellow", width=3)
            tw = d.textlength(s["id"], font=big)
            bx, by = px + 11, py - 30
            d.rectangle((bx - 3, by - 2, bx + tw + 3, by + 24), fill="yellow", outline="black")
            d.text((bx, by), s["id"], font=big, fill="black")
        d.rectangle((0, 0, 640, 30), fill="black")
        d.text((8, 4), f"{key}: {title} (x {x1}-{x2}, y {y1}-{y2})", font=big, fill="white")
        crop.save(OUT / f"{key}.png")

    # Overview with the close-up areas outlined.
    ov_scale = 0.3
    ov = im.resize((round(im.width * ov_scale), round(im.height * ov_scale)), Image.BILINEAR)
    d = ImageDraw.Draw(ov)
    for key, (_t, (x1, y1, x2, y2)) in AREAS.items():
        r = [v * ov_scale for v in (x1, y1, x2, y2)]
        d.rectangle(r, outline="yellow", width=3)
        d.text((r[0] + 6, r[1] + 4), key, font=font(28), fill="yellow", stroke_width=3, stroke_fill="black")
    ov.save(OUT / "overview.png")

    # The list.
    lines = [
        "Unnamed town markers on Quow's whole-Disc map (one pixel = one mile; x grows east, y grows south).",
        "Reply with S-number = name, for example: S12 = Pseudopolis. Leave out any you don't know.",
        "",
    ]
    for key, (title, _box) in AREAS.items():
        lines.append(f"Image {key}.png: {title}")
        for s in (s for s in unnamed if s["area"] == key):
            near = min(named, key=lambda p: math.hypot(p["x"] - s["x"], p["y"] - s["y"]))
            dist = math.hypot(near["x"] - s["x"], near["y"] - s["y"])
            where = build_grid.compass(s["x"] - near["x"], s["y"] - near["y"])
            col, row = build_grid.cell_of(s["x"], s["y"])
            titles: list[str] = []
            for x, y, t in sorted(rooms, key=lambda r: math.hypot(r[0] - s["x"], r[1] - s["y"])):
                if math.hypot(x - s["x"], y - s["y"]) > 30 or len(titles) >= 4:
                    break
                if t not in titles and t != "road":
                    titles.append(t)
            hint = f" Nearby room titles: {'; '.join(titles)}." if titles else ""
            lines.append(f"  {s['id']}: x {s['x']:.0f}, y {s['y']:.0f} (row {row}, column {col}), "
                         f"{dist:.0f} miles {where} of {near['name']}.{hint}")
        lines.append("")
    (OUT / "settlements.txt").write_text("\n".join(lines))
    print(f"Wrote {len(unnamed)} settlements to {OUT.relative_to(ROOT)}/")


if __name__ == "__main__":
    main()
