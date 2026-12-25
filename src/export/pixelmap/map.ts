import { add, cross, dot, len, norm, scale } from '../../geom/vec';
import { getPixel, type PixelType } from '../../pixels/library';
import type { ScheduleRow } from '../../schedule/schedule';
import type { PixelPlacement, Vec3 } from '../../types';

/** What every show export starts from: pixels in data order, flattened as the audience sees them. */
export interface MapPixel {
  /** mm, x right and y up from the audience, z toward it. Centred on the fixture. */
  x: number;
  y: number;
  z: number;
  unit: string;
  output: number;
  type: PixelType;
}

/** The way the pixels face on average. Fixtures that face every way are seen from the front (-Y). */
export function facing(pixels: Pick<PixelPlacement, 'normal'>[]): Vec3 {
  const sum = pixels.reduce((s, p) => add(s, norm(p.normal)), [0, 0, 0] as Vec3);
  return len(sum) < 0.2 * pixels.length ? [0, -1, 0] : norm(sum);
}

export function mapPixels(pixels: PixelPlacement[], rows: Pick<ScheduleRow, 'unit' | 'px' | 'pixelId'>[]): MapPixel[] {
  if (!pixels.length) return [];
  const n = facing(pixels);
  // Up stays up on a wall; seen from above or below, +Y is up.
  const ref: Vec3 = Math.abs(n[2]) > 0.95 ? [0, 1, 0] : [0, 0, 1];
  const v = norm(add(ref, scale(n, -dot(ref, n))));
  const u = cross(v, n);

  // A unit can hold several pixel types (a ring round a jewel), in schedule order.
  const types = new Map<string, { type: PixelType; left: number }[]>();
  for (const r of rows) types.set(r.unit, [...(types.get(r.unit) ?? []), { type: getPixel(r.pixelId), left: r.px }]);
  const typeOf = (unit: string): PixelType => {
    const list = types.get(unit) ?? (rows.length ? [{ type: getPixel(rows[0].pixelId), left: 0 }] : [{ type: getPixel('node-12-bullet'), left: 0 }]);
    const k = list.find((x) => x.left > 0) ?? list[list.length - 1];
    k.left--;
    return k.type;
  };
  const flat = pixels.map((p) => ({ x: dot(p.pos, u), y: dot(p.pos, v), z: dot(p.pos, n), unit: p.unit, output: p.output ?? 0, type: typeOf(p.unit) }));
  const mid = (k: 'x' | 'y' | 'z') => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of flat) {
      lo = Math.min(lo, p[k]);
      hi = Math.max(hi, p[k]);
    }
    return (lo + hi) / 2;
  };
  const c = { x: mid('x'), y: mid('y'), z: mid('z') };
  return flat.map((p) => ({ ...p, x: p.x - c.x, y: p.y - c.y, z: p.z - c.z }));
}

export interface PixelGrid {
  width: number;
  height: number;
  /** Rows from the top, left to right: pixel index in data order, or -1 for a gap. */
  cells: number[];
  /** Cell size, mm. */
  pitch: number;
  /** Pixels more than a tenth of a cell from their true place. */
  moved: number;
  /** The furthest any pixel moved, mm. */
  worst: number;
}

/** Grids stay this small so controllers and layout tools can hold them. */
export const MAX_SIDE = 256;

function nearestGap(px: MapPixel[]): number {
  // Bucketed by 100 mm so a big wall stays quick; lone pixels don't set the pitch.
  const at = new Map<string, MapPixel[]>();
  const key = (i: number, j: number) => `${i},${j}`;
  const cell = (v: number) => Math.floor(v / 100);
  for (const p of px) {
    const k = key(cell(p.x), cell(p.y));
    at.set(k, [...(at.get(k) ?? []), p]);
  }
  let best = Infinity;
  for (const p of px) {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const q of at.get(key(cell(p.x) + i, cell(p.y) + j)) ?? []) {
        const d = Math.hypot(p.x - q.x, p.y - q.y);
        if (q !== p && d > 1) best = Math.min(best, d);
      }
    }
  }
  return Number.isFinite(best) ? best : 100;
}

/** Lay pixels on a square grid. Regular walls land exactly; the rest take the nearest free cell. */
export function toGrid(px: MapPixel[]): PixelGrid {
  if (!px.length) return { width: 0, height: 0, cells: [], pitch: 1, moved: 0, worst: 0 };
  const ext = (k: 'x' | 'y') => px.reduce((m, p) => [Math.min(m[0], p[k]), Math.max(m[1], p[k])], [Infinity, -Infinity]);
  const [x0, x1] = ext('x');
  const [y0, y1] = ext('y');
  const floor = Math.max(x1 - x0, y1 - y0) / (MAX_SIDE - 2);
  const gap = nearestGap(px);
  const lay = (want: number): PixelGrid => {
    const pitch = Math.max(want, floor);
    const width = Math.round((x1 - x0) / pitch) + 1;
    const height = Math.round((y1 - y0) / pitch) + 1;
    const cells = new Array<number>(width * height).fill(-1);
    let moved = 0;
    let worst = 0;
    px.forEach((p, i) => {
      const fx = (p.x - x0) / pitch;
      const fy = (y1 - p.y) / pitch;
      let best = -1;
      let bd = Infinity;
      for (let r = 0; r <= Math.max(width, height) && r - 1 <= bd; r++) {
        for (let cy = Math.round(fy) - r; cy <= Math.round(fy) + r; cy++) {
          for (let cx = Math.round(fx) - r; cx <= Math.round(fx) + r; cx++) {
            if (Math.max(Math.abs(cx - Math.round(fx)), Math.abs(cy - Math.round(fy))) !== r) continue;
            if (cx < 0 || cy < 0 || cx >= width || cy >= height || cells[cy * width + cx] >= 0) continue;
            const d = Math.hypot(cx - fx, cy - fy);
            if (d < bd) {
              bd = d;
              best = cy * width + cx;
            }
          }
        }
      }
      if (best < 0) return;
      cells[best] = i;
      if (bd > 0.1) moved++;
      worst = Math.max(worst, bd * pitch);
    });
    return { width, height, cells, pitch, moved, worst };
  };
  const fits = (g: PixelGrid) => g.cells.reduce((s, c) => s + (c >= 0 ? 1 : 0), 0) === px.length;
  // Coarsest cell where no pixel is pushed past its own cell's corner by another.
  let grid = lay(gap);
  for (const k of [1, 0.85, 0.7, 0.5]) {
    grid = lay(gap * k);
    if (fits(grid) && grid.worst <= grid.pitch * 0.75) return grid;
  }
  if (!fits(grid)) throw new Error('Too many pixels sit on top of each other to lay out as a grid.');
  return grid;
}
