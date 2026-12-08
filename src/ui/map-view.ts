/**
 * The map picture (`map on`): Quow's whole-Disc map around the current grid square, with the grid
 * drawn over it and the current square outlined. For sighted helpers; the answers say the same in
 * words. A canvas with role="img" and a label, never focusable, so the input box stays the only control.
 */
import type { GridInfo } from "../data/types";

/** Squares shown either side of the current one. */
const AROUND_X = 5;
const AROUND_Y = 4;
/** Canvas pixels per map pixel (one mile). */
const SCALE = 2;

export interface GridView {
  info: GridInfo;
  col: number;
  row: number;
}

async function mapFileName(): Promise<string | null> {
  const url = new URL("data/manifest.json", document.baseURI).href;
  try {
    const res = await fetch(url, { cache: "no-cache" });
    if (res.ok) return ((await res.json()) as { map?: string }).map ?? null;
  } catch {
    // Offline: the database worker keeps a copy of the manifest in the Cache API (secure pages only).
  }
  try {
    const hit = typeof caches !== "undefined" ? await caches.match(url) : undefined;
    return hit ? (((await hit.json()) as { map?: string }).map ?? null) : null;
  } catch {
    return null;
  }
}

export class MapView {
  private image: Promise<HTMLImageElement | null> | null = null;

  constructor(
    private readonly figure: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    private readonly caption: HTMLElement,
  ) {}

  private loadImage(): Promise<HTMLImageElement | null> {
    this.image ??= mapFileName().then(
      (name) =>
        name
          ? new Promise<HTMLImageElement | null>((resolve) => {
              const img = new Image();
              img.onload = () => resolve(img);
              img.onerror = () => resolve(null);
              img.src = new URL(`data/${name}`, document.baseURI).href;
            })
          : null,
    );
    return this.image;
  }

  /** Show and redraw for the current square, or hide. */
  async update(view: GridView | null, show: boolean): Promise<void> {
    if (!show || !view) {
      this.figure.hidden = true;
      return;
    }
    const img = await this.loadImage();
    const { info, col, row } = view;
    const label = `Map picture: row ${row} of ${info.rows}, column ${col} of ${info.cols}, outlined in yellow.`;
    this.figure.hidden = false;
    this.canvas.setAttribute("aria-label", label);
    this.caption.textContent = img
      ? `Your square, row ${row}, column ${col}, is outlined in yellow. Each square is ${info.cell} miles across.`
      : "The map picture could not be loaded.";

    const cell = info.cell * SCALE;
    const w = (AROUND_X * 2 + 1) * cell;
    const h = (AROUND_Y * 2 + 1) * cell;
    this.canvas.width = w;
    this.canvas.height = h;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);

    // Map pixels covered by the window; only the part on the image is drawn, the rest stays black.
    const firstCol = col - AROUND_X;
    const firstRow = row - AROUND_Y;
    const mx = info.originX + (firstCol - 1) * info.cell;
    const my = info.originY + (firstRow - 1) * info.cell;
    if (img) {
      const sx = Math.max(0, mx);
      const sy = Math.max(0, my);
      const ex = Math.min(img.naturalWidth, mx + w / SCALE);
      const ey = Math.min(img.naturalHeight, my + h / SCALE);
      if (ex > sx && ey > sy) {
        ctx.drawImage(img, sx, sy, ex - sx, ey - sy, (sx - mx) * SCALE, (sy - my) * SCALE, (ex - sx) * SCALE, (ey - sy) * SCALE);
      }
    }

    // Grid lines for squares inside the grid.
    ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= AROUND_X * 2 + 1; i++) {
      const c = firstCol + i;
      if (c < 1 || c > info.cols + 1) continue;
      ctx.beginPath();
      ctx.moveTo(i * cell + 0.5, 0);
      ctx.lineTo(i * cell + 0.5, h);
      ctx.stroke();
    }
    for (let j = 0; j <= AROUND_Y * 2 + 1; j++) {
      const r = firstRow + j;
      if (r < 1 || r > info.rows + 1) continue;
      ctx.beginPath();
      ctx.moveTo(0, j * cell + 0.5);
      ctx.lineTo(w, j * cell + 0.5);
      ctx.stroke();
    }

    // The current square: a black and yellow outline that shows on any terrain.
    const x = AROUND_X * cell;
    const y = AROUND_Y * cell;
    ctx.fillStyle = "rgba(255, 230, 0, 0.18)";
    ctx.fillRect(x, y, cell, cell);
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#000";
    ctx.strokeRect(x + 1, y + 1, cell - 2, cell - 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#ffe600";
    ctx.strokeRect(x + 1, y + 1, cell - 2, cell - 2);
  }
}
