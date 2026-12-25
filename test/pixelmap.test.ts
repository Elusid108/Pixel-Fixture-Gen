import JSZip from 'jszip';
import { beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import type { ManifoldToplevel } from 'manifold-3d';
import { runBuild } from '../src/build/runBuild';
import { bskrFixture, bskrfix, newUid } from '../src/export/pixelmap/bskr';
import { facing, mapPixels, toGrid } from '../src/export/pixelmap/map';
import { wledLedmap } from '../src/export/pixelmap/wled';
import { xlightsModel } from '../src/export/pixelmap/xlights';
import { FIXTURES } from '../src/fixtures/registry';
import { loadManifold } from '../src/geom/manifold';
import { skadisWallCore } from '../src/modules/skadis-wall/system';
import { layoutSkadis } from '../src/modules/skadis-wall/layout';

let wasm: ManifoldToplevel;
beforeAll(async () => {
  wasm = await loadManifold();
});
const wall = (id: string, extra = {}) => {
  const design = { ...skadisWallCore.presets.find((p) => p.id === id)!.make(), ...extra };
  const r = runBuild(wasm, 'skadis-wall', skadisWallCore.buildParams(design, {}, 'a1-mini'));
  return { design, r, px: mapPixels(r.pixels, r.report.rows) };
};
const META = { name: 'Wall', uid: '0123456789abcdef', rev: 3 };

describe('pixel maps', () => {
  it('sees a wall from the front, x right and y up, in data order', () => {
    const { design, px, r } = wall('tiles');
    expect(facing(r.pixels)).toEqual([0, -1, 0]);
    const flat = layoutSkadis(design, {}).lights.flatMap((p) => p.px);
    expect(px).toHaveLength(392);
    px.forEach((p, i) => {
      expect(p.x - px[0].x).toBeCloseTo(flat[i][0] - flat[0][0], 6);
      expect(p.y - px[0].y).toBeCloseTo(flat[i][1] - flat[0][1], 6);
    });
  });

  it('lays a tile wall on an exact grid', () => {
    const { px } = wall('tiles');
    const g = toGrid(px);
    expect([g.width, g.height, g.moved]).toEqual([28, 14, 0]);
    expect(g.pitch).toBeCloseTo(40, 6);
    // Data starts bottom left: the first pixel is on the last row.
    expect(g.cells[13 * 28]).toBe(0);
    expect([...g.cells].sort((a, b) => a - b)).toEqual(px.map((_, i) => i));
  });

  it('gives every catalogue pixel its own cell, or says it cannot', () => {
    for (const f of FIXTURES) {
      const r = runBuild(wasm, f.id);
      if (!r.pixels.length) continue;
      const px = mapPixels(r.pixels, r.report.rows);
      expect(px.map((p) => p.type.id).filter((id) => !r.report.rows.some((x) => x.pixelId === id))).toEqual([]);
      let g;
      try {
        g = toGrid(px);
      } catch (e) {
        expect((e as Error).message).toMatch(/on top of each other/);
        continue;
      }
      expect(g.cells.filter((c) => c >= 0).sort((a, b) => a - b), f.id).toEqual(px.map((_, i) => i));
    }
  });
});

describe('BSKR package', () => {
  it('writes strands by output, cells by light and metres from the centre', () => {
    const { px, r } = wall('mixed', { outputs: 3 });
    const f = bskrFixture(px, META);
    expect(f.outputs).toBe(3);
    const pixels = f.layout.strands.flatMap((s) => s.pixels);
    expect(pixels.map((p) => p[0])).toEqual(px.map((_, i) => i + 1));
    pixels.forEach((p, i) => {
      expect(p[1]).toBeCloseTo(px[i].x / 1000, 4);
      expect(p[2]).toBeCloseTo(px[i].y / 1000, 4);
    });
    const outs = f.layout.strands.map((s) => ('out' in s ? s.out! : 0));
    expect(outs).toEqual([...outs].sort());
    expect(f.layout.groups.map((g) => g.name)).toEqual([...new Set(r.pixels.map((p) => p.unit))]);
    const ids = [...pixels.map((p) => p[0]), ...f.layout.strands.map((s) => Number(s.id.slice(1))), ...f.layout.groups.map((g) => Number(g.id.slice(1)))];
    expect(new Set(ids).size).toBe(ids.length);
    // Each light keeps the pixel type it was built with.
    expect(f.layout.strands.some((s) => 'package' in s && s.package === 'b-ws2812b-60')).toBe(true);
    expect(f.layout.strands.some((s) => 'package' in s && s.package === 'b-ws2811-bullet')).toBe(true);
  });

  it('is a stored ZIP with a manifest', async () => {
    const { px } = wall('pucks');
    const bytes = await bskrfix(px, META);
    const zip = await JSZip.loadAsync(bytes);
    expect(Object.keys(zip.files)).toEqual(['manifest.json', 'fixture.json']);
    // Local header: compression method 0.
    expect(bytes[8] | (bytes[9] << 8)).toBe(0);
    const man = JSON.parse(await zip.file('manifest.json')!.async('string'));
    expect(man).toMatchObject({ kind: 'bskr-fixture', version: 1, uid: META.uid, rev: 3, pixels: 196, fixtureKind: 'pixel' });
    expect(newUid()).toMatch(/^[0-9a-f]{16}$/);
    expect(() => bskrFixture([], META)).toThrow(/no pixels/);
  });

  // Set BSKR_OUT to a folder to keep sample packages for trying in BSKR itself.
  it.runIf(process.env.BSKR_OUT)('writes sample packages', async () => {
    const dir = process.env.BSKR_OUT!;
    mkdirSync(dir, { recursive: true });
    for (const [id, extra] of [['tiles', {}], ['mixed', { outputs: 3 }], ['chevrons', {}], ['pucks', { outputs: 4 }]] as const) {
      const { px } = wall(id, extra);
      writeFileSync(`${dir}/${id}.bskrfix`, await bskrfix(px, { ...META, name: id }));
      writeFileSync(`${dir}/${id}.json`, JSON.stringify(px.map((p) => [p.x / 1000, p.y / 1000, p.z / 1000, p.output, p.unit])));
    }
  });
});

describe('WLED and xLights', () => {
  it('round-trips the grid', () => {
    const { px } = wall('mixed');
    const g = toGrid(px);
    const map = JSON.parse(wledLedmap(g, 'Mixed "wall"'));
    expect(map.width * map.height).toBe(map.map.length);
    expect(map.map).toEqual(g.cells);
    const xml = xlightsModel(g, 'Mixed & wall');
    expect(xml).toContain(`parm1="${g.width}" parm2="${g.height}"`);
    expect(xml).toContain('name="Mixed  wall"');
    const rows = /CustomModel="([^"]*)"/.exec(xml)![1].split(';').map((r) => r.split(','));
    expect(rows).toHaveLength(g.height);
    expect(rows.flat().map((c) => (c ? Number(c) - 1 : -1))).toEqual(g.cells);
  });
});
