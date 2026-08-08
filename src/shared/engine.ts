import { passesExhibitionFilter, type ExhibitionFilterMode } from './moderationFilter.js';
import type { ImageItem, Placements, TransitionPreset } from './schemas.js';

export type InputPoint = {
  x: number;
  y: number;
  source: 'debug_mouse' | 'kinect_websocket';
  raw?: { xRaw?: number; yRaw?: number; cameraX?: number; cameraZ?: number };
};

type Candidate = { image: ImageItem; x: number; y: number; distance: number; score: number };

type EngineOptions = {
  input: InputPoint;
  images: ImageItem[];
  preset: TransitionPreset;
  currentImageId?: string;
  exhibitionFilterMode?: ExhibitionFilterMode;
  placements?: Placements;
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export function smoothInput(prev: InputPoint | undefined, next: InputPoint, factor: number): InputPoint {
  if (!prev) return { ...next, x: clamp01(next.x), y: clamp01(next.y) };
  const f = clamp01(factor);
  return {
    ...next,
    x: clamp01(prev.x * f + next.x * (1 - f)),
    y: clamp01(prev.y * f + next.y * (1 - f))
  };
}

type PlacedImage = { image: ImageItem; col: number; row: number };

type LayoutOptions = {
  enabledOnly?: boolean;
  exhibitionFilterMode?: ExhibitionFilterMode;
  placements?: Placements;
};

function placedImagesForGrid(images: ImageItem[], options: LayoutOptions = {}): PlacedImage[] {
  const exhibitionFilterMode = options.exhibitionFilterMode ?? 'unrestricted';
  const enabledOnly = options.enabledOnly ?? true;
  const placements = options.placements ?? {};
  const byId = new Map(images.map((img) => [img.id, img] as const));
  const placed: PlacedImage[] = [];

  for (const [imageId, slot] of Object.entries(placements)) {
    const image = byId.get(imageId);
    if (!image) continue;
    if (enabledOnly && !image.enabled) continue;
    if (!passesExhibitionFilter(image, exhibitionFilterMode)) continue;
    if (slot.col < 0 || slot.row < 0) continue;
    placed.push({ image, col: slot.col, row: slot.row });
  }

  return placed.sort((a, b) => a.image.id.localeCompare(b.image.id));
}

function gridDimsForPlacements(placed: PlacedImage[], minSide = 1) {
  if (placed.length === 0) {
    const side = Math.max(1, minSide);
    return { cols: side, rows: side, cells: side * side };
  }
  let maxCol = 0;
  let maxRow = 0;
  for (const entry of placed) {
    maxCol = Math.max(maxCol, entry.col);
    maxRow = Math.max(maxRow, entry.row);
  }
  const side = Math.max(1, minSide, Math.ceil(Math.sqrt(placed.length)), maxCol + 1, maxRow + 1);
  return { cols: side, rows: side, cells: side * side };
}

/** Map position helper (normalized cell center). */
export function themeMapPosition(xScore: number, yScore: number) {
  return { x: clamp01(xScore), y: clamp01(yScore) };
}

function anchorDistanceSq(ax: number, ay: number, bx: number, by: number) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function cellCenter(cellIndex: number, cols: number, rows: number) {
  const col = cellIndex % cols;
  const row = Math.floor(cellIndex / cols);
  return { x: (col + 0.5) / cols, y: (row + 0.5) / rows };
}

function cellCenterAt(col: number, row: number, cols: number, rows: number) {
  return { x: (col + 0.5) / cols, y: (row + 0.5) / rows };
}

/** Assign virtual grid cells from explicit anchors, balancing equal area per image. */
function assignImageCellsFromAnchors(n: number, anchors: Array<{ x: number; y: number }>, cols: number, rows: number) {
  if (n === 0) {
    return { cols, rows, ownerByCell: [] as number[] };
  }
  const cells = cols * rows;
  const quotas = Array.from({ length: n }, (_, index) => Math.floor(cells / n) + (index < cells % n ? 1 : 0));

  const ownerByCell = new Array<number>(cells);
  for (let cellIndex = 0; cellIndex < cells; cellIndex += 1) {
    const center = cellCenter(cellIndex, cols, rows);
    let bestOwner = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let ownerIndex = 0; ownerIndex < n; ownerIndex += 1) {
      const anchor = anchors[ownerIndex]!;
      const distance = anchorDistanceSq(center.x, center.y, anchor.x, anchor.y);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestOwner = ownerIndex;
      }
    }
    ownerByCell[cellIndex] = bestOwner;
  }

  const countOwners = () => {
    const counts = new Array<number>(n).fill(0);
    ownerByCell.forEach((owner) => {
      counts[owner] += 1;
    });
    return counts;
  };

  let counts = countOwners();
  let guard = 0;
  while (guard < cells * n * 4) {
    guard += 1;
    let overfull = -1;
    let underfull = -1;
    for (let ownerIndex = 0; ownerIndex < n; ownerIndex += 1) {
      if (counts[ownerIndex]! > quotas[ownerIndex]!) overfull = ownerIndex;
      if (counts[ownerIndex]! < quotas[ownerIndex]!) underfull = ownerIndex;
    }
    if (overfull < 0 || underfull < 0) break;

    let bestCell = -1;
    let bestGain = Number.POSITIVE_INFINITY;
    for (let cellIndex = 0; cellIndex < cells; cellIndex += 1) {
      if (ownerByCell[cellIndex] !== overfull) continue;
      const center = cellCenter(cellIndex, cols, rows);
      const from = anchorDistanceSq(center.x, center.y, anchors[overfull]!.x, anchors[overfull]!.y);
      const to = anchorDistanceSq(center.x, center.y, anchors[underfull]!.x, anchors[underfull]!.y);
      const gain = to - from;
      if (gain < bestGain) {
        bestGain = gain;
        bestCell = cellIndex;
      }
    }
    if (bestCell < 0) break;
    ownerByCell[bestCell] = underfull;
    counts = countOwners();
  }

  return { cols, rows, ownerByCell };
}

function buildLayoutGrid(
  placed: PlacedImage[],
  minSide = 1
): {
  cols: number;
  rows: number;
  ownerByCell: number[];
  primaryByOwner: number[];
  anchors: Array<{ x: number; y: number }>;
} {
  if (placed.length === 0) {
    const { cols, rows } = gridDimsForPlacements([], minSide);
    return {
      cols,
      rows,
      ownerByCell: [],
      primaryByOwner: [],
      anchors: []
    };
  }

  const { cols, rows } = gridDimsForPlacements(placed, minSide);
  const primaryByOwner = placed.map((entry) => entry.row * cols + entry.col);
  const anchors = placed.map((entry) => cellCenterAt(entry.col, entry.row, cols, rows));
  const { ownerByCell } = assignImageCellsFromAnchors(placed.length, anchors, cols, rows);
  return { cols, rows, ownerByCell, primaryByOwner, anchors };
}

/** Layout positions used for selection and monitor display (centroids of virtual selection cells). */
export function getThemeSelectionLayout(
  images: ImageItem[],
  exhibitionFilterMode: ExhibitionFilterMode = 'unrestricted',
  layoutOptions?: { includeDisabled?: boolean; placements?: Placements }
): Map<string, { x: number; y: number }> {
  const placed = placedImagesForGrid(images, {
    enabledOnly: !layoutOptions?.includeDisabled,
    exhibitionFilterMode,
    placements: layoutOptions?.placements
  });
  if (placed.length === 0) return new Map();
  const { cols, rows, ownerByCell } = buildLayoutGrid(placed);
  const sums = new Map<string, { x: number; y: number; n: number }>();
  ownerByCell.forEach((owner, cellIndex) => {
    const img = placed[owner]?.image;
    if (!img) return;
    const c = cellCenter(cellIndex, cols, rows);
    const prev = sums.get(img.id) ?? { x: 0, y: 0, n: 0 };
    sums.set(img.id, { x: prev.x + c.x, y: prev.y + c.y, n: prev.n + 1 });
  });
  const out = new Map<string, { x: number; y: number }>();
  sums.forEach((v, id) => out.set(id, { x: v.x / v.n, y: v.y / v.n }));
  return out;
}

export type ThemeLayoutEntry = {
  x: number;
  y: number;
  xScore: number;
  yScore: number;
  rank: number;
  col: number;
  row: number;
  cols: number;
  rows: number;
  manual: boolean;
};

/** Manual placement map positions for images on the active grid. */
export function getThemeLayoutEntries(
  images: ImageItem[],
  options?: {
    includeDisabled?: boolean;
    exhibitionFilterMode?: ExhibitionFilterMode;
    placements?: Placements;
    minSide?: number;
  }
): Map<string, ThemeLayoutEntry> {
  const minSide = options?.minSide ?? 1;
  const placed = placedImagesForGrid(images, {
    enabledOnly: !options?.includeDisabled,
    exhibitionFilterMode: options?.exhibitionFilterMode ?? 'unrestricted',
    placements: options?.placements
  });
  if (placed.length === 0) {
    return new Map();
  }

  const { cols, rows, primaryByOwner, anchors } = buildLayoutGrid(placed, minSide);
  const out = new Map<string, ThemeLayoutEntry>();

  placed.forEach((entry, rank) => {
    const cellIndex = primaryByOwner[rank] ?? -1;
    const pos = cellIndex >= 0 ? cellCenter(cellIndex, cols, rows) : anchors[rank]!;
    out.set(entry.image.id, {
      x: pos.x,
      y: pos.y,
      xScore: entry.col / Math.max(1, cols),
      yScore: entry.row / Math.max(1, rows),
      rank,
      col: entry.col,
      row: entry.row,
      cols,
      rows,
      manual: true
    });
  });
  return out;
}

/**
 * Resolve grid dimensions even when empty or when only placements matter.
 * When no images are placed, returns a default square for drop targets.
 */
export function resolveGridMeta(
  images: ImageItem[],
  placements: Placements,
  options?: { includeDisabled?: boolean; exhibitionFilterMode?: ExhibitionFilterMode; minSide?: number }
): { cols: number; rows: number } {
  const minSide = options?.minSide ?? 1;
  const placed = placedImagesForGrid(images, {
    enabledOnly: !options?.includeDisabled,
    exhibitionFilterMode: options?.exhibitionFilterMode ?? 'unrestricted',
    placements
  });
  const { cols, rows } = gridDimsForPlacements(placed, minSide);
  return { cols, rows };
}

/** Swap two images' display slots. */
export function swapImageLayoutSlots(
  placements: Placements,
  layout: Map<string, ThemeLayoutEntry>,
  sourceId: string,
  targetId: string
): Placements {
  if (sourceId === targetId) return placements;
  const source = layout.get(sourceId);
  const target = layout.get(targetId);
  if (!source || !target) return placements;
  return {
    ...placements,
    [sourceId]: { col: target.col, row: target.row },
    [targetId]: { col: source.col, row: source.row }
  };
}

/**
 * Move a placed image to a grid cell. If another image occupies that slot, swap;
 * if the cell is empty, move the source.
 */
export function moveImageToLayoutSlot(
  placements: Placements,
  layout: Map<string, ThemeLayoutEntry>,
  sourceId: string,
  col: number,
  row: number
): Placements {
  const source = layout.get(sourceId);
  if (!source) return placements;
  if (col < 0 || row < 0 || col >= source.cols || row >= source.rows) return placements;
  if (source.col === col && source.row === row) return placements;

  let occupantId: string | undefined;
  for (const [id, entry] of layout) {
    if (id !== sourceId && entry.col === col && entry.row === row) {
      occupantId = id;
      break;
    }
  }
  if (occupantId) return swapImageLayoutSlots(placements, layout, sourceId, occupantId);

  return {
    ...placements,
    [sourceId]: { col, row }
  };
}

/** Place an unplaced library image onto a cell (swap if occupied). */
export function placeImageOnGrid(
  placements: Placements,
  layout: Map<string, ThemeLayoutEntry>,
  imageId: string,
  col: number,
  row: number,
  cols: number,
  rows: number
): Placements {
  if (col < 0 || row < 0 || col >= cols || row >= rows) return placements;
  if (placements[imageId]) {
    return moveImageToLayoutSlot(placements, layout, imageId, col, row);
  }

  let occupantId: string | undefined;
  for (const [id, entry] of layout) {
    if (entry.col === col && entry.row === row) {
      occupantId = id;
      break;
    }
  }

  const next = { ...placements, [imageId]: { col, row } };
  if (!occupantId) return next;

  // Occupant keeps a slot only if we displace — swap means occupant takes nowhere unless it had a place;
  // for place-from-library onto occupied cell: swap would need the new image to take the cell and
  // the old one to leave — but swap with unplaced doesn't make sense. Replace: remove occupant from cell.
  const withoutOccupant = { ...next };
  delete withoutOccupant[occupantId];
  withoutOccupant[imageId] = { col, row };
  return withoutOccupant;
}

/** Remove an image from the grid; it remains in the shared library. */
export function removeImageFromGrid(placements: Placements, imageId: string): Placements {
  if (!placements[imageId]) return placements;
  const next = { ...placements };
  delete next[imageId];
  return next;
}

/** List primary grid cells that currently have no image tile. */
export function listEmptyLayoutCells(
  layout: Map<string, ThemeLayoutEntry>,
  cols?: number,
  rows?: number
): Array<{ col: number; row: number }> {
  const first = layout.values().next().value as ThemeLayoutEntry | undefined;
  const gridCols = cols ?? first?.cols ?? 0;
  const gridRows = rows ?? first?.rows ?? 0;
  if (gridCols <= 0 || gridRows <= 0) return [];
  const occupied = new Set<string>();
  for (const entry of layout.values()) {
    occupied.add(`${entry.col},${entry.row}`);
  }
  const empty: Array<{ col: number; row: number }> = [];
  for (let row = 0; row < gridRows; row += 1) {
    for (let col = 0; col < gridCols; col += 1) {
      if (!occupied.has(`${col},${row}`)) empty.push({ col, row });
    }
  }
  return empty;
}

/** Drop placements for missing images or cells outside the current grid. */
export function sanitizePlacements(
  placements: Placements,
  imageIds: Set<string>,
  cols: number,
  rows: number
): Placements {
  const next: Placements = {};
  const occupied = new Set<string>();
  for (const [id, slot] of Object.entries(placements)) {
    if (!imageIds.has(id)) continue;
    if (slot.col < 0 || slot.row < 0 || slot.col >= cols || slot.row >= rows) continue;
    const key = `${slot.col},${slot.row}`;
    if (occupied.has(key)) continue;
    occupied.add(key);
    next[id] = slot;
  }
  return next;
}

/** @deprecated Use sanitizePlacements */
export const sanitizeLayoutOverrides = sanitizePlacements;

export type ThemeSelectionGrid = {
  cols: number;
  rows: number;
  ownerByCell: number[];
  ranked: Array<{ image: ImageItem }>;
};

/** Virtual selection grid used by the engine (equal-area territories). */
export function getThemeSelectionGrid(
  images: ImageItem[],
  options?: {
    includeDisabled?: boolean;
    exhibitionFilterMode?: ExhibitionFilterMode;
    placements?: Placements;
  }
): ThemeSelectionGrid | undefined {
  const placed = placedImagesForGrid(images, {
    enabledOnly: !options?.includeDisabled,
    exhibitionFilterMode: options?.exhibitionFilterMode ?? 'unrestricted',
    placements: options?.placements
  });
  if (placed.length === 0) return undefined;
  const { cols, rows, ownerByCell } = buildLayoutGrid(placed);
  return { cols, rows, ownerByCell, ranked: placed.map((p) => ({ image: p.image })) };
}

export type ThemeSelectionTerritory = {
  left: number;
  top: number;
  width: number;
  height: number;
};

/** Equal-area map regions for each image (matches the live selection grid). */
export function getThemeSelectionTerritories(
  images: ImageItem[],
  exhibitionFilterMode: ExhibitionFilterMode = 'unrestricted',
  layoutOptions?: { includeDisabled?: boolean; placements?: Placements }
): Map<string, ThemeSelectionTerritory> {
  const grid = getThemeSelectionGrid(images, {
    exhibitionFilterMode,
    includeDisabled: layoutOptions?.includeDisabled,
    placements: layoutOptions?.placements
  });
  if (!grid) return new Map();

  const { cols, rows, ownerByCell, ranked } = grid;
  const cellsByOwner = new Map<number, number[]>();
  ownerByCell.forEach((owner, cellIndex) => {
    const list = cellsByOwner.get(owner) ?? [];
    list.push(cellIndex);
    cellsByOwner.set(owner, list);
  });

  const out = new Map<string, ThemeSelectionTerritory>();
  ranked.forEach((entry, ownerIndex) => {
    const owned = cellsByOwner.get(ownerIndex);
    if (!owned?.length) return;

    let minCol = cols;
    let maxCol = 0;
    let minRow = rows;
    let maxRow = 0;
    for (const cellIndex of owned) {
      const col = cellIndex % cols;
      const row = Math.floor(cellIndex / cols);
      minCol = Math.min(minCol, col);
      maxCol = Math.max(maxCol, col);
      minRow = Math.min(minRow, row);
      maxRow = Math.max(maxRow, row);
    }

    out.set(entry.image.id, {
      left: minCol / cols,
      top: 1 - (maxRow + 1) / rows,
      width: (maxCol - minCol + 1) / cols,
      height: (maxRow - minRow + 1) / rows
    });
  });
  return out;
}

export function selectNearestImage(opts: EngineOptions): { selectedImageId?: string; candidates: Candidate[] } {
  const {
    images,
    input,
    preset,
    currentImageId,
    exhibitionFilterMode = 'unrestricted',
    placements
  } = opts;
  const placed = placedImagesForGrid(images, { enabledOnly: true, exhibitionFilterMode, placements });
  if (placed.length === 0) return { selectedImageId: undefined, candidates: [] };
  const { cols, rows, ownerByCell } = buildLayoutGrid(placed);

  const px = clamp01(input.x);
  const py = clamp01(input.y);
  const cellX = Math.min(cols - 1, Math.floor(px * cols));
  const cellY = Math.min(rows - 1, Math.floor(py * rows));
  const selectedCell = cellY * cols + cellX;
  const selectedOwner = ownerByCell[selectedCell] ?? 0;
  const selectedFromGrid = placed[selectedOwner]?.image.id;

  const cellsPerImage = new Map<string, number[]>();
  ownerByCell.forEach((owner, cellIndex) => {
    const id = placed[owner]?.image.id;
    if (!id) return;
    const list = cellsPerImage.get(id) ?? [];
    list.push(cellIndex);
    cellsPerImage.set(id, list);
  });

  const layout = getThemeSelectionLayout(images, exhibitionFilterMode, { placements });
  const candidates: Candidate[] = placed
    .map(({ image }) => {
      const pos = layout.get(image.id);
      const ownedCells = cellsPerImage.get(image.id);
      if (!pos || !ownedCells || ownedCells.length === 0) return undefined;
      let minDistance = Number.POSITIVE_INFINITY;
      for (const cellIndex of ownedCells) {
        const c = cellCenter(cellIndex, cols, rows);
        const dx = px - c.x;
        const dy = py - c.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < minDistance) minDistance = d;
      }
      const snapBias = preset.snapStrength * (1 - minDistance);
      return { image, x: pos.x, y: pos.y, distance: minDistance, score: minDistance - snapBias };
    })
    .filter((c): c is Candidate => Boolean(c))
    .sort((a, b) => a.score - b.score);
  if (candidates.length === 0) return { selectedImageId: undefined, candidates: [] };
  const best = candidates.find((c) => c.image.id === selectedFromGrid) ?? candidates[0]!;
  if (!currentImageId) return { selectedImageId: best.image.id, candidates };
  const current = candidates.find((c) => c.image.id === currentImageId);
  if (!current) return { selectedImageId: best.image.id, candidates };
  const shouldSwitch = best.image.id !== currentImageId && current.score - best.score > preset.imageSelectionHysteresis;
  return { selectedImageId: shouldSwitch ? best.image.id : currentImageId, candidates };
}
