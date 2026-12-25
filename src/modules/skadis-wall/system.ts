import { str } from '../../fixtures/util';
import { bounds2, pointInRegion, toPlane } from '../../sketch/geom';
import { planeXZ, type SketchPath, type SketchRegion, type Vec2 } from '../../sketch/types';
import { BOARD_H, BOARD_WIDTHS, gridSize, isSlot, nearestSlot, type BoardWidth } from '../../skadis/board';
import type { Params, Vec3 } from '../../types';
import { fromPlane } from '../../sketch/geom';
import type { BenchPreset, Selection, SystemCore } from '../../workbench/system';
import { nextId } from '../shared/layout';
import { buildParamsWith, resolveSpecs } from '../shared/params';
import { lightCentre, overlap, placeLight, skDims, type SkDims } from './layout';
import { DIR_STEP, emptyDesign, parseDesign, type SkBoard, type SkDesign, type SkDir, type SkLight, type SkTileSize } from './model';
import { SK_PARAMS } from './params';

/** The wall every design lives on: x right, y up, facing the bench's front. */
export const WALL_PLANE = planeXZ(0);

/** A light before it has an id. */
export type NewLight = SkLight extends infer L ? (L extends SkLight ? Omit<L, 'id'> : never) : never;

const boxOf = (shapes: Vec2[][]) => bounds2(shapes.flat());

/** Adds lights, skipping any that miss the slots or clash with one already there. */
export function addLights(design: SkDesign, list: NewLight[], params: Params): SkDesign {
  const d = skDims(params);
  const boards = new Map(design.boards.map((b) => [b.id, b]));
  const solid = design.lights
    .filter((l) => boards.has(l.board))
    .map((l) => placeLight(l, boards.get(l.board)!, d))
    .filter((p) => !p.problem)
    .map((p) => ({ shapes: p.shapes, b: boxOf(p.shapes) }));
  const lights = [...design.lights];
  let n = lights.reduce((m, l) => Math.max(m, Number(/^L(\d+)$/.exec(l.id)?.[1] ?? 0)), 0);
  for (const x of list) {
    const b = boards.get(x.board);
    if (!b) continue;
    const l = { ...x, id: `L${n + 1}` } as SkLight;
    const p = placeLight(l, b, d);
    if (p.problem) continue;
    const q = boxOf(p.shapes);
    if (solid.some((s) => s.b.min[0] < q.max[0] && q.min[0] < s.b.max[0] && s.b.min[1] < q.max[1] && q.min[1] < s.b.max[1] && s.shapes.some((u) => p.shapes.some((v) => overlap(u, v))))) continue;
    n++;
    solid.push({ shapes: p.shapes, b: q });
    lights.push(l);
  }
  return { ...design, lights };
}

export type FillKind = 'puck' | 'tile80' | 'tile120' | 'tile160';

/** Lights laid edge to edge over a board, from its bottom-left corner. */
export function fillBoard(b: SkBoard, kind: FillKind, d: SkDims, keep: (centre: Vec2) => boolean = () => true): NewLight[] {
  const size = kind === 'puck' ? 40 : Number(kind.slice(4));
  const step = size / 20;
  const c0 = step / 2;
  const { cols, rows } = gridSize(b.w, d.board);
  // A board without a corner slot has its pattern one column over.
  const shift = isSlot(b.w, c0, c0, d.board) ? 0 : 1;
  const out: NewLight[] = [];
  for (let r = c0; r <= rows; r += step) {
    for (let c = c0 + shift; c <= cols; c += step) {
      const l: NewLight = kind === 'puck' ? { kind: 'puck', shape: 'round', board: b.id, c, r } : { kind: 'tile', size: size as SkTileSize, board: b.id, c, r };
      if (keep(lightCentre({ ...l, id: 'x' } as SkLight, b, d))) out.push(l);
    }
  }
  return out;
}

/** Boards edge to edge that cover a width and height, wide boards first. */
export function coverBoards(min: Vec2, max: Vec2): SkBoard[] {
  const widths: BoardWidth[] = [];
  let left = max[0] - min[0];
  while (left > 1 && widths.length < 12) {
    const w = BOARD_WIDTHS.find((k) => k >= left) ?? BOARD_WIDTHS[BOARD_WIDTHS.length - 1];
    widths.push(w);
    left -= w;
  }
  const rows = Math.max(1, Math.min(6, Math.ceil((max[1] - min[1] - 1) / BOARD_H)));
  const total = widths.reduce((s, w) => s + w, 0);
  const out: SkBoard[] = [];
  for (let r = 0; r < rows; r++) {
    let x = Math.round((min[0] + max[0] - total) / 2);
    for (const w of widths) {
      out.push({ id: `B${out.length + 1}`, x, y: Math.round(min[1]) + r * BOARD_H, w });
      x += w;
    }
  }
  return out;
}

/* ---------------- Sketch adapters ---------------- */

/** A drawn shape's points on the wall. Shapes drawn flat on another plane keep their own x and y. */
const vertical = (n: { u: Vec3; v: Vec3 }) => Math.abs(n.u[1]) < 0.01 && Math.abs(n.v[1]) < 0.01;

export function fromRegions(regions: SketchRegion[], design: SkDesign, params: Params): SkDesign {
  const usable = regions
    .filter((r) => r.outer.length >= 3)
    .map((r) => {
      const map = (l: Vec2[]) => (vertical(r.plane) ? l.map((p) => toPlane(fromPlane(p, r.plane), WALL_PLANE)) : l);
      return { outer: map(r.outer), holes: r.holes.map(map) };
    });
  if (!usable.length) return design;
  const d = skDims(params);
  const kind = str(resolveSpecs(SK_PARAMS, params), 'fill') as FillKind;
  const b = bounds2(usable.flatMap((r) => r.outer));
  const base = design.boards.length ? design : { ...design, boards: coverBoards(b.min, b.max) };
  const list = base.boards.flatMap((x) => fillBoard(x, kind, d, (c) => usable.some((r) => pointInRegion(c, r.outer, r.holes))));
  return addLights(base, list, params);
}

const ANGLES: [SkDir, number][] = [['h', 0], ['u', 45], ['v', 90], ['d', 135]];

/** The part of a line inside a board, or null when it misses. */
function clipTo(b: SkBoard, a: Vec2, z: Vec2): [Vec2, Vec2] | null {
  let t0 = 0;
  let t1 = 1;
  const lo = [b.x, b.y];
  const hi = [b.x + b.w, b.y + BOARD_H];
  for (const k of [0, 1] as const) {
    const v = z[k] - a[k];
    if (Math.abs(v) < 1e-9) {
      if (a[k] < lo[k] || a[k] > hi[k]) return null;
      continue;
    }
    const s = [(lo[k] - a[k]) / v, (hi[k] - a[k]) / v].sort((p, q) => p - q);
    t0 = Math.max(t0, s[0]);
    t1 = Math.min(t1, s[1]);
  }
  const at = (t: number): Vec2 => [a[0] + (z[0] - a[0]) * t, a[1] + (z[1] - a[1]) * t];
  return t1 > t0 ? [at(t0), at(t1)] : null;
}

/** Bars along a line on the wall, one per board it crosses. */
export function barsAlong(a: Vec2, z: Vec2, boards: SkBoard[], d: SkDims): Extract<NewLight, { kind: 'bar' }>[] {
  const deg = ((((Math.atan2(z[1] - a[1], z[0] - a[0]) * 180) / Math.PI) % 180) + 180) % 180;
  const off = (x: number) => Math.min(Math.abs(deg - x), 180 - Math.abs(deg - x));
  const dir = ANGLES.reduce((m, x) => (off(x[1]) < off(m[1]) ? x : m))[0];
  const [sc, sr] = DIR_STEP[dir];
  // Bars run from their lower-left slot (upper-left for a falling diagonal).
  const [p, q] = (z[0] - a[0]) * sc + (z[1] - a[1]) * sr >= 0 ? [a, z] : [z, a];
  return boards.flatMap((b) => {
    const seg = clipTo(b, p, q);
    const s = seg && nearestSlot(b.w, seg[0][0] - b.x, seg[0][1] - b.y + d.hook.drop, d.board);
    if (!seg || !s) return [];
    let n = Math.round(Math.hypot(seg[1][0] - seg[0][0], seg[1][1] - seg[0][1]) / (Math.hypot(sc, sr) * 20)) + 1;
    while (n >= 2 && !isSlot(b.w, s[0] + (n - 1) * sc, s[1] + (n - 1) * sr, d.board)) n--;
    return n >= 2 ? [{ kind: 'bar' as const, dir, n: Math.min(n, 40), board: b.id, c: s[0], r: s[1] }] : [];
  });
}

export function fromPaths(paths: SketchPath[], design: SkDesign, params: Params): SkDesign {
  const lines = paths.map((p) => {
    const pts = p.pts.map((q) => (p.plane && !vertical(p.plane) ? toPlane(q, p.plane) : toPlane(q, WALL_PLANE)));
    return p.closed && pts.length > 2 ? [...pts, pts[0]] : pts;
  });
  const all = lines.flat();
  if (all.length < 2) return design;
  const d = skDims(params);
  const b = bounds2(all);
  let out = design.boards.length ? design : { ...design, boards: coverBoards([b.min[0] - 20, b.min[1] - 20], [b.max[0] + 20, b.max[1] + 20]) };
  for (const bar of lines.flatMap((l) => l.slice(1).flatMap((z, i) => barsAlong(l[i], z, out.boards, d)))) {
    const [sc, sr] = DIR_STEP[bar.dir];
    // Lines that meet would clash at the corner, so shorten the later bar until it clears.
    for (const [head, tail] of [[0, 0], [1, 0], [0, 1], [1, 1], [2, 0], [0, 2], [2, 2]]) {
      const n = bar.n - head - tail;
      const next = n >= 2 ? addLights(out, [{ ...bar, n, c: bar.c + head * sc, r: bar.r + head * sr }], params) : out;
      if (next.lights.length > out.lights.length) {
        out = next;
        break;
      }
    }
  }
  return out;
}

/* ---------------- Presets ---------------- */

const wall = (name: string, boards: SkBoard[], lights: NewLight[], extra: Partial<SkDesign> = {}): SkDesign => addLights({ ...emptyDesign(), name, boards, ...extra }, lights, {});
const board = (id: string, x: number, w: BoardWidth = 560, y = 0): SkBoard => ({ id, x, y, w });

function puckGrid(): SkDesign {
  const b = board('B1', -280);
  return wall('Puck grid 56 × 56', [b], fillBoard(b, 'puck', skDims({})));
}
function tileWall(): SkDesign {
  const bs = [board('B1', -560), board('B2', 0)];
  return wall('Tile wall 112 × 56', bs, bs.flatMap((b) => fillBoard(b, 'tile80', skDims({}))));
}
function chevrons(): SkDesign {
  const lights: NewLight[] = [];
  for (const r of [2, 8, 14]) lights.push({ kind: 'bar', dir: 'u', n: 12, board: 'B1', c: 2, r }, { kind: 'bar', dir: 'd', n: 12, board: 'B1', c: 14, r: r + 11 - 1 });
  return wall('Bar chevrons', [board('B1', -280)], lights);
}
function mixed(): SkDesign {
  const lights: NewLight[] = [
    { kind: 'burst', size: 120, board: 'B1', c: 9, r: 15 },
    { kind: 'halo', size: 120, board: 'B1', c: 21, r: 21 },
    { kind: 'halo', size: 80, board: 'B1', c: 28, r: 14 },
    { kind: 'burst', size: 80, board: 'B1', c: 34, r: 22 },
    { kind: 'tile', size: 160, board: 'B1', c: 20, r: 10 },
    { kind: 'tile', size: 80, board: 'B1', c: 34, r: 6 },
    { kind: 'tile', size: 80, board: 'B1', c: 30, r: 6 },
    { kind: 'bar', dir: 'h', n: 8, board: 'B1', c: 1, r: 25 },
    { kind: 'bar', dir: 'v', n: 6, board: 'B1', c: 3, r: 1 },
    { kind: 'bar', dir: 'u', n: 6, board: 'B1', c: 6, r: 2 },
    ...([[31, 25], [35, 27], [37, 17], [33, 15], [3, 21]] as const).map(([c, r], i) => ({ kind: 'puck', shape: (['round', 'hex', 'square'] as const)[i % 3], board: 'B1', c, r }) as NewLight),
  ];
  return wall('Mixed feature wall', [board('B1', -380, 760)], lights);
}

const PRESETS: BenchPreset<SkDesign>[] = [
  { id: 'tiles', code: 'TIL', name: 'Tile wall', blurb: 'Two 56 × 56 boards covered edge to edge with 80 mm tiles: 98 tiles, 392 px, one tile printed ×98.', make: tileWall },
  { id: 'pucks', code: 'PUK', name: 'Puck grid', blurb: 'One 56 × 56 board as a 14 × 14 display, one pixel per puck.', make: puckGrid },
  { id: 'chevrons', code: 'CHV', name: 'Bar chevrons', blurb: 'Three stacked chevrons of diagonal strip bars.', make: chevrons },
  { id: 'mixed', code: 'MIX', name: 'Mixed wall', blurb: 'A 76 × 56 board with a starburst, halos, tiles, bars and pucks together.', make: mixed },
];

/* ---------------- Core ---------------- */

/** Fold a removed light out of the design and its wiring order. */
export const dropLights = (d: SkDesign, gone: (l: SkLight) => boolean): SkDesign => {
  const lights = d.lights.filter((l) => !gone(l));
  const ids = new Set(lights.map((l) => l.id));
  return { ...d, lights, order: d.order.filter((id) => ids.has(id)) };
};

export const nextBoardId = (d: SkDesign) => nextId('B', d.boards.map((b) => b.id));

function frame(d: SkDesign): { center: Vec3; radius: number } {
  if (!d.boards.length) return { center: [0, 0, 280], radius: 560 };
  const b = bounds2(d.boards.flatMap((x) => [[x.x, x.y], [x.x + x.w, x.y + BOARD_H]] as Vec2[]));
  return { center: [(b.min[0] + b.max[0]) / 2, -25, (b.min[1] + b.max[1]) / 2], radius: Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1]) * 0.62 };
}

export const skadisWallCore: SystemCore<SkDesign> = {
  id: 'skadis-wall',
  code: 'M8',
  name: 'SKÅDIS wall',
  tagline: 'Pixel lights that hook onto IKEA SKÅDIS pegboards. Cover a wall and run a show.',
  moduleId: 'skadis-wall',
  empty: emptyDesign,
  parse: parseDesign,
  presets: PRESETS,
  buildParams: (design: SkDesign, params: Params, printerId: string) => buildParamsWith(SK_PARAMS, design, params, printerId),
  frame,
  remove: (d: SkDesign, sel: NonNullable<Selection>) => {
    if (sel.kind === 'light') return dropLights(d, (l) => l.id === sel.id);
    if (sel.kind === 'board') return { ...dropLights(d, (l) => l.board === sel.id), boards: d.boards.filter((b) => b.id !== sel.id) };
    return d;
  },
  fromRegions,
  fromPaths,
  // `fill` only steers drawing, so it can't change a preset's geometry.
  skipVariant: (_d, key) => key === 'fill',
};
