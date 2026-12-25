import type { ManifoldToplevel } from 'manifold-3d';
import { beforeAll, describe, expect, it } from 'vitest';
import { getFixture } from '../src/fixtures/registry';
import { resolveParams } from '../src/fixtures/util';
import { Geo } from '../src/geom/geo';
import { inArena, loadManifold, makeCtx } from '../src/geom/manifold';
import { T } from '../src/geom/mat';
import { BOARD_H, BOARD_WIDTHS, gridPos, gridSize, isSlot, nearestSlot, skadisDims, slotsOf } from '../src/skadis/board';
import type { Params } from '../src/types';
import { HOOK_FLOOR, hookDims, hookInPlace, hookPart, hookPocket } from '../src/skadis/hook';

let wasm: ManifoldToplevel;
beforeAll(async () => {
  wasm = await loadManifold();
});
const d = skadisDims({});

describe('SKÅDIS board pattern', () => {
  it('is two 40 mm grids, 20 mm apart both ways', () => {
    expect(isSlot(560, 1, 1, d)).toBe(true);
    expect(isSlot(560, 3, 1, d)).toBe(true);
    expect(isSlot(560, 2, 1, d)).toBe(false);
    expect(isSlot(560, 2, 2, d)).toBe(true);
    expect(gridPos(2, 2, d)).toEqual([40, 40]);
    expect(isSlot(560, 1, 1, { ...d, corner: false })).toBe(false);
  });

  it('is centred on each board, so it carries on across butted boards', () => {
    for (const w of BOARD_WIDTHS) {
      const { cols, rows } = gridSize(w, d);
      const [x, y] = gridPos(cols, rows, d);
      expect([w - x, BOARD_H - y]).toEqual([20, 20]);
      // Next board's column 1 is 40 mm on, with the same phase.
      expect(isSlot(w, cols, 1, d)).toBe(true);
    }
  });

  it('finds the nearest slot, and none off the board', () => {
    expect(nearestSlot(560, 21, 22, d)).toEqual([1, 1]);
    expect(nearestSlot(560, -5, 20, d)).toBeNull();
    for (const [c, r] of slotsOf(360, d)) expect(nearestSlot(360, ...gridPos(c, r, d), d)).toEqual([c, r]);
  });
});

describe('SKÅDIS hook', () => {
  const cases: Params[] = [
    {},
    { skPlay: 0.2 },
    { skPlay: 0.8 },
    { skThick: 3, skSlotW: 4.5, skSlotH: 14 },
    { skThick: 8, skSlotW: 6, skSlotH: 17 },
  ];

  it.each(cases)('passes the slot, drops and locks: %o', (p) => {
    inArena(wasm, () => {
      const g = new Geo(makeCtx(wasm));
      const dims = skadisDims(p);
      const h = hookDims(dims, 0.4);
      const slot = g.CS.hull([g.circle(dims.slotW / 2, 0, dims.slotH / 2 - dims.slotW / 2), g.circle(dims.slotW / 2, 0, -dims.slotH / 2 + dims.slotW / 2)]);
      const board = g.extrude(g.rect(80, 80).subtract(slot), -dims.thick, 0);
      const hook = hookInPlace(g, h);
      const hit = (dy: number, dz: number) => g.place(hook, T(0, dy, dz)).intersect(board).volume();
      // Hanging: clear of the board. The light's own back stops the foot at the face.
      expect(hit(0, 0)).toBeLessThan(0.05);
      // Lifted, it slides all the way out.
      for (let z = 0; z <= dims.thick + 4; z += 0.5) expect(hit(h.lift + 0.3, z)).toBeLessThan(0.05);
      // Hanging, it can't be pulled out or drop further.
      expect(hit(0, 1)).toBeGreaterThan(1);
      expect(hit(-0.5, 0) / dims.thick).toBeGreaterThan(0.1);
    });
  });

  it('slides up its pocket with the fit gap and cannot pull out of it', () => {
    inArena(wasm, () => {
      const g = new Geo(makeCtx(wasm));
      for (const fit of [0.2, 0.4, 0.8]) {
        const h = hookDims(d, fit);
        const hook = hookInPlace(g, h);
        const back = g.box([-20, -40, 0], [20, 20, HOOK_FLOOR]).subtract(hookPocket(g, h, fit));
        const hit = (dy: number, dz: number) => g.place(hook, T(0, dy, dz)).intersect(back).volume();
        for (const dy of [0, -3, -6, -9 - fit / 2]) expect(hit(dy, 0)).toBeLessThan(0.02);
        for (const dz of [-1, -2, -4]) expect(hit(-9 - fit / 2, dz)).toBeLessThan(0.02);
        expect(hit(0, -1)).toBeGreaterThan(1);
        expect(hit(1, 0)).toBeGreaterThan(1);
      }
    });
  });

  it('prints on its side with nothing overhanging', () => {
    inArena(wasm, () => {
      const g = new Geo(makeCtx(wasm));
      const { solid } = hookPart(g, hookDims(d, 0.4));
      // Every slice sits inside the one below it.
      for (let z = 0.2; z < 8; z += 0.5) expect(solid.slice(z + 0.5).subtract(solid.slice(z)).area()).toBeLessThan(0.02);
    });
  });

  it('warns when there is no room behind the board', () => {
    expect(hookDims(d, 0.4).warnings).toEqual([]);
    expect(hookDims({ ...d, rear: 3 }, 0.4).warnings[0]).toContain('behind the board');
  });
});

describe('SKÅDIS mounts on catalogue fixtures', () => {
  const cases: [string, Params][] = [
    ...['1', '2', '3'].map((rings) => ['hive', { rings }] as [string, Params]),
    ['hive', { rings: '1', pitch: 22 }],
    ['louver-sconce', {}],
    ['louver-sconce', { cells: 6, width: 70 }],
    ['litho-relight', { detail: 1.5 }],
    ['litho-relight', { detail: 1.5, grid: 'nodes' }],
  ];
  it.each(cases)('%s %o: plate and hooks clear every part', (id, extra) => {
    inArena(wasm, () => {
      const ctx = makeCtx(wasm);
      const g = new Geo(ctx);
      const def = getFixture(id);
      const plain = def.build(ctx, resolveParams(def, extra));
      const r = def.build(ctx, resolveParams(def, { ...extra, mount: 'skadis' }));
      expect(r.parts.map((p) => p.id)).toEqual([...plain.parts.map((p) => p.id), 'skadis-plate', 'skadis-hook']);
      const placed = r.parts.flatMap((p) => p.instances.map((m) => ({ id: p.id, solid: g.place(p.solid, m) })));
      for (const a of placed.filter((x) => x.id.startsWith('skadis'))) {
        for (const b of placed) if (a !== b) expect(a.solid.intersect(b.solid).volume(), `${a.id} × ${b.id}`).toBeLessThan(0.05);
      }
      const plate = r.parts.find((p) => p.id === 'skadis-plate')!;
      expect(plate.solid.decompose()).toHaveLength(1);
      expect(plate.solid.boundingBox().min[2]).toBeCloseTo(0, 6);
      // The plate touches the fixture's back, and its studs reach into the shell.
      const shell = placed[id === 'litho-relight' && extra.grid ? plain.parts.findIndex((p) => p.id === 'back') : 0].solid;
      const p = placed.find((x) => x.id === 'skadis-plate')!.solid;
      expect(p.minGap(shell, 5)).toBeLessThan(0.01);
      // Its studs are as big as a pan head, so if they go in at the entry and slide to the seat,
      // the fixture hangs on screws as well.
      const up = id === 'hive' ? [0, 1, 0] : [0, 0, 1];
      const back = id === 'hive' ? [0, 0, -1] : [0, 1, 0];
      const path = [...[0, 2, 4, 6, 8, 10].map((k) => [k, 0]), ...[2, 4, 6, 8].map((k) => [10, k])];
      for (const [down, away] of path) {
        const moved = p.translate([0, 1, 2].map((k) => back[k] * away - up[k] * down) as [number, number, number]);
        for (const b of placed) if (!b.id.startsWith('skadis')) expect(moved.intersect(b.solid).volume(), `${b.id} at ${down}/${away}`).toBeLessThan(0.05);
      }
      for (const x of plain.parts) expect(x.solid.decompose().length, x.id).toBe(1);
    });
  });
});
