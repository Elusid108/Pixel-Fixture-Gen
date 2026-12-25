import { BOARD_WIDTHS, type BoardWidth } from '../../skadis/board';

/**
 * M8 SKÅDIS wall: the editable design. Boards sit on one wall (x right, y up, mm), and every
 * light names the board and slot it hangs on, so it moves with its board. Outlines, hooks,
 * pixels, data order and clashes are derived by `layoutSkadis`.
 */

export interface SkBoard {
  id: string;
  /** Bottom-left corner on the wall. */
  x: number;
  y: number;
  w: BoardWidth;
}

export type SkShape = 'round' | 'hex' | 'square';
export const SK_SHAPES: SkShape[] = ['round', 'hex', 'square'];
/** Bars run along the slots: across, up, or on either diagonal. */
export type SkDir = 'h' | 'v' | 'd' | 'u';
export const SK_DIRS: SkDir[] = ['h', 'v', 'u', 'd'];
export const DIR_LABEL: Record<SkDir, string> = { h: 'Across', v: 'Up', u: 'Diagonal, rising', d: 'Diagonal, falling' };
/** One step along a bar, in 20 mm grid units, and its angle. */
export const DIR_STEP: Record<SkDir, [number, number]> = { h: [2, 0], v: [0, 2], u: [1, 1], d: [1, -1] };
export const DIR_DEG: Record<SkDir, number> = { h: 0, v: 90, u: 45, d: -45 };

interface At {
  id: string;
  board: string;
  /** Slot: column and row of the board's 20 mm grid. A bar's is its first slot, every other light's its centre. */
  c: number;
  r: number;
}
export type SkTileSize = 80 | 120 | 160;
export const TILE_SIZES: SkTileSize[] = [80, 120, 160];
export type SkFeatureSize = 80 | 120;
export const FEATURE_SIZES: SkFeatureSize[] = [80, 120];

export type SkLight = At &
  (
    | { kind: 'puck'; shape: SkShape }
    | { kind: 'tile'; size: SkTileSize }
    /** `n` is how many slots the bar spans. */
    | { kind: 'bar'; dir: SkDir; n: number }
    | { kind: 'halo'; size: SkFeatureSize }
    | { kind: 'burst'; size: SkFeatureSize }
  );
export type SkKind = SkLight['kind'];
export const KIND_LABEL: Record<SkKind, string> = { puck: 'Puck', tile: 'Tile', bar: 'Bar', halo: 'Halo', burst: 'Starburst' };

export type SkStart = 'bl' | 'br' | 'tl' | 'tr';
export const SK_STARTS: SkStart[] = ['bl', 'br', 'tl', 'tr'];
export const SK_START_LABEL: Record<SkStart, string> = { bl: 'Bottom left', br: 'Bottom right', tl: 'Top left', tr: 'Top right' };
export const MAX_OUTPUTS = 16;

export interface SkDesign {
  name: string;
  boards: SkBoard[];
  lights: SkLight[];
  /** Lights wired by hand, first to last. The rest follow in serpentine order. */
  order: string[];
  start: SkStart;
  /** Controller data outputs the chain is split over. */
  outputs: number;
}

export const emptyDesign = (): SkDesign => ({ name: 'Untitled wall', boards: [], lights: [], order: [], start: 'bl', outputs: 1 });

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isInt = (v: unknown): v is number => Number.isInteger(v);
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,24}$/.test(v);
const oneOf = <T>(list: readonly T[], v: unknown): v is T => list.includes(v as T);
const MAX_LIGHTS = 2000;

function parseLight(x: unknown, boards: Set<string>): SkLight | null {
  const l = x as (Partial<At> & Record<string, unknown>) | null;
  if (!l || typeof l !== 'object' || !isId(l.id) || !isId(l.board) || !boards.has(l.board) || !isInt(l.c) || !isInt(l.r)) return null;
  const at: At = { id: l.id, board: l.board, c: l.c, r: l.r };
  switch (l.kind) {
    case 'puck':
      return { ...at, kind: 'puck', shape: oneOf(SK_SHAPES, l.shape) ? l.shape : 'round' };
    case 'tile':
      return { ...at, kind: 'tile', size: oneOf(TILE_SIZES, l.size) ? l.size : 80 };
    case 'bar':
      return { ...at, kind: 'bar', dir: oneOf(SK_DIRS, l.dir) ? l.dir : 'h', n: isInt(l.n) ? Math.max(2, Math.min(40, l.n)) : 2 };
    case 'halo':
    case 'burst':
      return { ...at, kind: l.kind, size: oneOf(FEATURE_SIZES, l.size) ? l.size : 80 };
    default:
      return null;
  }
}

export function parseDesign(json: string): SkDesign {
  const e = emptyDesign();
  try {
    const d = JSON.parse(json) as Partial<SkDesign> | null;
    if (!d || typeof d !== 'object') return e;
    const boards: SkBoard[] = [];
    for (const b of (Array.isArray(d.boards) ? d.boards : []) as Partial<SkBoard>[]) {
      if (!b || !isId(b.id) || boards.some((k) => k.id === b.id) || !isNum(b.x) || !isNum(b.y) || !oneOf(BOARD_WIDTHS, b.w)) continue;
      boards.push({ id: b.id, x: b.x, y: b.y, w: b.w });
    }
    const ids = new Set(boards.map((b) => b.id));
    const lights: SkLight[] = [];
    const seen = new Set<string>();
    for (const raw of (Array.isArray(d.lights) ? d.lights : []).slice(0, MAX_LIGHTS)) {
      const l = parseLight(raw, ids);
      if (!l || seen.has(l.id)) continue;
      seen.add(l.id);
      lights.push(l);
    }
    return {
      name: typeof d.name === 'string' ? d.name : e.name,
      boards,
      lights,
      order: Array.isArray(d.order) ? [...new Set(d.order.filter((k): k is string => typeof k === 'string' && seen.has(k)))] : [],
      start: oneOf(SK_STARTS, d.start) ? d.start : 'bl',
      outputs: isInt(d.outputs) ? Math.max(1, Math.min(MAX_OUTPUTS, d.outputs)) : 1,
    };
  } catch {
    return e;
  }
}
