import { useMemo } from 'react';
import { create } from 'zustand';
import { pointInPolygon } from '../../../sketch/geom';
import type { Vec2 } from '../../../sketch/types';
import { BOARD_H, nearestSlot, type BoardWidth } from '../../../skadis/board';
import type { Params } from '../../../types';
import { makeFacade } from '../../shared/facade';
import { useSystemParams } from '../../shared/ui';
import { centreOf, layoutSkadis, skDims, type SkDims, type SkLayout } from '../layout';
import type { SkBoard, SkDesign, SkDir, SkFeatureSize, SkKind, SkLight, SkShape, SkStart, SkTileSize } from '../model';
import { SK_PARAMS } from '../params';
import { addLights, dropLights, fillBoard, nextBoardId, type FillKind, type NewLight } from '../system';

/** The SKÅDIS wall's typed view of the bench store, plus its edit actions (one undo step each). */

export const SK_ID = 'skadis-wall';
const sk = makeFacade<SkDesign>(SK_ID);

/** What the placing tools put down next. */
export interface Brush {
  shape: SkShape;
  tile: SkTileSize;
  dir: SkDir;
  n: number;
  halo: SkFeatureSize;
  burst: SkFeatureSize;
}
export const useBrush = create<Brush>(() => ({ shape: 'round', tile: 80, dir: 'h', n: 6, halo: 120, burst: 120 }));

export const PLACE_TOOLS = ['puck', 'tile', 'bar', 'halo', 'burst'] as const;
export const isPlaceTool = (t: string): t is SkKind => (PLACE_TOOLS as readonly string[]).includes(t);

export function brushLight(kind: SkKind, b: Brush, at: { board: string; c: number; r: number }): NewLight {
  switch (kind) {
    case 'puck':
      return { kind, shape: b.shape, ...at };
    case 'tile':
      return { kind, size: b.tile, ...at };
    case 'bar':
      return { kind, dir: b.dir, n: b.n, ...at };
    default:
      return { kind, size: b[kind], ...at };
  }
}

const boardUnder = (boards: SkBoard[], p: Vec2) => boards.find((b) => p[0] >= b.x && p[0] <= b.x + b.w && p[1] >= b.y && p[1] <= b.y + BOARD_H);

/** The slot under a wall point. */
export function slotAt(boards: SkBoard[], p: Vec2, d: SkDims): { board: string; c: number; r: number } | null {
  const b = boardUnder(boards, p);
  const s = b && nearestSlot(b.w, p[0] - b.x, p[1] - b.y, d.board);
  return b && s ? { board: b.id, c: s[0], r: s[1] } : null;
}

/** A light with its centre dragged to a wall point, back on the nearest slot. Unchanged off the boards. */
export function lightMovedTo(l: SkLight, boards: SkBoard[], centre: Vec2, d: SkDims): SkLight {
  const [cc, cr] = centreOf(l);
  const at = slotAt(boards, [centre[0] - (cc - l.c) * 20, centre[1] + d.hook.drop - (cr - l.r) * 20], d);
  return at ? { ...l, ...at } : l;
}

/** Pull a board against a neighbour's edge when it is let go close to it. */
export function snapBoard(boards: SkBoard[], id: string, x: number, y: number): Vec2 {
  const me = boards.find((b) => b.id === id)!;
  const near = (v: number, to: number[]) => to.reduce((best, t) => (Math.abs(t - v) < Math.abs(best - v) ? t : best), Infinity);
  const others = boards.filter((b) => b.id !== id);
  const sx = near(x, others.flatMap((b) => [b.x, b.x + b.w, b.x - me.w]));
  const sy = near(y, others.flatMap((b) => [b.y, b.y + BOARD_H, b.y - BOARD_H]));
  return [Math.abs(sx - x) < 25 ? sx : Math.round(x), Math.abs(sy - y) < 25 ? sy : Math.round(y)];
}

const put = (d: SkDesign, l: SkLight): SkDesign => ({ ...d, lights: d.lights.map((x) => (x.id === l.id ? l : x)) });

export const skActions = {
  rename: (name: string) => sk.commit({ ...sk.current(), name }),
  place(l: NewLight, params: Params) {
    const d = sk.current();
    const next = addLights(d, [l], params);
    if (next.lights.length > d.lights.length) sk.commit(next, { selection: { kind: 'light', id: next.lights[next.lights.length - 1].id } });
  },
  setLight: (l: SkLight) => sk.commit(put(sk.current(), l)),
  addBoard(w: BoardWidth, where: 'right' | 'above') {
    const d = sk.current();
    const id = nextBoardId(d);
    const last = d.boards[d.boards.length - 1];
    let x = -w / 2;
    let y = 0;
    if (last && where === 'right') {
      x = Math.max(...d.boards.filter((b) => b.y === last.y).map((b) => b.x + b.w));
      y = last.y;
    } else if (last) {
      x = Math.min(...d.boards.map((b) => b.x));
      y = Math.max(...d.boards.map((b) => b.y)) + BOARD_H;
    }
    sk.commit({ ...d, boards: [...d.boards, { id, x, y, w }] }, { selection: { kind: 'board', id } });
  },
  setBoard(id: string, patch: Partial<SkBoard>) {
    const d = sk.current();
    sk.commit({ ...d, boards: d.boards.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
  },
  moveBoard(id: string, p: Vec2) {
    const d = sk.current();
    const [x, y] = snapBoard(d.boards, id, p[0], p[1]);
    skActions.setBoard(id, { x, y });
  },
  /** Fill the free slots of one board, or of every board. */
  fill(kind: FillKind, params: Params, board?: string) {
    const d = sk.current();
    const dims = skDims(params);
    sk.commit(addLights(d, d.boards.filter((b) => !board || b.id === board).flatMap((b) => fillBoard(b, kind, dims)), params));
  },
  clearLights(board?: string) {
    sk.commit(dropLights(sk.current(), (l) => !board || l.board === board), { selection: null });
  },
  /** Order tool: add a light to the hand-wired start of the chain, or take it out. */
  toggleOrder(id: string) {
    const d = sk.current();
    sk.commit({ ...d, order: d.order.includes(id) ? d.order.filter((x) => x !== id) : [...d.order, id] });
  },
  clearOrder: () => sk.commit({ ...sk.current(), order: [] }),
  setStart: (start: SkStart) => sk.commit({ ...sk.current(), start }),
  setOutputs: (outputs: number) => sk.commit({ ...sk.current(), outputs }),
};

export const useSk = sk.bind(skActions);

export const useSkParams = (): Params => useSystemParams(SK_ID, SK_PARAMS);

/** Last layout, shared by the scene and the panels. */
let cache: { design: SkDesign; key: string; layout: SkLayout } | null = null;
export function useSkLayout(): SkLayout {
  const design = useSk((s) => s.design);
  const params = useSkParams();
  return useMemo(() => {
    const key = JSON.stringify(params);
    if (cache?.design !== design || cache.key !== key) cache = { design, key, layout: layoutSkadis(design, params) };
    return cache.layout;
  }, [design, params]);
}

export const lightUnder = (L: SkLayout, p: Vec2) => L.lights.find((l) => l.outlines.some((o) => pointInPolygon(p, o)));
