import type { ReactNode } from 'react';
import { BOARD_WIDTHS } from '../../../skadis/board';
import { Cards } from '../../shared/ui';
import { DIR_LABEL, FEATURE_SIZES, SK_DIRS, SK_SHAPES, TILE_SIZES } from '../model';
import type { FillKind } from '../system';
import { isPlaceTool, useBrush, useSk, useSkParams, type Brush } from './useSk';

export function Pick<T extends string | number>({ label, value, options, onPick }: { label: string; value: T; options: readonly { value: T; label: string }[]; onPick: (v: T) => void }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onPick(options.find((o) => String(o.value) === e.target.value)!.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
export const mmOptions = <T extends number>(list: readonly T[]) => list.map((value) => ({ value, label: `${value} mm` }));
export const shapeOptions = SK_SHAPES.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }));
export const dirOptions = SK_DIRS.map((value) => ({ value, label: DIR_LABEL[value] }));
export const slotOptions = Array.from({ length: 27 }, (_, i) => ({ value: i + 2, label: `${i + 2} slots` }));

/** Settings for the light the active tool places. */
function BrushFields({ tool }: { tool: string }) {
  const b = useBrush();
  const set = (p: Partial<Brush>) => useBrush.setState(p);
  if (!isPlaceTool(tool)) return null;
  const fields: Record<string, ReactNode> = {
    puck: <Pick label="Shape" value={b.shape} options={shapeOptions} onPick={(shape) => set({ shape })} />,
    tile: <Pick label="Size" value={b.tile} options={mmOptions(TILE_SIZES)} onPick={(tile) => set({ tile })} />,
    bar: (
      <>
        <Pick label="Direction" value={b.dir} options={dirOptions} onPick={(dir) => set({ dir })} />
        <Pick label="Length" value={b.n} options={slotOptions} onPick={(n) => set({ n })} />
      </>
    ),
    halo: <Pick label="Size" value={b.halo} options={mmOptions(FEATURE_SIZES)} onPick={(halo) => set({ halo })} />,
    burst: <Pick label="Size" value={b.burst} options={mmOptions(FEATURE_SIZES)} onPick={(burst) => set({ burst })} />,
  };
  return <fieldset>{fields[tool]}</fieldset>;
}

export const FILLS: { kind: FillKind; label: string }[] = [
  { kind: 'puck', label: 'Pucks' },
  { kind: 'tile80', label: '80 tiles' },
  { kind: 'tile120', label: '120 tiles' },
  { kind: 'tile160', label: '160 tiles' },
];

export function SkPalette() {
  const a = useSk.getState;
  const tool = useSk((s) => s.tool);
  const boards = useSk((s) => s.design.boards.length);
  const lights = useSk((s) => s.design.lights.length);
  const params = useSkParams();
  return (
    <>
      <section>
        <h3>Boards</h3>
        <div className="buttons">
          {BOARD_WIDTHS.map((w) => (
            <button key={w} onClick={() => a().addBoard(w, 'right')} title="Added to the right of the last board">
              + {w / 10} × 56
            </button>
          ))}
          <button disabled={!boards} onClick={() => a().addBoard(560, 'above')}>
            + 56 × 56 above
          </button>
        </div>
      </section>
      <section>
        <h3>Lights</h3>
        <Cards
          cards={[
            { tool: 'select', code: 'SEL', name: 'Select & move', key: 'v', tag: 'Click a light, then drag its dot to another slot. Drag a yellow corner to move a board.' },
            { tool: 'puck', code: 'PUK', name: 'Puck', key: 'u', tag: 'One pixel on one slot. 40 mm.' },
            { tool: 'tile', code: 'TIL', name: 'Tile', key: 't', tag: 'Square tiles that butt together into one display.' },
            { tool: 'bar', code: 'BAR', name: 'Bar', key: 'b', tag: 'LED strip along the slots: across, up or diagonal.' },
            { tool: 'halo', code: 'HAL', name: 'Halo', key: 'h', tag: 'Round, with a 24-pixel ring.' },
            { tool: 'burst', code: 'BST', name: 'Starburst', key: 'n', tag: 'Twelve-point star with ray baffles.' },
            { tool: 'order', code: 'ORD', name: 'Wire by hand', key: 'o', tag: 'Click lights in data order. The rest follow in a serpentine.' },
          ]}
        />
        <BrushFields tool={tool} />
      </section>
      <section>
        <h3>Fill free slots</h3>
        <div className="buttons">
          {FILLS.map((f) => (
            <button key={f.kind} disabled={!boards} onClick={() => a().fill(f.kind, params)}>
              {f.label}
            </button>
          ))}
          <button disabled={!lights} onClick={() => a().clearLights()}>
            Remove all lights
          </button>
        </div>
        <p className="dim">Or draw a shape to fill it, or lines to make bars. Not affiliated with IKEA. Board sizes are community measurements, so print the T2 coupon before a wall.</p>
      </section>
    </>
  );
}
