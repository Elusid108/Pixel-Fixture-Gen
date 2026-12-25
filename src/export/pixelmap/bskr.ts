import JSZip from 'jszip';
import type { MapPixel } from './map';

/**
 * BSKR fixture package (.bskrfix): the fixture's pixels in data order and metres, one strand
 * per run of pixels on an output and one cell per schedule unit, so a wall patches as a single
 * fixture whose lights can still be picked one by one.
 */

/** BSKR's built-in pixel types that match ours. Others import without one. */
const PACKAGE: Record<string, string> = {
  'strip-60-ws2812b': 'b-ws2812b-60',
  'node-12-bullet': 'b-ws2811-bullet',
};
const MAX_PIXELS = 65536;
const MAX_CELLS = 2048;
const NODE_RUNS = 24;

export interface BskrMeta {
  name: string;
  /** 16 hex digits, kept for the life of the fixture. */
  uid: string;
  /** Goes up each export, so importing again updates the fixture in place. */
  rev: number;
  description?: string;
  created?: Date;
}

const UNIVERSE = 512;
const m = (mm: number) => Math.round(mm * 10) / 10000;
const clip = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 64) || 'Pixel fixture';

interface Run {
  output: number;
  px: MapPixel[];
  first: number;
}

/** Consecutive pixels on one output that `same` keeps together. */
function runsOf(px: MapPixel[], same: (a: MapPixel, b: MapPixel) => boolean): Run[] {
  const runs: Run[] = [];
  px.forEach((p, i) => {
    const r = runs[runs.length - 1];
    if (r && r.output === p.output && same(r.px[0], p)) r.px.push(p);
    else runs.push({ output: p.output, px: [p], first: i });
  });
  return runs;
}

export function bskrFixture(px: MapPixel[], meta: BskrMeta) {
  if (!px.length) throw new Error('There are no pixels to export.');
  if (px.length > MAX_PIXELS) throw new Error(`BSKR fixtures hold up to ${MAX_PIXELS} pixels; this one has ${px.length}.`);
  let runs = runsOf(px, (a, b) => a.type.id === b.type.id);
  const count = new Map<number, number>();
  for (const r of runs) count.set(r.output, (count.get(r.output) ?? 0) + 1);
  // Many short runs would not fit a node, so only split where the channel count changes.
  if (Math.max(...count.values()) > NODE_RUNS) runs = runsOf(px, (a, b) => a.type.chPerPx === b.type.chPerPx);

  // Pixels are 1…n in data order; strands and cells carry on from there.
  let next = px.length + 1;
  let universe = 0;
  const strands = runs.map((r, k) => {
    const t = r.px[0].type;
    const one = r.px.every((p) => p.type.id === t.id);
    const strand = {
      id: `s${next++}`,
      name: `Output ${r.output + 1}${runs.filter((x) => x.output === r.output).length > 1 ? ` run ${runs.slice(0, k + 1).filter((x) => x.output === r.output).length}` : ''}`,
      proto: 'artnet',
      universe,
      channel: 1,
      order: t.chPerPx === 4 ? 'rgbw' : 'rgb',
      pack: true,
      chip: t.ic.toLowerCase(),
      node: null,
      pixels: r.px.map((p, i) => [r.first + i + 1, m(p.x), m(p.y), m(p.z)]),
      ...(one && PACKAGE[t.id] ? { package: PACKAGE[t.id] } : {}),
      ...(r.output > 0 ? { out: r.output } : {}),
    };
    universe += Math.ceil((r.px.length * t.chPerPx) / UNIVERSE);
    return strand;
  });
  const cells = new Map<string, number[]>();
  px.forEach((p, i) => cells.set(p.unit, [...(cells.get(p.unit) ?? []), i + 1]));
  const groups = cells.size <= MAX_CELLS ? [...cells].map(([name, pixels]) => ({ id: `g${next++}`, name: clip(name), parent: null, pixels })) : [];
  const outputs = Math.max(...px.map((p) => p.output)) + 1;
  return {
    id: 'fx1',
    uid: meta.uid,
    name: clip(meta.name),
    rev: meta.rev,
    description: (meta.description ?? '').slice(0, 500),
    manufacturer: 'Pixel Fixture Gen',
    layout: { strands, groups },
    types: [],
    ...(outputs > 1 ? { outputs } : {}),
  };
}

export async function bskrfix(px: MapPixel[], meta: BskrMeta): Promise<Uint8Array> {
  const fixture = bskrFixture(px, meta);
  const manifest = {
    kind: 'bskr-fixture',
    version: 1,
    app: 'Pixel Fixture Gen',
    created: (meta.created ?? new Date()).toISOString(),
    uid: fixture.uid,
    name: fixture.name,
    manufacturer: fixture.manufacturer,
    rev: fixture.rev,
    fixtureKind: 'pixel',
    pixels: px.length,
    modes: [],
    files: ['manifest.json', 'fixture.json'],
  };
  const zip = new JSZip();
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('fixture.json', JSON.stringify({ version: 3, kind: 'fixture', fixture, packages: [] }));
  // BSKR reads stored entries only.
  return zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
}

export const newUid = (): string => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
