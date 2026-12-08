/**
 * The whole-Disc grid, from public/data/grid.<hash>.json (scripts/build_grid.py). This small file is all
 * the page loads at start; the room database is only for the hidden room mode and is not loaded.
 */
import type { GridCellData, GridInfo } from "./types";

export interface GridFile extends GridInfo {
  /** Cells keyed "col,row"; a missing cell is unknown. */
  cells: Record<string, GridCellData>;
}

export class GridData {
  readonly info: GridInfo;

  constructor(private readonly file: GridFile) {
    const { cell, cols, rows, originX, originY, startCol, startRow } = file;
    this.info = { cell, cols, rows, originX, originY, startCol, startRow };
  }

  /** One square (columns and rows from 1), or null when it is all unknown. */
  cell(col: number, row: number): GridCellData | null {
    return this.file.cells[`${col},${row}`] ?? null;
  }

  /** Every place named on the grid (for checks such as "every description is used"). */
  placeNames(): Set<string> {
    const names = new Set<string>();
    for (const c of Object.values(this.file.cells)) for (const p of c.pl ?? []) names.add(p.n);
    return names;
  }
}

/** The data manifest: names of the current data files (written by scripts/build_db.py). */
export interface DataManifest {
  db: string;
  map?: string;
  grid?: string;
}

/** Fetch the manifest; offline, fall back to the copy the service worker keeps. */
export async function fetchManifest(): Promise<DataManifest> {
  const res = await fetch(new URL("data/manifest.json", document.baseURI).href, { cache: "no-cache" });
  if (!res.ok) throw new Error(`Could not load the map index (${res.status}).`);
  return (await res.json()) as DataManifest;
}

/** Load the grid named in the manifest. */
export async function loadGrid(): Promise<GridData> {
  const manifest = await fetchManifest();
  if (!manifest.grid) throw new Error("The map data has no grid.");
  const res = await fetch(new URL(`data/${manifest.grid}`, document.baseURI).href);
  if (!res.ok) throw new Error(`Could not download the map (${res.status}).`);
  return new GridData((await res.json()) as GridFile);
}
