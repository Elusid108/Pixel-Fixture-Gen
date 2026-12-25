import { useMemo, useState } from 'react';
import { bskrfix, newUid } from '../export/pixelmap/bskr';
import { mapPixels, toGrid } from '../export/pixelmap/map';
import { wledLedmap } from '../export/pixelmap/wled';
import { xlightsModel } from '../export/pixelmap/xlights';
import { build3mf } from '../export/threemf';
import { getFixture } from '../fixtures/registry';
import { scheduleCsv } from '../schedule/csv';
import { usePlates } from './PartsPanel';
import type { BuildResult } from '../build/runBuild';
import { designOf, useBench } from '../workbench/store';
import { load, save, useStore } from './store';

function download(data: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// Accents come off first, so SKÅDIS reads "skadis".
const slug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

const BSKR_KEY = 'pfg.bskr';

/** Pixel maps for show software, in the same data order as the schedule. */
function ShowFiles({ result, title, base }: { result: BuildResult; title: string; base: string }) {
  const bench = useStore((s) => s.mode === 'workbench');
  const design = useBench(designOf) as { name?: string } | undefined;
  const name = (bench && design?.name) || title;
  const file = bench && design?.name ? `${base}-${slug(design.name)}` : base;
  const [note, setNote] = useState<string | null>(null);
  const px = useMemo(() => mapPixels(result.pixels, result.report.rows), [result]);
  const grid = useMemo(() => {
    try {
      return toGrid(px);
    } catch {
      return null;
    }
  }, [px]);
  const outputs = Math.max(...px.map((p) => p.output)) + 1;
  const rgbw = px.some((p) => p.type.chPerPx === 4);
  const mixed = rgbw && px.some((p) => p.type.chPerPx === 3);

  const bskr = async () => {
    // The same design keeps its id and moves up a revision, so BSKR updates it instead of adding another.
    const known = load<Record<string, { uid: string; rev: number }>>(BSKR_KEY, {});
    const key = `${result.fixtureId}/${name}`;
    const id = { uid: known[key]?.uid ?? newUid(), rev: (known[key]?.rev ?? 0) + 1 };
    try {
      const bytes = await bskrfix(px, { name, ...id });
      save(BSKR_KEY, { ...known, [key]: id });
      download(bytes as BlobPart, `${file}.bskrfix`, 'application/zip');
      setNote(`Saved as revision ${id.rev}. Importing it again updates the same BSKR fixture while you keep the name "${name}".`);
    } catch (e) {
      setNote((e as Error).message);
    }
  };
  return (
    <section>
      <h4>Show files</h4>
      <p>
        {px.length} pixels in data order{outputs > 1 ? `, on ${outputs} outputs` : ''}. BSKR gets true positions with one cell per light. WLED and xLights get a{' '}
        {grid ? `${grid.width} × ${grid.height} grid` : 'grid'}.
      </p>
      <div className="buttons">
        <button className="primary" onClick={bskr}>
          BSKR fixture
        </button>
        <button disabled={!grid} onClick={() => grid && download(wledLedmap(grid, name), 'ledmap.json', 'application/json')}>
          WLED ledmap
        </button>
        <button disabled={!grid || mixed} onClick={() => grid && download(xlightsModel(grid, name, rgbw), `${file}.xmodel`, 'application/xml')}>
          xLights model
        </button>
      </div>
      {note && <p role="status">{note}</p>}
      {grid && grid.moved > 0 && (
        <p className="dim">
          {grid.moved} of {px.length} pixels sit off the grid, so they take the nearest cell, up to {grid.worst.toFixed(0)} mm away. BSKR keeps their exact positions.
        </p>
      )}
      {!grid && <p className="dim">These pixels overlap too much from the front to lay out as a grid.</p>}
      {mixed && <p className="dim">An xLights model has one pixel type, so a mix of RGB and RGBW pixels can't export as one.</p>}
      <p className="dim">In WLED, set the LED outputs to these pixel counts in order, turn on 2D, then upload ledmap.json in the file editor at /edit.</p>
    </section>
  );
}

export function ExportPanel() {
  const result = useStore((s) => s.result);
  const { printer, plates } = usePlates();
  const [busy, setBusy] = useState<string | null>(null);
  if (!result) return null;
  const def = getFixture(result.fixtureId);
  const base = `${def.code}-${slug(def.name)}`;
  const title = `${def.code} ${def.name}`;

  const run = async (label: string, fn: () => Promise<void> | void) => {
    setBusy(label);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  };
  const threeMf = (mode: 'plates' | 'assembly', plateIndex?: number) =>
    run(`${mode}${plateIndex ?? ''}`, async () => {
      const meta: Record<string, string> = { Printer: printer.name };
      if (result.params.fit !== undefined) meta.FitGap = `${Number(result.params.fit).toFixed(2)} mm`;
      if (result.params.seat !== undefined) meta.PixelSeatClearance = `${Number(result.params.seat).toFixed(2)} mm`;
      const bytes = await build3mf({ title, parts: result.parts, mode, plates, plateIndex, printer, meta });
      const suffix = mode === 'assembly' ? 'assembly' : plateIndex === undefined ? `${plates.length}-plates` : `plate-${plateIndex + 1}`;
      download(bytes, `${base}-${suffix}.3mf`, 'model/3mf');
    });

  return (
    <div className="export">
      <section>
        <h4>Print files · 3MF</h4>
        <p>
          Named parts with body / diffuser / baffle material slots, laid out for a {printer.name}. Map the slots to filaments in your
          slicer.
          {result.params.fit !== undefined && (
            <>
              {' '}
              Joints are modelled with a <b>{Number(result.params.fit).toFixed(2)} mm</b> fit gap and pixels with{' '}
              <b>{Number(result.params.seat).toFixed(2)} mm</b> seat clearance; both are recorded in the file.
            </>
          )}
        </p>
        <div className="buttons">
          <button className="primary" disabled={!!busy || result.errors.length > 0} onClick={() => threeMf('plates')}>
            {busy === 'plates' ? 'Writing…' : `All ${plates.length} plate${plates.length === 1 ? '' : 's'}`}
          </button>
          {plates.length > 1 &&
            plates.map((_, i) => (
              <button key={i} disabled={!!busy} onClick={() => threeMf('plates', i)}>
                Plate {i + 1}
              </button>
            ))}
          <button disabled={!!busy} onClick={() => threeMf('assembly')} title="One multi-part object in the assembled pose, for checking fit">
            Assembly (multi-part)
          </button>
        </div>
      </section>
      <section>
        <h4>Paperwork</h4>
        <p>The instrument schedule with patch, power roll-up, checks and hardware, as CSV (opens in Lightwright or any spreadsheet).</p>
        <div className="buttons">
          <button disabled={!result.report.rows.length} onClick={() => download(scheduleCsv(result.report, title), `${base}-schedule.csv`, 'text/csv')}>
            Instrument schedule CSV
          </button>
          <button
            disabled={!result.pixels.length}
            onClick={() => {
              const lines = ['index,unit,x_mm,y_mm,z_mm'];
              result.pixels.forEach((p, i) => lines.push([i + 1, p.unit, ...p.pos.map((v) => v.toFixed(2))].join(',')));
              download(lines.join('\r\n'), `${base}-pixelmap.csv`, 'text/csv');
            }}
          >
            Pixel map CSV (x, y, z)
          </button>
        </div>
      </section>
      {result.pixels.length > 0 && <ShowFiles result={result} title={title} base={base} />}
    </div>
  );
}
