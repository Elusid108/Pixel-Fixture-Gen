import { BOARD_WIDTHS } from '../../../skadis/board';
import { getPixel } from '../../../pixels/library';
import { plural } from '../../shared/layout';
import { NameInput, NumInput, ParamGroups, Stat } from '../../shared/ui';
import { OUTPUT_PX, type SkLayout } from '../layout';
import { FEATURE_SIZES, KIND_LABEL, MAX_OUTPUTS, SK_START_LABEL, SK_STARTS, TILE_SIZES, type SkLight } from '../model';
import { SK_PARAMS } from '../params';
import { dirOptions, FILLS, mmOptions, Pick, shapeOptions, slotOptions } from './Palette';
import { useSk, useSkLayout, useSkParams } from './useSk';

const startOptions = SK_STARTS.map((value) => ({ value, label: SK_START_LABEL[value] }));

function DesignPanel({ layout }: { layout: SkLayout }) {
  const design = useSk((s) => s.design);
  const values = useSkParams();
  const a = useSk.getState;
  const good = layout.lights.filter((p) => !p.problem);
  const bad = layout.lights.length - good.length;
  const watts = good.reduce((s, p) => s + p.px.length * getPixel(p.pixelId).wattsPerPx, 0);
  const leads = good.filter((p) => p.jump > 0 && !p.linked).length;
  const top = Math.max(...layout.outputs);
  return (
    <>
      <header>
        <div className="eyebrow">M8 · SKÅDIS wall</div>
        <NameInput name={design.name} onRename={(n) => a().rename(n)} />
        <p>Every light hooks onto the board's own slots and lifts off without tools. Hang from the bottom row up.</p>
      </header>
      <dl className="stats">
        <Stat k="Boards" v={design.boards.length} />
        <Stat k="Lights" v={`${good.length}${bad ? ` · ${bad} left out` : ''}`} tone={bad ? 'warn' : undefined} />
        <Stat k="Pixels" v={`${layout.px} px · ${Math.round(watts)} W max`} />
        <Stat k="Outputs" v={`${layout.outputs.join(' / ')} px`} tone={top > OUTPUT_PX ? 'warn' : undefined} />
        <Stat k="Leads" v={leads ? plural(leads, 'extension lead') : 'none needed'} />
      </dl>
      <fieldset>
        <legend>Data</legend>
        <Pick label="Data starts" value={design.start} options={startOptions} onPick={(v) => a().setStart(v)} />
        <Pick label="Controller outputs" value={design.outputs} options={Array.from({ length: MAX_OUTPUTS }, (_, i) => ({ value: i + 1, label: String(i + 1) }))} onPick={(v) => a().setOutputs(v)} />
        {design.order.length > 0 && (
          <div className="buttons">
            <button onClick={() => a().clearOrder()}>Forget {plural(design.order.length, 'hand-wired light')}</button>
          </div>
        )}
      </fieldset>
      <ParamGroups specs={SK_PARAMS} values={values} />
    </>
  );
}

function LightFields({ l }: { l: SkLight }) {
  const set = (x: SkLight) => useSk.getState().setLight(x);
  switch (l.kind) {
    case 'puck':
      return <Pick label="Shape" value={l.shape} options={shapeOptions} onPick={(shape) => set({ ...l, shape })} />;
    case 'tile':
      return <Pick label="Size" value={l.size} options={mmOptions(TILE_SIZES)} onPick={(size) => set({ ...l, size })} />;
    case 'bar':
      return (
        <>
          <Pick label="Direction" value={l.dir} options={dirOptions} onPick={(dir) => set({ ...l, dir })} />
          <Pick label="Length" value={l.n} options={l.n > 28 ? [...slotOptions, { value: l.n, label: `${l.n} slots` }] : slotOptions} onPick={(n) => set({ ...l, n })} />
        </>
      );
    default:
      return <Pick label="Size" value={l.size} options={mmOptions(FEATURE_SIZES)} onPick={(size) => set({ ...l, size })} />;
  }
}

function LightPanel({ layout, id }: { layout: SkLayout; id: string }) {
  const p = layout.byId.get(id);
  const hand = useSk((s) => s.design.order.includes(id));
  if (!p) return null;
  const l = p.light;
  return (
    <>
      <header>
        <div className="eyebrow">{KIND_LABEL[l.kind]}</div>
        <h2>{p.problem ? 'Left out' : p.unit}</h2>
        {p.problem && <p className="bad">This one {p.problem}. Move it or change its size.</p>}
      </header>
      <dl className="stats">
        <Stat k="Position" v={`${l.board}, column ${l.c}, row ${l.r}`} />
        <Stat k="Pixels" v={`${p.px.length} · ${getPixel(p.pixelId).name}`} />
        {!p.problem && <Stat k="Output" v={p.output + 1} />}
        {!p.problem && <Stat k="Data in" v={p.jump === 0 ? 'from the controller' : p.linked ? 'from its neighbour' : `${Math.round(p.jump)} mm lead`} />}
        {l.kind === 'bar' && <Stat k="Prints as" v={plural(p.bodies.length, 'length')} />}
      </dl>
      <fieldset>
        <legend>Light</legend>
        <LightFields l={l} />
      </fieldset>
      <div className="buttons">
        {hand && <button onClick={() => useSk.getState().toggleOrder(id)}>Take out of hand wiring</button>}
        <button onClick={() => useSk.getState().removeSelection()}>Remove</button>
      </div>
    </>
  );
}

function BoardPanel({ id }: { id: string }) {
  const b = useSk((s) => s.design.boards.find((x) => x.id === id));
  const n = useSk((s) => s.design.lights.filter((l) => l.board === id).length);
  const params = useSkParams();
  const a = useSk.getState;
  if (!b) return null;
  return (
    <>
      <header>
        <div className="eyebrow">Board</div>
        <h2>{id}</h2>
        <p>{plural(n, 'light')} on this board. They move with it.</p>
      </header>
      <fieldset>
        <legend>Board (mm)</legend>
        <Pick label="Size" value={b.w} options={BOARD_WIDTHS.map((value) => ({ value, label: `${value / 10} × 56 cm` }))} onPick={(w) => a().setBoard(id, { w })} />
        <div className="xyz-row">
          <NumInput label="X" value={b.x} onCommit={(x) => a().setBoard(id, { x })} />
          <NumInput label="Y" value={b.y} onCommit={(y) => a().setBoard(id, { y })} />
        </div>
      </fieldset>
      <fieldset>
        <legend>Fill its free slots</legend>
        <div className="buttons">
          {FILLS.map((f) => (
            <button key={f.kind} onClick={() => a().fill(f.kind, params, id)}>
              {f.label}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="buttons">
        <button disabled={!n} onClick={() => a().clearLights(id)}>
          Remove its lights
        </button>
        <button onClick={() => a().removeSelection()}>Remove board</button>
      </div>
    </>
  );
}

export function SkInspector() {
  const selection = useSk((s) => s.selection);
  const layout = useSkLayout();
  return (
    <aside className="inspector" aria-label="Workbench inspector">
      {selection?.kind === 'light' ? <LightPanel layout={layout} id={selection.id} /> : selection?.kind === 'board' ? <BoardPanel id={selection.id} /> : <DesignPanel layout={layout} />}
      {selection && (
        <button className="ghost" onClick={() => useSk.getState().select(null)}>
          Back to the design
        </button>
      )}
    </aside>
  );
}
