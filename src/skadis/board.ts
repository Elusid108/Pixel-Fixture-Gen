import { bool, num } from '../fixtures/util';
import type { ParamSpec, Params } from '../types';

/**
 * SKÅDIS pegboard geometry, pure. Not affiliated with IKEA; none of this is a published spec.
 *
 * Slot size and pattern agree across several independent community models. Board thickness,
 * the edge margin and the room behind the board are NOT confirmed, so they are parameters:
 * print T2 (the hook coupon) against a real board before printing a wall.
 *
 * Pattern: two 40 × 40 mm grids of upright slots, the second shifted 20 mm in x and y. On a
 * 20 mm grid that is a checkerboard: a slot sits wherever column + row is even. Columns and
 * rows count from 1 at a board's bottom-left.
 */

export const UNIT = 20;
export const BOARD_H = 560;
export const BOARD_WIDTHS = [360, 560, 760] as const;
export type BoardWidth = (typeof BOARD_WIDTHS)[number];

export interface SkadisDims {
  slotW: number;
  slotH: number;
  /** Board thickness. */
  thick: number;
  /** Free space behind the board. */
  rear: number;
  /** Board edge to the first column and row of the 20 mm grid. */
  edge: number;
  /** Is there a slot at column 1, row 1? */
  corner: boolean;
  /** Total side play of the hook's neck in the slot. */
  play: number;
}

const GROUP = 'SKÅDIS board (measure yours)';

/** Spread into anything that hangs on a board. */
export const SKADIS_PARAMS: ParamSpec[] = [
  { key: 'skThick', label: 'Board thickness', type: 'number', default: 5, min: 3, max: 8, step: 0.1, unit: 'mm', group: GROUP, help: 'Unverified. Measure your board, or print the T2 coupon.' },
  { key: 'skSlotW', label: 'Slot width', type: 'number', default: 5, min: 4.5, max: 6, step: 0.1, unit: 'mm', group: GROUP },
  { key: 'skSlotH', label: 'Slot height', type: 'number', default: 15, min: 14, max: 17, step: 0.1, unit: 'mm', group: GROUP },
  { key: 'skPlay', label: 'Hook side play', type: 'number', default: 0.4, min: 0.2, max: 0.8, step: 0.1, unit: 'mm', group: GROUP, help: 'How much narrower the hook is than the slot. Pick it with the T2 coupon.' },
  { key: 'skRear', label: 'Space behind board', type: 'number', default: 10, min: 3, max: 40, step: 0.5, unit: 'mm', group: GROUP, help: 'Unverified. The hook needs about 3.5 mm behind the board.' },
];

/** Pattern placement, for layouts that show whole boards. */
export const SKADIS_PATTERN_PARAMS: ParamSpec[] = [
  { key: 'skEdge', label: 'Edge to first slot row', type: 'number', default: 20, min: 10, max: 40, step: 0.5, unit: 'mm', group: GROUP, help: 'Unverified. Board edge to the centre of the nearest slots. 20 keeps the pattern running across butted boards.' },
  { key: 'skCorner', label: 'Slot in the corner', type: 'boolean', default: true, group: GROUP, help: 'On if the bottom-left corner of your board has a slot. Unverified.' },
];

const or = (p: Params, k: string, d: number) => (p[k] === undefined ? d : num(p, k));

export function skadisDims(p: Params): SkadisDims {
  return {
    slotW: or(p, 'skSlotW', 5),
    slotH: or(p, 'skSlotH', 15),
    thick: or(p, 'skThick', 5),
    rear: or(p, 'skRear', 10),
    edge: or(p, 'skEdge', 20),
    corner: p.skCorner === undefined ? true : bool(p, 'skCorner'),
    play: or(p, 'skPlay', 0.4),
  };
}

/** Columns and rows of the 20 mm grid that fit a board. */
export const gridSize = (w: number, d: Pick<SkadisDims, 'edge'>) => ({
  cols: Math.floor((w - 2 * d.edge) / UNIT + 1e-6) + 1,
  rows: Math.floor((BOARD_H - 2 * d.edge) / UNIT + 1e-6) + 1,
});

export function isSlot(w: number, c: number, r: number, d: Pick<SkadisDims, 'edge' | 'corner'>): boolean {
  const { cols, rows } = gridSize(w, d);
  return c >= 1 && r >= 1 && c <= cols && r <= rows && (c + r) % 2 === (d.corner ? 0 : 1);
}

/** Centre of grid point (c, r), mm from the board's bottom-left corner. */
export const gridPos = (c: number, r: number, d: Pick<SkadisDims, 'edge'>): [number, number] => [d.edge + (c - 1) * UNIT, d.edge + (r - 1) * UNIT];

export function slotsOf(w: number, d: Pick<SkadisDims, 'edge' | 'corner'>): [number, number][] {
  const { cols, rows } = gridSize(w, d);
  const out: [number, number][] = [];
  for (let r = 1; r <= rows; r++) for (let c = 1; c <= cols; c++) if (isSlot(w, c, r, d)) out.push([c, r]);
  return out;
}

/** The slot nearest a point given in board mm, or null when it is off the board. */
export function nearestSlot(w: number, x: number, y: number, d: Pick<SkadisDims, 'edge' | 'corner'>): [number, number] | null {
  if (x < 0 || y < 0 || x > w || y > BOARD_H) return null;
  const c0 = Math.round((x - d.edge) / UNIT) + 1;
  const r0 = Math.round((y - d.edge) / UNIT) + 1;
  let best: [number, number] | null = null;
  let bd = Infinity;
  for (let c = c0 - 2; c <= c0 + 2; c++) {
    for (let r = r0 - 2; r <= r0 + 2; r++) {
      if (!isSlot(w, c, r, d)) continue;
      const [px, py] = gridPos(c, r, d);
      const q = Math.hypot(px - x, py - y);
      if (q < bd - 1e-9) {
        bd = q;
        best = [c, r];
      }
    }
  }
  return best;
}
