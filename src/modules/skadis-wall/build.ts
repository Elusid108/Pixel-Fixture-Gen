import type { CrossSection, Manifold } from 'manifold-3d';
import { str } from '../../fixtures/util';
import { Geo, type P2 } from '../../geom/geo';
import { apply, mul, Rx, Rz, T } from '../../geom/mat';
import { socketCutter } from '../../pixels/sockets';
import type { Vec2 } from '../../sketch/types';
import { hookPart, hookPocket } from '../../skadis/hook';
import type { FixtureDef, HardwareLine, Mat4, PartSpec, PixelPlacement, ScheduleLine, Vec3 } from '../../types';
import { idsOf, mm, steps } from '../shared/assembly';
import { planeFrame, plural } from '../shared/layout';
import { FEATURE_FLOOR, featurePcbs, layoutSkadis, LEDGE, turn, WALL, type SkBody, type SkDims, type SkPlaced } from './layout';
import { DIR_DEG, parseDesign, SK_START_LABEL, type SkLight } from './model';
import { SK_PARAMS } from './params';
import { WALL_PLANE } from './system';

/** Skirt that locates the diffuser cap inside the tray. */
const SKIRT = { t: 1.2, h: 4 };
const BAFFLE_T = 1.2;
/** PETG, g/cm³. */
const DENSITY = 1.27;

const P = (l: Vec2[]) => l as P2[];

/** Pockets for a body's hooks, in the body's frame. */
function pockets(g: Geo, d: SkDims, b: SkBody): Manifold[] {
  const one = hookPocket(g, d.hook, d.fit);
  return b.hooks.map((h) => {
    const at = turn([h[0] - b.at[0], h[1] - b.at[1]], -b.deg);
    return g.place(one, mul(T(at[0], at[1], 0), Rz(-b.deg), T(0, d.hook.drop, 0)));
  });
}

/** The diffuser: a face over the whole outline with a skirt that drops into the tray. Printed face down. */
function cap(g: Geo, d: SkDims, outline: CrossSection): Manifold {
  const o = outline.offset(-(WALL + d.side), 'Miter', 2);
  return g.union([g.extrude(outline, 0, d.diffuser), g.extrude(o.subtract(o.offset(-SKIRT.t, 'Miter', 2)), d.diffuser - 0.01, d.diffuser + SKIRT.h)]).mirror([1, 0, 0]);
}

/** Wire notches at the back of the tray, every 40 mm along a side so neighbours line up. */
function sideNotches(g: Geo, size: number, z0: number): Manifold[] {
  const out: Manifold[] = [];
  for (let at = -size / 2 + 20; at < size / 2; at += 40) {
    for (const s of [-1, 1]) {
      const x = [(s * size) / 2 - 6, (s * size) / 2 + 6];
      out.push(g.box([x[0], at - 6, z0], [x[1], at + 6, z0 + 8]), g.box([at - 6, x[0], z0], [at + 6, x[1], z0 + 8]));
    }
  }
  return out;
}

interface Kit {
  /** Layers from the back, printed solid plus its height and any flip in the light. */
  layers: { id: string; name: string; role: PartSpec<Manifold>['role']; solid: Manifold; at: Mat4; explode: number; note?: string }[];
  top: number;
}

/** Pucks and tiles: tray, pixel carrier, baffle grid (tiles) and diffuser cap. */
function cellKit(g: Geo, d: SkDims, b: SkBody, size: number, tile: boolean): Kit {
  const out = g.poly(P(b.outline));
  const well = out.offset(-WALL, 'Miter', 2);
  const tray = g.cut(g.extrude(out, 0, d.zRim), [
    g.extrude(well.offset(-LEDGE, 'Miter', 2), d.floor, d.zRim + 1),
    g.extrude(well, d.zLedge, d.zRim + 1),
    ...sideNotches(g, size, d.floor),
    ...pockets(g, d, b),
  ]);
  const socket = socketCutter(g, d.pixel, { tol: d.seat });
  const carrier = g.cut(g.extrude(well.offset(-d.side, 'Miter', 2), 0, d.carrierT), b.px.map(([x, y]) => g.place(socket, T(x, y, d.carrierT))));
  const layers: Kit['layers'] = [
    { id: 'tray', name: 'tray', role: 'body', solid: tray, at: T(0, 0, 0), explode: 0, note: 'Back down, no supports. The hook pocket opens on the bed.' },
    { id: 'carrier', name: 'pixel carrier', role: 'body', solid: carrier, at: T(0, 0, d.zLedge), explode: 0.8 },
  ];
  if (tile) {
    // Inside the cap's skirt; the outer cells are a little narrower for it.
    const edge = well.offset(-(2 * d.side + SKIRT.t), 'Miter', 2);
    const cells = g.CS.union(b.px.map(([x, y]) => g.rect(d.pitch - BAFFLE_T, d.pitch - BAFFLE_T, x, y))).intersect(edge.offset(-BAFFLE_T, 'Miter', 2));
    layers.push({ id: 'baffle', name: 'baffle grid', role: 'baffle', solid: g.extrude(edge.subtract(cells), 0, d.zRim - d.zPixel - 0.2), at: T(0, 0, d.zPixel), explode: 1.6 });
  }
  layers.push({ id: 'cap', name: 'diffuser', role: 'diffuser', solid: cap(g, d, out), at: mul(T(0, 0, d.zRim + d.diffuser), Rx(180), Rz(180)), explode: 2.4, note: 'Face down. Butts against its neighbours, so no dark rim shows.' });
  return { layers, top: d.zRim + d.diffuser };
}

/** Bars: a channel with the strip on its floor and a diffuser cap. */
function barKit(g: Geo, d: SkDims, b: SkBody): Kit {
  const out = g.poly(P(b.outline));
  const L = b.outline[1][0] - b.outline[0][0];
  const tray = g.cut(g.extrude(out, 0, d.zBarRim), [
    g.extrude(out.offset(-WALL, 'Miter', 2), d.floor, d.zBarRim + 1),
    ...[-1, 1].map((s) => g.box([(s * L) / 2 - 4, -6, d.floor], [(s * L) / 2 + 4, 6, d.floor + 7])),
    ...pockets(g, d, b),
  ]);
  return {
    layers: [
      { id: 'tray', name: 'channel', role: 'body', solid: tray, at: T(0, 0, 0), explode: 0, note: 'Back down, no supports.' },
      { id: 'cap', name: 'diffuser', role: 'diffuser', solid: cap(g, d, out), at: mul(T(0, 0, d.zBarRim + d.diffuser), Rx(180), Rz(180)), explode: 1.6, note: 'Face down.' },
    ],
    top: d.zBarRim + d.diffuser,
  };
}

/** Halos and starbursts: PCBs set into a thick back, ribs on a starburst, one diffuser. */
function featureKit(g: Geo, d: SkDims, b: SkBody, l: Extract<SkLight, { kind: 'halo' | 'burst' }>): Kit {
  const out = g.poly(P(b.outline));
  const f = FEATURE_FLOOR;
  const pcbs = featurePcbs(l.kind, l.size);
  const inner = out.offset(-WALL, 'Miter', 2);
  const rim = l.size / 2;
  const cuts: Manifold[] = [g.extrude(inner, f, d.zFeatureRim + 1)];
  for (const p of pcbs) cuts.push(g.place(socketCutter(g, p.pixel, { tol: d.seat, wire: 0 }), T(0, 0, f)));
  // Lead channel under the PCBs and out through both sides, clear of the hook pockets behind it.
  cuts.push(g.box([-rim - 1, -4, f - 3.8], [rim + 1, 4, f + 0.1]), ...[-1, 1].map((s) => g.box([Math.min(s * (rim * 0.6), s * (rim + 1)), -6, f - 3.8], [Math.max(s * (rim * 0.6), s * (rim + 1)), 6, f + 5])));
  cuts.push(...pockets(g, d, b));
  const layers: Kit['layers'] = [{ id: 'tray', name: 'body', role: 'body', solid: g.cut(g.extrude(out, 0, d.zFeatureRim), cuts), at: T(0, 0, 0), explode: 0, note: 'Back down, no supports.' }];
  if (l.kind === 'burst') {
    // Twelve ribs split the light into rays. They stand on their own ring outside the PCBs.
    const r0 = Math.max(...pcbs.map((p) => (p.pixel.shape.kind === 'ring' ? p.pixel.shape.od / 2 : p.pixel.shape.kind === 'round' ? p.pixel.shape.d / 2 : 0))) + 1;
    const ribs = g.CS.union([
      g.circle(r0 + 1.6).subtract(g.circle(r0)),
      ...Array.from({ length: 12 }, (_, i) => g.rect(rim, 1.2, r0 + 0.8 + rim / 2, 0).rotate(i * 30 + 15)),
    ]).intersect(inner.offset(-(2 * d.side + SKIRT.t), 'Miter', 2));
    // Low enough to pass under the cap, notched where the leads run.
    const h = d.zFeatureRim - f - 0.2;
    layers.push({ id: 'rays', name: 'ray baffle', role: 'baffle', solid: g.extrude(ribs, 0, h), at: T(0, 0, f), explode: 0.9 });
  }
  layers.push({ id: 'cap', name: 'diffuser', role: 'diffuser', solid: cap(g, d, out), at: mul(T(0, 0, d.zFeatureRim + d.diffuser), Rx(180), Rz(180)), explode: 1.8, note: 'Face down.' });
  return { layers, top: d.zFeatureRim + d.diffuser };
}

export const skadisWall: FixtureDef = {
  id: 'skadis-wall',
  code: 'M8',
  name: 'SKÅDIS wall',
  family: 'modular',
  tagline: 'Pixel lights that hook onto IKEA SKÅDIS pegboards.',
  description:
    'Lay out your boards, hang pucks, gapless tiles, strip bars, halos and starbursts on their slots, and print them. Every light hooks on without tools and lifts off again. Wiring stays in front of the board. Board sizes are community measurements, so print the T2 coupon first. Not affiliated with IKEA.',
  params: SK_PARAMS,
  build(ctx, params) {
    const g = new Geo(ctx);
    const design = parseDesign(str(params, 'design'));
    const L = layoutSkadis(design, params);
    const d = L.dims;
    const warnings = [...L.warnings];
    const lights = L.lights.filter((p) => !p.problem);
    if (!lights.length) return { parts: [], pixels: [], schedule: [], hardware: [], warnings };

    const wallM = planeFrame(WALL_PLANE);
    const out: Vec3 = [0, -1, 0];
    const parts = new Map<string, PartSpec<Manifold>>();
    const tops = new Map<string, number>();
    const hook = hookPart(g, d.hook);
    const hooks: Mat4[] = [];
    const kits = new Map<string, Kit>();
    const grams = new Map<string, number>();
    const vol = new Map<string, number>();

    for (const p of lights) {
      const l = p.light;
      for (const b of p.bodies) {
        let kit = kits.get(b.type);
        if (!kit) {
          kit = l.kind === 'bar' ? barKit(g, d, b) : l.kind === 'puck' ? cellKit(g, d, b, 40, false) : l.kind === 'tile' ? cellKit(g, d, b, l.size, true) : featureKit(g, d, b, l);
          kits.set(b.type, kit);
          tops.set(l.kind, kit.top);
          vol.set(b.type, kit.layers.reduce((s, x) => s + x.solid.volume(), 0) + b.hooks.length * hook.solid.volume());
        }
        const what = l.kind === 'bar' ? `Bar ${b.type.split('-')[2]}-slot${DIR_DEG[l.dir] ? ` ${DIR_DEG[l.dir]}°` : ''}` : p.name;
        const M = mul(wallM, T(p.center[0] + b.at[0], p.center[1] + b.at[1], 0), Rz(b.deg));
        for (const x of kit.layers) {
          const id = `${b.type}-${x.id}`;
          let part = parts.get(id);
          if (!part) {
            part = { id, name: `${what} ${x.name}`, role: x.role, solid: x.solid, instances: [], explode: [out[0] * x.explode, out[1] * x.explode, 0], note: x.note };
            parts.set(id, part);
          }
          part.instances.push(mul(M, x.at));
        }
        for (const h of b.hooks) hooks.push(mul(wallM, T(p.center[0] + h[0], p.center[1] + h[1] + d.hook.drop, 0), hook.instance));
        grams.set(l.board, (grams.get(l.board) ?? 0) + (vol.get(b.type)! / 1000) * DENSITY);
      }
    }
    const list = [...parts.values()];
    list.push({ id: 'hook', name: 'SKÅDIS hook', role: 'body', solid: hook.solid, instances: hooks, explode: [0, 1, 0], note: 'On its side, no supports, four walls or more. PETG is tougher than PLA here.' });

    /* ---------- Pixels and schedule, in data order ---------- */
    const pixels: PixelPlacement[] = [];
    const schedule: ScheduleLine[] = [];
    const boardAt = new Map(design.boards.map((b) => [b.id, b]));
    const topOf = (p: SkPlaced) => kits.get(p.bodies[0].type)!.top;
    for (const p of lights) {
      const l = p.light;
      for (const q of p.px) pixels.push({ pos: apply(wallM, [q[0], q[1], topOf(p)]), normal: out, unit: p.unit, output: p.output });
      const position = `${boardAt.get(l.board)!.id}, column ${l.c}, row ${l.r}`;
      const via = p.jump === 0 ? `Data in, output ${p.output + 1}.` : p.linked ? 'From its neighbour, through the side notch.' : `Extension lead from the previous light, ${Math.round(p.jump)} mm.`;
      if (l.kind === 'halo' || l.kind === 'burst') {
        for (const c of featurePcbs(l.kind, l.size)) schedule.push({ unit: p.unit, position, purpose: p.name, pixelId: c.pixel.id, units: 1, px: c.px, notes: via });
      } else if (l.kind === 'bar') {
        const pitch = d.strip.shape.kind === 'strip' ? d.strip.shape.pitch : 1000 / 60;
        schedule.push({ unit: p.unit, position, purpose: p.name, pixelId: p.pixelId, units: Math.round(p.px.length * pitch), px: p.px.length, notes: `${via}${p.bodies.length > 1 ? ` Prints in ${p.bodies.length} lengths; jumper the strip between them.` : ''}` });
      } else {
        schedule.push({ unit: p.unit, position, purpose: p.name, pixelId: p.pixelId, units: p.px.length, px: p.px.length, notes: via });
      }
    }

    /* ---------- Hardware ---------- */
    const gaps = lights.filter((p) => p.jump > 0 && !p.linked);
    const hardware: HardwareLine[] = [];
    for (const w of [...new Set(design.boards.map((b) => b.w))].sort((a, b) => a - b)) {
      hardware.push({ item: `IKEA SKÅDIS pegboard ${w / 10} × 56 cm`, qty: design.boards.filter((b) => b.w === w).length, note: 'Screwed to the wall with its own spacers' });
    }
    hardware.push({ item: 'JST-SM 3-pin pigtail pair', qty: lights.length, note: 'So any light lifts off on its own' });
    if (gaps.length) hardware.push({ item: 'JST-SM extension lead', qty: gaps.length, note: `Longest ${Math.round(Math.max(...gaps.map((p) => p.jump)))} mm (${gaps.slice(0, 6).map((p) => p.unit).join(', ')}${gaps.length > 6 ? '…' : ''})` });
    hardware.push({ item: 'Pixel controller output', qty: L.outputs.filter((v) => v > 0).length, note: `BSKR, WLED or xLights-compatible. ${L.outputs.map((v, i) => `Output ${i + 1}: ${v} px`).join(', ')}` });

    const kindIds = (...ks: string[]) => idsOf(list, (id) => ks.some((k) => id.startsWith(`${k}-`)));
    const lift = d.hook.lift + 1;
    const heavy = [...grams.entries()].map(([id, w]) => `${id} ${(w / 1000).toFixed(1)} kg`).join(', ');
    const assembly = steps(list, [
      { title: 'Prove the hook', note: 'Print the T2 coupon and set Board thickness and Hook side play from it before printing the wall. The board sizes here are community measurements.' },
      { title: 'Load the pucks and tiles', parts: kindIds('puck', 'tile'), hardware: d.pixel.name, note: `Pixels into the carriers, ${mm(d.seat)} mm seat clearance, then carrier onto the tray ledge with the leads out through the side notches. Baffle next, diffuser on last.` },
      { title: 'Load the bars', parts: kindIds('bar'), hardware: d.strip.name, note: 'Strip down the middle of the channel floor, leads out of the ends, diffuser on.' },
      { title: 'Load the halos and starbursts', parts: kindIds('halo', 'burst'), note: 'PCBs into their seats, ring first into the jewel, leads along the channel. Ray baffle, then diffuser.' },
      { title: 'Fit the hooks', parts: ['hook'], note: `Foot into the open end of the pocket, slide it up until it stops. ${plural(hooks.length, 'hook')}.` },
      { title: 'Hang from the bottom row up', note: `Hold each light ${Math.ceil(lift)} mm high, push the hooks through and let it drop. A light needs that room above it, so work upward, and take them down from the top.` },
      { title: 'Join the data', note: `Start at ${lights[0].unit} (${SK_START_LABEL[design.start].toLowerCase()} unless you ordered it by hand) and plug each light into the next.` },
      { title: 'Check the load', note: `Printed solid this is at most: ${heavy}, plus pixels and wiring. Sparse infill cuts it a lot. No load rating for the board is confirmed here, so check IKEA's instructions and your wall fixings.` },
    ]);
    const node = d.pixel.form === 'node';
    const vols = lights.reduce((s, p) => s + p.bodies.reduce((q, b) => q + Math.abs(g.poly(P(b.outline)).area()) * (p.light.kind === 'bar' ? d.zBarRim - d.floor : p.light.kind === 'puck' || p.light.kind === 'tile' ? d.zRim - d.floor : d.zFeatureRim - FEATURE_FLOOR), 0), 0);
    if (node && Math.max(...tops.values()) > 60) warnings.push(`Pucks and tiles stand ${Math.round(Math.max(...tops.values()))} mm off the board. Pixel PCBs or less diffusion depth make them slimmer.`);
    return { parts: list, pixels, schedule, hardware, warnings, assembly, enclosureCm3: vols / 1000 };
  },
};
