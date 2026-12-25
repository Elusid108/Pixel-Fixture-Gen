import { beforeAll, describe, expect, it } from 'vitest';
import type { ManifoldToplevel } from 'manifold-3d';
import { resolveParams } from '../src/fixtures/util';
import { inArena, loadManifold, makeCtx } from '../src/geom/manifold';
import { Geo } from '../src/geom/geo';
import { skadisWall } from '../src/modules/skadis-wall/build';
import { barChunks, cellGrid, layoutSkadis, overlap, skDims, splitOutputs } from '../src/modules/skadis-wall/layout';
import { emptyDesign, parseDesign, type SkDesign } from '../src/modules/skadis-wall/model';
import { addLights, coverBoards, dropLights, fromPaths, fromRegions, skadisWallCore, type NewLight } from '../src/modules/skadis-wall/system';
import { planeXZ, type Vec2 } from '../src/sketch/types';
import type { Params } from '../src/types';

let wasm: ManifoldToplevel;
beforeAll(async () => {
  wasm = await loadManifold();
});

const preset = (id: string) => skadisWallCore.presets.find((p) => p.id === id)!.make();
const one = (l: Omit<NewLight, 'board'>): SkDesign => ({ ...emptyDesign(), boards: [{ id: 'B1', x: 0, y: 0, w: 760 }], lights: [{ ...l, board: 'B1', id: 'L1' } as never] });

describe('M8 layout', () => {
  it('fills every slot cell of the presets with nothing left out', () => {
    const want = { tiles: [98, 392], pucks: [196, 196], chevrons: [6, 0], mixed: [15, 0] } as const;
    for (const [id, [lights, px]] of Object.entries(want)) {
      const L = layoutSkadis(preset(id), {});
      expect(L.lights, id).toHaveLength(lights);
      expect(L.lights.filter((p) => p.problem), id).toHaveLength(0);
      if (px) expect(L.px).toBe(px);
    }
  });

  it('keeps the pixel pitch across tile and board seams', () => {
    for (const [pitch, n] of [['40', 392], ['20', 1568]] as const) {
      const L = layoutSkadis(preset('tiles'), { pitch });
      const xs = [...new Set(L.lights.flatMap((p) => p.px.map((q) => Math.round(q[0] * 100) / 100)))].sort((a, b) => a - b);
      const ys = [...new Set(L.lights.flatMap((p) => p.px.map((q) => Math.round(q[1] * 100) / 100)))].sort((a, b) => a - b);
      for (const v of [xs, ys]) for (let i = 1; i < v.length; i++) expect(v[i] - v[i - 1]).toBeCloseTo(Number(pitch), 6);
      expect(xs.length * ys.length).toBe(n);
      expect(L.px).toBe(n);
    }
  });

  it('flags lights that miss a slot or overlap, and builds the rest', () => {
    const d = one({ kind: 'puck', shape: 'round', c: 5, r: 5 } as NewLight);
    d.lights.push({ id: 'L2', kind: 'puck', shape: 'hex', board: 'B1', c: 6, r: 5 }, { id: 'L3', kind: 'tile', size: 80, board: 'B1', c: 6, r: 6 }, { id: 'L4', kind: 'puck', shape: 'hex', board: 'B1', c: 11, r: 5 });
    const L = layoutSkadis(d, {});
    expect(L.byId.get('L2')!.problem).toMatch(/misses/);
    expect(L.byId.get('L3')!.problem).toMatch(/overlaps/);
    expect(L.lights.filter((p) => !p.problem).map((p) => p.id)).toEqual(['L1', 'L4']);
    expect(L.warnings.join()).toMatch(/2 lights left out/);
  });

  it('wires in a serpentine, by hand first, and splits outputs evenly', () => {
    const d = preset('pucks');
    const L = layoutSkadis(d, {});
    for (const p of L.lights.slice(1)) expect(p.jump).toBeCloseTo(40, 6);
    expect(L.lights.every((p, i) => i === 0 || p.linked)).toBe(true);
    const last = d.lights[d.lights.length - 1].id;
    expect(layoutSkadis({ ...d, order: [last] }, {}).lights[0].id).toBe(last);
    const four = layoutSkadis({ ...d, outputs: 4 }, {});
    expect(four.outputs).toEqual([49, 49, 49, 49]);
    expect(four.lights.map((p) => p.output)).toEqual([...four.lights.map((p) => p.output)].sort());
    expect(splitOutputs([4, 4, 4], 2)).toHaveLength(3);
    expect(cellGrid(2, 40)).toEqual([[-20, -20], [20, -20], [20, 20], [-20, 20]]);
  });

  it('splits bars to the bed with two slots or more in each length', () => {
    const { bed } = skDims({ printer: 'a1-mini' });
    for (let n = 2; n <= 40; n++)
      for (const dir of ['h', 'v', 'u', 'd'] as const) {
        const c = barChunks(n, dir, bed);
        expect(c.reduce((a, b) => a + b, 0)).toBe(n);
        expect(Math.min(...c)).toBeGreaterThanOrEqual(2);
      }
  });

  it('separates convex outlines', () => {
    const sq = (x: number): Vec2[] => [[x, 0], [x + 10, 0], [x + 10, 10], [x, 10]];
    expect(overlap(sq(0), sq(9))).toBe(true);
    expect(overlap(sq(0), sq(10))).toBe(false);
  });
});

describe('M8 drawing and editing', () => {
  it('fills a drawn shape, laying boards when there are none', () => {
    const outer: Vec2[] = [[-280, 0], [280, 0], [280, 560], [-280, 560]];
    const hole: Vec2[] = [[-80, 200], [-80, 360], [80, 360], [80, 200]];
    const d = fromRegions([{ id: 'r', outer, holes: [hole], plane: planeXZ(0) }], emptyDesign(), {});
    expect(d.boards).toEqual([{ id: 'B1', x: -280, y: 0, w: 560 }]);
    const L = layoutSkadis(d, {});
    expect(L.lights.length).toBeGreaterThan(30);
    for (const p of L.lights) expect(Math.abs(p.center[0]) < 80 && p.center[1] > 200 && p.center[1] < 360).toBe(false);
  });

  it('turns drawn lines into bars on slots', () => {
    const d = fromPaths([{ id: 'p', pts: [[0, 0, 100], [200, 0, 300], [500, 0, 300]], closed: false, plane: planeXZ(0) } as never], emptyDesign(), {});
    expect(d.lights.map((l) => l.kind === 'bar' && l.dir)).toEqual(['u', 'h']);
    expect(layoutSkadis(d, {}).lights.every((p) => !p.problem)).toBe(true);
  });

  it('covers a wide wall, survives junk, and removes cleanly', () => {
    expect(coverBoards([0, 0], [1500, 1000])).toHaveLength(4);
    expect(parseDesign('{"boards":[{"id":"B1","x":0,"y":0,"w":99}],"lights":[{}]}')).toEqual(emptyDesign());
    expect(parseDesign('nope')).toEqual(emptyDesign());
    for (const p of skadisWallCore.presets) expect(parseDesign(JSON.stringify(p.make()))).toEqual(p.make());
    const d = { ...preset('mixed'), order: ['L1', 'L2'] };
    expect(dropLights(d, (l) => l.id === 'L1').order).toEqual(['L2']);
    expect(skadisWallCore.remove!(d, { kind: 'board', id: 'B1' }).lights).toHaveLength(0);
    // Adding on top of a full board changes nothing.
    const full = preset('pucks');
    expect(addLights(full, [{ kind: 'puck', shape: 'round', board: 'B1', c: 1, r: 1 }], {}).lights).toHaveLength(196);
  });
});

describe('M8 build', () => {
  const kinds: [string, NewLight][] = [
    ...(['round', 'hex', 'square'] as const).map((shape) => [`puck ${shape}`, { kind: 'puck', shape, c: 11, r: 11 } as never] as [string, NewLight]),
    ...([80, 120, 160] as const).map((size) => [`tile ${size}`, { kind: 'tile', size, c: 12, r: 12 } as never] as [string, NewLight]),
    ...(['h', 'v', 'u', 'd'] as const).map((dir) => [`bar ${dir}`, { kind: 'bar', dir, n: 3, c: 11, r: 11 } as never] as [string, NewLight]),
    ...([80, 120] as const).flatMap((size) => (['halo', 'burst'] as const).map((kind) => [`${kind} ${size}`, { kind, size, c: 12, r: 12 } as never] as [string, NewLight])),
  ];
  const variants: Params[] = [{}, { pixel: 'pcb-9-ws2812b', pitch: '20' }, { fit: 0.8, pitch: '20' }, { fit: 0.1 }];

  it.each(kinds)('%s: parts fit together without clashing', (_n, l) => {
    for (const v of variants) {
      inArena(wasm, () => {
        const ctx = makeCtx(wasm);
        const g = new Geo(ctx);
        const p = resolveParams(skadisWall, { ...v, design: JSON.stringify(one(l)) });
        const r = skadisWall.build(ctx, p);
        expect(r.parts.length, JSON.stringify(r.warnings)).toBeGreaterThan(2);
        const placed = r.parts.flatMap((x) => x.instances.map((m) => ({ id: x.id, solid: g.place(x.solid, m) })));
        for (const x of r.parts) expect(x.solid.decompose().length, `${x.id} is one piece`).toBe(1);
        placed.forEach((a, i) =>
          placed.slice(i + 1).forEach((b) => {
            expect(a.solid.intersect(b.solid).volume(), `${a.id} × ${b.id} ${JSON.stringify(v)}`).toBeLessThan(0.05);
          }),
        );
        // Pixels sit within the diffuser face.
        const caps = placed.filter((x) => x.id.endsWith('-cap')).map((x) => x.solid.boundingBox());
        for (const px of r.pixels) expect(caps.some((b) => px.pos[0] > b.min[0] && px.pos[0] < b.max[0] && px.pos[2] > b.min[2] && px.pos[2] < b.max[2])).toBe(true);
      });
    }
  });
});
