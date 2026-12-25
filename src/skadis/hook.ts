import type { Manifold } from 'manifold-3d';
import { layFlat } from '../fixtures/util';
import type { Geo, P2 } from '../geom/geo';
import { basis } from '../geom/vec';
import type { Mat4 } from '../types';
import type { SkadisDims } from './board';

/**
 * The hook every SKÅDIS light hangs on, as its own part.
 *
 * Slot frame: origin at the slot's centre on the board's front face, x right, y up, z toward
 * the viewer. The hook goes in level, then drops: its neck rests on the slot's floor and the
 * lip hangs behind the board. To come off, a light lifts by `lift`.
 *
 * It prints on its side, flat with no supports, so the layers run along the load. The foot is
 * a half dovetail (one square flank, one at 45°), which is what lets it print that way. The
 * light's back has a matching pocket: push the foot into the open end, slide the hook up.
 * The light's weight then keeps it seated.
 */

/** Foot length (y), depth into the light (z) and how far the flank flares (x). */
export const FOOT = { len: 9, depth: 3.5, flare: 3.5 };
/** Back plate a pocket needs: the pocket plus a skin. */
export const HOOK_FLOOR = 5;
const LIP_T = 3;
/** Play between the lip and the back of the board. */
const GRIP = 0.3;
/** Vertical play while the hook goes through the slot. */
const PASS = 1;

export interface HookDims {
  w: number;
  neckH: number;
  lip: number;
  neckB: number;
  neckT: number;
  /** Back of the board to the lip, and the lip's outer face (both negative z). */
  zi: number;
  zo: number;
  footB: number;
  footT: number;
  /** How far a light has to rise to come off. */
  lift: number;
  /** The slot's centre sits this far above the middle of the pocket. */
  drop: number;
  warnings: string[];
}

export function hookDims(d: SkadisDims, fit: number): HookDims {
  const w = d.slotW - d.play;
  // The slot's ends are half round, so a square-cornered neck stops short of them.
  const r = d.slotW / 2;
  const sag = r - Math.sqrt(Math.max(0, r * r - (w / 2) ** 2));
  const usable = d.slotH - 2 * sag - PASS;
  const neckH = usable / 2;
  const lip = usable - neckH;
  const neckB = -d.slotH / 2 + sag;
  const footB = neckB - 0.4;
  const zi = -(d.thick + GRIP);
  const warnings: string[] = [];
  const need = GRIP + LIP_T;
  if (d.rear < need + 0.2) warnings.push(`Hooks need ${(need + 0.2).toFixed(1)} mm behind the board, but only ${d.rear} mm is set. Space the board off the wall.`);
  return { w, neckH, lip, neckB, neckT: neckB + neckH, zi, zo: zi - LIP_T, footB, footT: footB + FOOT.len, lift: lip, drop: -(footB - fit / 2), warnings };
}

/** Local (a, b, c) → (y, z, x): sections drawn in (y, z) and extruded across x. */
const ACROSS_X = basis([0, 1, 0], [0, 0, 1], [1, 0, 0]);
/** Local (a, b, c) → (x, z, −y): sections drawn in (x, z) and extruded down y. */
const DOWN_Y = basis([1, 0, 0], [0, 0, 1], [0, -1, 0]);
/** Slot frame → print frame: x up. */
const ON_SIDE = basis([0, 0, 1], [1, 0, 0], [0, 1, 0]);

/** The neck and lip in (y, z), closed at z = `front`. */
export function neckProfile(h: HookDims, front = 0): P2[] {
  const tip = h.neckB - h.lip;
  return [
    [h.neckT, front],
    [h.neckT, h.zo],
    [tip + 1, h.zo],
    [tip, h.zo + 1],
    [tip, h.zi],
    [h.neckB, h.zi],
    [h.neckB, front],
  ];
}

/** The hook where it hangs, in the slot frame. */
export function hookInPlace(g: Geo, h: HookDims): Manifold {
  const x = h.w / 2;
  const side = g.CS.union([g.poly(neckProfile(h, 0.5)), g.rect(FOOT.len, FOOT.depth, (h.footB + h.footT) / 2, FOOT.depth / 2)]);
  const flare = g.poly([
    [0, 0],
    [x, 0],
    [x + FOOT.flare, FOOT.depth],
    [0, FOOT.depth],
  ]);
  return g.union([g.place(g.extrude(side, -x, x), ACROSS_X), g.place(g.extrude(flare, -h.footT, -h.footB), DOWN_Y)]);
}

/** The hook on the bed, and the transform that puts it back in the slot frame. */
export function hookPart(g: Geo, h: HookDims): { solid: Manifold; instance: Mat4 } {
  return layFlat(g, hookInPlace(g, h), ON_SIDE);
}

/**
 * The pocket a light's back needs, in the slot frame with the light's back at z=0: an open
 * bay the foot pushes into, and the undercut run above it where the foot ends up. `fit` is
 * the total gap, half on every face.
 */
export function hookPocket(g: Geo, h: HookDims, fit: number): Manifold {
  const s = fit / 2;
  const x = h.w / 2;
  const run = g
    .poly([
      [-x, -1],
      [x, -1],
      [x, 0],
      [x + FOOT.flare, FOOT.depth],
      [-x, FOOT.depth],
    ])
    .offset(s, 'Miter');
  return g.union([
    g.place(g.extrude(run, -(h.footT + s), -(h.footB - 0.5)), DOWN_Y),
    g.box([-x - s, h.footB - FOOT.len - fit, -1], [x + FOOT.flare + 2 * s, h.footB, FOOT.depth + s]),
  ]);
}

/** Pocket extents about the light's own origin (`drop` below the slot): half height, left, right. */
export const pocketBox = (h: HookDims, fit: number) => ({ y: FOOT.len + fit / 2, x0: -h.w / 2 - fit / 2, x1: h.w / 2 + FOOT.flare + fit });
export { ACROSS_X, ON_SIDE };
