import type { Manifold } from 'manifold-3d';
import { FIT_PARAMS, fitOf } from '../fit';
import { Geo } from '../geom/geo';
import { mul, T } from '../geom/mat';
import { SKADIS_PARAMS, skadisDims } from '../skadis/board';
import { ACROSS_X, HOOK_FLOOR, hookDims, hookPart, hookPocket, neckProfile, ON_SIDE } from '../skadis/hook';
import type { FixtureDef, PartSpec } from '../types';
import { layFlat } from './util';

/** Board thicknesses and side plays either side of the settings. */
export const couponSteps = (thick: number, play: number) => ({
  thick: [thick - 0.5, thick, thick + 0.5].map((v) => Math.round(v * 10) / 10),
  play: [play - 0.1, play, play + 0.1].map((v) => Math.max(0.1, Math.round(v * 10) / 10)),
});

/**
 * T2 SKÅDIS hook coupon: nine test hooks (three board thicknesses by three side plays), each on
 * a flag engraved with both numbers, plus the real hook and a block with its pocket.
 */
export const skadisCoupon: FixtureDef = {
  id: 'skadis-coupon',
  code: 'T2',
  name: 'SKÅDIS hook coupon',
  family: 'utility',
  tagline: 'Print before anything for a SKÅDIS board. Nine hooks find your board’s thickness and slot fit.',
  description:
    'The board sizes in this app come from community measurements, not from IKEA. Print this first, push each hook into a slot and let it drop. Keep the one that locks without rattling, then set its two numbers as Board thickness and Hook side play. The block and spare hook test the pocket every SKÅDIS light has on its back. Not affiliated with IKEA.',
  params: [...SKADIS_PARAMS, ...FIT_PARAMS],
  build(ctx, params) {
    const g = new Geo(ctx);
    const base = skadisDims(params);
    const fit = fitOf(params);
    const steps = couponSteps(base.thick, base.play);
    const parts: PartSpec<Manifold>[] = [];
    const warnings = [...hookDims(base, fit).warnings];
    steps.thick.forEach((thick, i) =>
      steps.play.forEach((play, j) => {
        const h = hookDims({ ...base, thick, play }, fit);
        const x = h.w / 2;
        // Flag: a plate in line with the neck, to hold and to read.
        const flag = g.CS.union([g.poly(neckProfile(h, 1)), g.roundRect(18, 20, 1.5, h.neckB + 6, 10)]);
        // Read from the top of the print, two short lines.
        const text = g.CS.union([g.text(`T${thick.toFixed(1)}`, 4, 0.7).translate([h.neckB + 6, 13.5]), g.text(`P${play.toFixed(1)}`, 4, 0.7).translate([h.neckB + 6, 6])]);
        const solid = g.place(g.extrude(flag, -x, x).subtract(g.extrude(text, x - 0.6, x + 1)), ACROSS_X);
        const flat = layFlat(g, solid, ON_SIDE);
        parts.push({
          id: `test-${i}${j}`,
          name: `Test hook T${thick.toFixed(1)} P${play.toFixed(1)}`,
          role: 'body',
          solid: flat.solid,
          instances: [mul(T((j - 1) * 40, (i - 1) * 40, 0), flat.instance)],
          explode: [0, 0, 1],
          note: `For a ${thick.toFixed(1)} mm board, ${play.toFixed(1)} mm side play.`,
        });
      }),
    );
    const h = hookDims(base, fit);
    const hook = hookPart(g, h);
    const block = g.cut(g.extrude(g.roundRect(28, 28, 3), 0, HOOK_FLOOR), [g.place(hookPocket(g, h, fit), T(0, h.drop, 0))]);
    const at = T(100, 0, 0);
    parts.push(
      { id: 'block', name: 'Pocket block', role: 'body', solid: block, instances: [at], explode: [0, 0, 1], note: 'Pocket down on the plate, as every light prints.' },
      { id: 'hook', name: 'SKÅDIS hook', role: 'body', solid: hook.solid, instances: [mul(at, T(0, h.drop, 0), hook.instance)], note: 'On its side, no supports. PETG is tougher than PLA here.' },
    );
    return {
      parts,
      pixels: [],
      schedule: [],
      hardware: [],
      warnings,
      assembly: [
        { title: 'Print one plate', parts: parts.map((p) => p.id), note: 'Hooks on their sides, no supports, in the filament you will use for the wall.' },
        { title: 'Try the nine hooks', parts: parts.filter((p) => p.id.startsWith('test-')).map((p) => p.id), note: 'T is board thickness, P is side play. Push one level into a slot, then let it drop. The lip should lock behind the board without rattling.' },
        { title: 'Try the pocket', parts: ['block', 'hook'], note: 'Push the hook’s foot into the open end of the pocket and slide it up until it stops.' },
        { title: 'Set the numbers', note: 'Enter the T and P that fitted as Board thickness and Hook side play on anything that hangs on SKÅDIS.' },
      ],
    };
  },
};
