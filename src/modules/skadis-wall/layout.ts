import { fitOf, seatOf } from '../../fit';
import { num, str } from '../../fixtures/util';
import { getPixel, pcbLedOffsets, type PixelType } from '../../pixels/library';
import type { Vec2 } from '../../sketch/types';
import { BOARD_H, gridPos, isSlot, skadisDims, UNIT, type SkadisDims } from '../../skadis/board';
import { HOOK_FLOOR, hookDims, type HookDims } from '../../skadis/hook';
import type { Params } from '../../types';
import { plural } from '../shared/layout';
import { bedOf, resolveSpecs, type Bed } from '../shared/params';
import { DIR_DEG, DIR_STEP, KIND_LABEL, type SkBoard, type SkDesign, type SkLight } from './model';
import { SK_PARAMS } from './params';

/**
 * M8 layout: pure, shared by the worker build, the bench and the exports.
 *
 * Each light has its own frame: origin at its centre, x right, y up. A light hangs `drop`
 * below its slot, the same for every light, so the pixel grid stays regular.
 */

export const WALL = 1.6;
export const LEDGE = 1.5;
export const BAR_W = 26;
/** A 1,024 px limit per output keeps one BSKR node per output. */
export const OUTPUT_PX = 1024;

export interface SkDims {
  board: SkadisDims;
  hook: HookDims;
  fit: number;
  side: number;
  seat: number;
  pixel: PixelType;
  strip: PixelType;
  pitch: 20 | 40;
  /** Back plate, and the heights of the carrier ledge, carrier top and tray rim. */
  floor: number;
  carrierT: number;
  zLedge: number;
  zPixel: number;
  zRim: number;
  zBarRim: number;
  zFeatureRim: number;
  diffuser: number;
  bed: Bed;
}

export function skDims(given: Params): SkDims {
  const p = resolveSpecs(SK_PARAMS, given);
  const board = skadisDims(p);
  const fit = fitOf(p);
  const pixel = getPixel(str(p, 'pixel'));
  const node = pixel.form === 'node';
  const carrierT = node ? 2 : 4;
  const depth = pixel.shape.depth;
  const zLedge = HOOK_FLOOR + (node ? depth - carrierT + 2 : 8);
  const zPixel = zLedge + carrierT;
  return {
    board,
    hook: hookDims(board, fit),
    fit,
    side: fit / 2,
    seat: seatOf(p),
    pixel,
    strip: getPixel(str(p, 'strip')),
    pitch: str(p, 'pitch') === '20' ? 20 : 40,
    floor: HOOK_FLOOR,
    carrierT,
    zLedge,
    zPixel,
    zRim: zPixel + num(p, 'baffle'),
    zBarRim: HOOK_FLOOR + num(p, 'barDepth'),
    zFeatureRim: FEATURE_FLOOR + num(p, 'barDepth'),
    diffuser: num(p, 'diffuser'),
    bed: bedOf(p),
  };
}

/** Feature pieces sit their ring and jewel PCBs in a thicker back. */
export const FEATURE_FLOOR = HOOK_FLOOR + 4.4;

/* ---------------- One light ---------------- */

/** A printed body: one per light, except bars that split to fit the bed. */
export interface SkBody {
  /** Bodies with the same type print as the same parts. */
  type: string;
  /** Centre in the light's frame, and rotation. */
  at: Vec2;
  deg: number;
  /** Outline in the body's own frame. */
  outline: Vec2[];
  /** Slots its hooks use, in the light's frame before the drop. */
  hooks: Vec2[];
  /** Pixels in the body's own frame. */
  px: Vec2[];
}

export interface SkPcb {
  pixel: PixelType;
  px: number;
}

const circle = (r: number, n = 48): Vec2[] => Array.from({ length: n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n)] as Vec2);
const rect = (w: number, h: number): Vec2[] => [
  [-w / 2, -h / 2],
  [w / 2, -h / 2],
  [w / 2, h / 2],
  [-w / 2, h / 2],
];
const hexagon = (apothem: number): Vec2[] => Array.from({ length: 6 }, (_, i) => [(apothem / Math.cos(Math.PI / 6)) * Math.sin((i * Math.PI) / 3), (apothem / Math.cos(Math.PI / 6)) * Math.cos((i * Math.PI) / 3)] as Vec2).reverse();
export const BURST_IN = 0.74;
const star = (r: number, points = 12): Vec2[] => Array.from({ length: points * 2 }, (_, i) => { const a = (Math.PI * i) / points + Math.PI / 2; const k = i % 2 ? r * BURST_IN : r; return [k * Math.cos(a), k * Math.sin(a)] as Vec2; });

/** Serpentine grid, bottom-left first. */
export function cellGrid(n: number, pitch: number): Vec2[] {
  const out: Vec2[] = [];
  const at = (k: number) => (k - (n - 1) / 2) * pitch;
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) out.push([at(r % 2 ? n - 1 - k : k), at(r)]);
  return out;
}

/** PCBs in a feature piece, outer first. */
export function featurePcbs(kind: 'halo' | 'burst', size: number): SkPcb[] {
  const ids = kind === 'halo' ? (size === 80 ? ['ring-24-ws2812b'] : ['ring-24-ws2812b', 'jewel-7-ws2812b']) : size === 80 ? ['jewel-7-ws2812b'] : ['ring-16-ws2812b', 'jewel-7-ws2812b'];
  return ids.map((id) => {
    const pixel = getPixel(id);
    return { pixel, px: pixel.pxPerUnit };
  });
}

const stepLen = (dir: 'h' | 'v' | 'u' | 'd') => Math.hypot(...DIR_STEP[dir]) * UNIT;

/** Slots in each printed length of a bar: as few pieces as fit the bed, two slots or more each. */
export function barChunks(n: number, dir: 'h' | 'v' | 'u' | 'd', bed: Bed): number[] {
  const max = Math.max(3, Math.floor(Math.max(bed.x, bed.y) / stepLen(dir)));
  const k = Math.max(1, Math.min(Math.ceil(n / max), Math.floor(n / 2)));
  return Array.from({ length: k }, (_, i) => Math.floor((n * (i + 1)) / k) - Math.floor((n * i) / k));
}

function bodiesOf(l: SkLight, d: SkDims): SkBody[] {
  const one = (type: string, outline: Vec2[], hooks: Vec2[], px: Vec2[]): SkBody[] => [{ type, at: [0, 0], deg: 0, outline, hooks, px }];
  switch (l.kind) {
    case 'puck': {
      const a = (2 * UNIT - d.fit) / 2;
      return one(`puck-${l.shape}`, l.shape === 'round' ? circle(a) : l.shape === 'hex' ? hexagon(a * Math.cos(Math.PI / 6)) : rect(2 * a, 2 * a), [[0, 0]], [[0, 0]]);
    }
    case 'tile': {
      const h = l.size / 2 - UNIT;
      return one(`tile-${l.size}`, rect(l.size - d.fit, l.size - d.fit), [[-h, h], [h, h]], cellGrid(l.size / d.pitch, d.pitch));
    }
    case 'halo':
    case 'burst': {
      const r = (l.size - d.fit) / 2;
      // A round 80 mm body only has room for a hook in the middle.
      const hooks: Vec2[] = l.size === 80 ? [[0, 0]] : [[-UNIT, UNIT], [UNIT, UNIT]];
      const px = featurePcbs(l.kind, l.size).flatMap((p) => pcbLedOffsets(p.pixel));
      return one(`${l.kind}-${l.size}`, l.kind === 'halo' ? circle(r, 96) : star(r), hooks, px);
    }
    case 'bar': {
      const [sc, sr] = DIR_STEP[l.dir];
      const step = stepLen(l.dir);
      const deg = DIR_DEG[l.dir];
      const mid = (l.n - 1) / 2;
      const pitch = d.strip.shape.kind === 'strip' ? d.strip.shape.pitch : 1000 / 60;
      let s = 0;
      return barChunks(l.n, l.dir, d.bed).map((n) => {
        const L = n * step - d.fit;
        const count = Math.floor((L - 2 * WALL - 2) / pitch);
        const k = s + (n - 1) / 2 - mid;
        const hook = (i: number): Vec2 => [(s + i - mid) * sc * UNIT, (s + i - mid) * sr * UNIT];
        const body: SkBody = {
          type: `bar-${l.dir}-${n}`,
          at: [k * sc * UNIT, k * sr * UNIT],
          deg,
          outline: rect(L, BAR_W),
          hooks: [hook(0), hook(n - 1)],
          px: Array.from({ length: count }, (_, i) => [(i - (count - 1) / 2) * pitch, 0] as Vec2),
        };
        s += n;
        return body;
      });
    }
  }
}

export const turn = (p: Vec2, deg: number): Vec2 => {
  const a = (deg * Math.PI) / 180;
  return [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a)];
};
const plus = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]];
const gap = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Do two convex outlines overlap by more than `tol`? (Separating axis.) */
export function overlap(a: Vec2[], b: Vec2[], tol = 0.05): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const l = gap(p, q);
      if (l < 1e-9) continue;
      const n: Vec2 = [(q[1] - p[1]) / l, (p[0] - q[0]) / l];
      const span = (pts: Vec2[]) => {
        const v = pts.map((x) => x[0] * n[0] + x[1] * n[1]);
        return [Math.min(...v), Math.max(...v)];
      };
      const [a0, a1] = span(a);
      const [b0, b1] = span(b);
      if (Math.min(a1, b1) - Math.max(a0, b0) < tol) return false;
    }
  }
  return true;
}

/* ---------------- The wall ---------------- */

export interface SkPlaced {
  id: string;
  light: SkLight;
  /** Schedule unit, numbered in data order. */
  unit: string;
  name: string;
  /** Centre on the wall, after the drop. */
  center: Vec2;
  bodies: SkBody[];
  /** Convex outlines on the wall, for picking and clash checks. */
  shapes: Vec2[][];
  /** Drawn outlines on the wall. */
  outlines: Vec2[][];
  /** Pixels on the wall, in data order. */
  px: Vec2[];
  pixelId: string;
  output: number;
  /** Distance from the previous light's last pixel on the same output (0 for the first). */
  jump: number;
  /** Right next to the previous light, so the strand passes straight through. */
  linked: boolean;
  problem: string | null;
}

export interface SkLayout {
  dims: SkDims;
  /** Every light, in data order. Lights with a problem are listed but not built. */
  lights: SkPlaced[];
  byId: Map<string, SkPlaced>;
  px: number;
  /** Pixels on each output. */
  outputs: number[];
  /** Extent of the boards and lights. */
  min: Vec2;
  max: Vec2;
  warnings: string[];
}

export const lightName = (l: SkLight): string => {
  switch (l.kind) {
    case 'puck':
      return `${l.shape[0].toUpperCase()}${l.shape.slice(1)} puck`;
    case 'bar':
      return `Bar, ${l.n} slots`;
    default:
      return `${KIND_LABEL[l.kind]} ${l.size}`;
  }
};

/** Where a light's own origin sits on its board's grid (columns and rows, may be half steps). */
export function centreOf(l: SkLight): Vec2 {
  if (l.kind !== 'bar') return [l.c, l.r];
  const [sc, sr] = DIR_STEP[l.dir];
  return [l.c + ((l.n - 1) / 2) * sc, l.r + ((l.n - 1) / 2) * sr];
}

export const lightCentre = (l: SkLight, b: SkBoard, d: SkDims): Vec2 => {
  const [c, r] = centreOf(l);
  const [x, y] = gridPos(c, r, d.board);
  return [b.x + x, b.y + y - d.hook.drop];
};

type Raw = Omit<SkPlaced, 'unit' | 'output' | 'jump' | 'linked'>;

/** Place one light: outlines, pixels and whether its hooks land on slots. */
export function placeLight(l: SkLight, b: SkBoard, d: SkDims): Raw {
  const center = lightCentre(l, b, d);
  const bodies = bodiesOf(l, d);
  const onWall = (body: SkBody, p: Vec2) => plus(center, plus(body.at, turn(p, body.deg)));
  const [cc, cr] = centreOf(l);
  const misses = bodies.some((x) => x.hooks.some(([hx, hy]) => !isSlot(b.w, Math.round(cc + hx / UNIT), Math.round(cr + hy / UNIT), d.board)));
  return {
    id: l.id,
    light: l,
    name: lightName(l),
    center,
    bodies,
    shapes: l.kind === 'burst' ? [circle((l.size - d.fit) / 2, 24).map((p) => plus(center, p))] : bodies.map((x) => x.outline.map((p) => onWall(x, p))),
    outlines: bodies.map((x) => x.outline.map((p) => onWall(x, p))),
    px: bodies.flatMap((x) => x.px.map((p) => onWall(x, p))),
    pixelId: l.kind === 'bar' ? d.strip.id : l.kind === 'puck' || l.kind === 'tile' ? d.pixel.id : featurePcbs(l.kind, l.size)[0].pixel.id,
    problem: misses ? 'a hook misses the slots' : null,
  };
}

/** Lights by hand first, then rows from the start corner, alternate rows reversed. */
function chain(design: SkDesign, placed: Raw[]): Raw[] {
  const byId = new Map(placed.map((p) => [p.id, p]));
  const hand = design.order.map((id) => byId.get(id)).filter((p): p is Raw => !!p);
  const used = new Set(hand.map((p) => p.id));
  const up = design.start[0] === 'b';
  const right = design.start[1] === 'l';
  const rest = placed.filter((p) => !used.has(p.id)).sort((a, b) => (up ? a.center[1] - b.center[1] : b.center[1] - a.center[1]));
  const rows: Raw[][] = [];
  for (const p of rest) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0].center[1] - p.center[1]) < UNIT / 2) row.push(p);
    else rows.push([p]);
  }
  rows.forEach((row, i) => row.sort((a, b) => ((i % 2 === 0) === right ? a.center[0] - b.center[0] : b.center[0] - a.center[0])));
  return [...hand, ...rows.flat()];
}

/** Turn a light's own data order so the strand enters nearest to where it comes from. */
function enterFrom(p: Raw, from: Vec2 | null): Vec2[] {
  if (!from || p.px.length < 2) return p.px;
  const l = p.light;
  if (l.kind === 'bar') return gap(p.px[p.px.length - 1], from) < gap(p.px[0], from) - 1e-6 ? [...p.px].reverse() : p.px;
  if (l.kind !== 'tile') return p.px;
  const [cx, cy] = p.center;
  let best = p.px;
  for (const [fx, fy] of [[-1, 1], [1, -1], [-1, -1]]) {
    const alt = p.px.map(([x, y]) => [cx + fx * (x - cx), cy + fy * (y - cy)] as Vec2);
    if (gap(alt[0], from) < gap(best[0], from) - 1e-6) best = alt;
  }
  return best;
}

/** Split the chain into runs of about the same pixel count, never through a light. */
export function splitOutputs(px: number[], n: number): number[] {
  const total = px.reduce((s, v) => s + v, 0);
  let run = 0;
  return px.map((v) => {
    const k = total ? Math.min(n - 1, Math.floor(((run + v / 2) / total) * n)) : 0;
    run += v;
    return k;
  });
}

export function layoutSkadis(design: SkDesign, params: Params): SkLayout {
  const dims = skDims(params);
  const boards = new Map(design.boards.map((b) => [b.id, b]));
  const placed = design.lights.filter((l) => boards.has(l.board)).map((l) => placeLight(l, boards.get(l.board)!, dims));

  // Clashes: the later light loses, so an earlier one never vanishes.
  const box = (p: Raw) => {
    const xs = p.shapes.flat().map((q) => q[0]);
    const ys = p.shapes.flat().map((q) => q[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  const kept: { p: Raw; b: number[] }[] = [];
  for (const p of placed) {
    if (p.problem) continue;
    const b = box(p);
    const hit = kept.find((k) => k.b[0] < b[2] && b[0] < k.b[2] && k.b[1] < b[3] && b[1] < k.b[3] && k.p.shapes.some((s) => p.shapes.some((t) => overlap(s, t))));
    if (hit) p.problem = `overlaps ${hit.p.name.toLowerCase()} ${hit.p.id}`;
    else kept.push({ p, b });
  }

  const ordered = chain(design, placed);
  const good = ordered.filter((p) => !p.problem);
  const outs = splitOutputs(good.map((p) => p.px.length), design.outputs);
  const outOf = new Map(good.map((p, i) => [p.id, outs[i]]));
  const outputs = Array.from({ length: design.outputs }, () => 0);
  const lights: SkPlaced[] = [];
  let prev: SkPlaced | null = null;
  let n = 0;
  for (const p of ordered) {
    const output = outOf.get(p.id) ?? 0;
    if (p.problem) {
      lights.push({ ...p, unit: '—', output, jump: 0, linked: false });
      continue;
    }
    const from: SkPlaced | null = prev && prev.output === output ? prev : null;
    const last = from ? from.px[from.px.length - 1] : null;
    const px = enterFrom(p, last);
    const grown = from ? from.shapes.map((s) => s.map((q) => plus(from.center, [(q[0] - from.center[0]) * 1.08, (q[1] - from.center[1]) * 1.08] as Vec2))) : [];
    const cur: SkPlaced = {
      ...p,
      px,
      unit: `K${String(++n).padStart(2, '0')}`,
      output,
      jump: last ? gap(last, px[0]) : 0,
      linked: grown.some((s) => p.shapes.some((t) => overlap(s, t, 0))),
    };
    outputs[output] += px.length;
    lights.push(cur);
    prev = cur;
  }

  const warnings = [...dims.hook.warnings];
  const bad = lights.filter((p) => p.problem);
  if (bad.length) warnings.push(`${plural(bad.length, 'light')} left out: ${bad.slice(0, 3).map((p) => `${p.name.toLowerCase()} ${p.id} ${p.problem}`).join('; ')}${bad.length > 3 ? '…' : ''}.`);
  outputs.forEach((v, i) => {
    if (v > OUTPUT_PX) warnings.push(`Output ${i + 1} drives ${v} px. Raise Outputs so each stays under ${OUTPUT_PX}.`);
  });
  const volts = new Set(lights.filter((p) => !p.problem).map((p) => getPixel(p.pixelId).volts));
  if (volts.size > 1) warnings.push('This wall mixes 5 V and 12 V pixels. Feed each voltage from its own supply and share ground and data.');
  design.boards.forEach((a, i) => {
    for (const b of design.boards.slice(i + 1)) if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + BOARD_H && b.y < a.y + BOARD_H) warnings.push(`Boards ${a.id} and ${b.id} overlap.`);
  });

  const pts: Vec2[] = [...design.boards.flatMap((b) => [[b.x, b.y], [b.x + b.w, b.y + BOARD_H]] as Vec2[]), ...lights.flatMap((p) => p.outlines.flat())];
  const lim = (f: (...v: number[]) => number, k: 0 | 1) => (pts.length ? pts.reduce((m, p) => f(m, p[k]), pts[0][k]) : 0);
  return {
    dims,
    lights,
    byId: new Map(lights.map((p) => [p.id, p])),
    px: outputs.reduce((s, v) => s + v, 0),
    outputs,
    min: [lim(Math.min, 0), lim(Math.min, 1)],
    max: [lim(Math.max, 0), lim(Math.max, 1)],
    warnings,
  };
}
