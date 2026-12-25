import type { Manifold } from 'manifold-3d';
import { fitOf } from '../fit';
import { str } from '../fixtures/util';
import type { Geo, P2 } from '../geom/geo';
import { mul, T } from '../geom/mat';
import { pointInPolygon } from '../sketch/geom';
import type { Vec2 } from '../sketch/types';
import type { AssemblyStep, HardwareLine, Mat4, ParamSpec, Params, PartSpec, Vec3 } from '../types';
import { SKADIS_PARAMS, skadisDims, UNIT } from './board';
import { FOOT, HOOK_FLOOR, hookDims, hookPart, hookPocket, pocketBox } from './hook';

/**
 * Hanging an existing wall fixture on a SKÅDIS board: a flat plate that fills the fixture's own
 * keyholes on the front and takes two hooks on the back. The fixture's shell doesn't change.
 */

export const MOUNT_PARAMS: ParamSpec[] = [
  {
    key: 'mount',
    label: 'Hang on',
    type: 'select',
    default: 'screws',
    options: [
      { value: 'screws', label: 'Screws in the wall' },
      { value: 'skadis', label: 'IKEA SKÅDIS board' },
    ],
    group: 'Mounting',
    help: 'SKÅDIS adds a printed plate and two hooks. Not affiliated with IKEA. Print the T2 coupon first.',
  },
  ...SKADIS_PARAMS.map((p) => ({ ...p, when: { key: 'mount', value: 'skadis' } })),
];

export const onSkadis = (p: Params) => p.mount !== undefined && str(p, 'mount') === 'skadis';

export const KEYHOLE = { head: 9, shank: 4.6, slot: 10 };

/**
 * A stud for a keyhole, standing on a plate `t` thick: shank, then a 45° cone under the head so
 * it prints without support. The head clears a `floor` thick wall by `gap`.
 */
export function keyholeStud(g: Geo, t: number, floor: number, gap: number, side: number): Manifold {
  const zc = t + floor + gap;
  const shank = KEYHOLE.shank / 2 - side;
  const head = KEYHOLE.head / 2 - side;
  const cone = head - shank;
  return g.revolve(
    [
      [0, t - 0.5],
      [shank, t - 0.5],
      [shank, zc],
      [head, zc + cone],
      [head, zc + cone + 1],
      [0, zc + cone + 1],
    ],
    24,
  );
}

export interface MountSpec {
  /** Keyhole entries on the fixture's back, x right and y up as you face the fixture. */
  keyholes: Vec2[];
  /** Thickness of the wall the keyholes go through. */
  floor: number;
  /** The fixture's outline from the front, same frame. Convex. */
  outline: Vec2[];
  /** Room for a stud's head inside. Without it the plate keys into the holes and is glued. */
  headed: boolean;
  /** That frame, z=0 on the fixture's back face and +z toward the viewer, in the assembled fixture. */
  at: Mat4;
  /** Assembled direction from the wall to the viewer. */
  out: Vec3;
}

export interface Mount {
  parts: PartSpec<Manifold>[];
  steps: AssemblyStep[];
  hardware: HardwareLine[];
  warnings: string[];
}

export function skadisMount(g: Geo, params: Params, spec: MountSpec): Mount {
  const fit = fitOf(params);
  const side = fit / 2;
  const h = hookDims(skadisDims(params), fit);
  const t = HOOK_FLOOR;
  const box = pocketBox(h, fit);
  const ys = spec.outline.map((p) => p[1]);
  const top = Math.max(...ys);
  const bottom = Math.min(...ys);
  const mid = (top + bottom) / 2;

  // Hooks as far apart and as high as the outline allows, on slots 40 mm apart in one row.
  const reach = 3;
  const inside = (hx: number, y: number) =>
    [-1, 1].every((s) => [s * hx + box.x0 - reach, s * hx + box.x1 + reach].every((x) => [y - box.y - reach, y + box.y + reach].every((v) => pointInPolygon([x, v], spec.outline))));
  let hooks: { x: number; y: number } | null = null;
  for (let k = 4; k >= 1 && !hooks; k--) for (let y = top - 1; y >= mid - 1 && !hooks; y -= 1) if (inside(k * UNIT, y)) hooks = { x: k * UNIT, y };
  if (!hooks) return { parts: [], steps: [], hardware: [], warnings: ['This size is too small for two SKÅDIS hooks. Make it larger or hang it on screws.'] };
  const { x: hx, y: hy } = hooks;

  // The seat is the far end of the slot.
  const seats = spec.keyholes.map(([x, y]) => [x, y + KEYHOLE.slot] as Vec2);
  const halfW = Math.max(hx + box.x1 + reach, ...spec.keyholes.map(([x]) => Math.abs(x) + 8));
  const outline = g.poly(spec.outline as P2[]).offset(-1.5, 'Miter');
  const outer = g.CS.square([2 * halfW, top - bottom], false).translate([-halfW, bottom]).intersect(outline);
  // Open the middle below the hooks to save plastic, but leave a frame so the fixture hangs plumb.
  const keep = g.CS.union([
    outer.subtract(outer.offset(-10, 'Miter')),
    g.rect(2 * halfW, 2 * (box.y + 6), 0, hy).intersect(outer),
    ...spec.keyholes.map(([x, y]) => g.rect(18, KEYHOLE.slot + 18, x, y + KEYHOLE.slot / 2).intersect(outer)),
    ...spec.keyholes.map(([, y]) => g.rect(2 * halfW, 14, 0, y + KEYHOLE.slot / 2).intersect(outer)),
  ]);
  const pocket = hookPocket(g, h, fit);
  const key = g.CS.union([g.circle(KEYHOLE.head / 2), g.rect(KEYHOLE.shank, KEYHOLE.slot, 0, KEYHOLE.slot / 2), g.circle(KEYHOLE.shank / 2, 0, KEYHOLE.slot)]).offset(-side, 'Round');
  const studs = spec.headed
    ? seats.map(([x, y]) => g.place(keyholeStud(g, t, spec.floor, Math.max(0.2, fit), side), T(x, y, 0)))
    : spec.keyholes.map(([x, y]) => g.extrude(key.translate([x, y]), t - 0.5, t + spec.floor - 0.5));
  const plate = g.union([
    g.cut(g.extrude(keep, 0, t), [-1, 1].map((s) => g.place(pocket, T(s * hx, hy + h.drop, 0)))),
    ...studs,
  ]);

  const back = mul(spec.at, T(0, 0, -t));
  const hook = hookPart(g, h);
  const push = (k: number): Vec3 => [-spec.out[0] * k, -spec.out[1] * k, -spec.out[2] * k];
  return {
    parts: [
      { id: 'skadis-plate', name: 'SKÅDIS adapter plate', role: 'body', solid: plate, instances: [back], explode: push(1.2), note: 'Hook pockets on the bed, studs up.' },
      { id: 'skadis-hook', name: 'SKÅDIS hook', role: 'body', solid: hook.solid, instances: [-1, 1].map((s) => mul(back, T(s * hx, hy + h.drop, 0), hook.instance)), explode: push(2), note: 'On its side, no supports, four walls or more. PETG is tougher than PLA here.' },
    ],
    steps: [
      spec.headed
        ? { title: 'Fit the SKÅDIS plate', parts: ['skadis-plate'], note: 'Studs into the keyholes, then slide the fixture down until they seat.' }
        : { title: 'Glue on the SKÅDIS plate', parts: ['skadis-plate'], hardware: 'Epoxy or CA glue', note: 'It keys into the keyholes. Glue the whole face and let it cure before hanging.' },
      { title: 'Fit the hooks', parts: ['skadis-hook'], note: `Foot into the open end of each pocket, slide it up until it stops. ${FOOT.len} mm of engagement.` },
      { title: 'Hang it on the board', note: `Hold it ${Math.ceil(h.lift + 1)} mm high, push both hooks through slots ${2 * hx} mm apart in one row, and let it drop. No load rating for the board is confirmed here, so check IKEA's instructions.` },
    ],
    hardware: [{ item: 'IKEA SKÅDIS pegboard', qty: 1, note: 'Screwed to the wall with its own spacers' }],
    warnings: h.warnings,
  };
}
