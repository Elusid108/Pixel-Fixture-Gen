import { plural } from '../../shared/layout';
import { patchOf, PowerRoll, useBuiltReport } from '../../shared/ui';
import { SK_ID, useSk, useSkLayout } from './useSk';

/** Lights in data order, with their output, patch and the lead into each. */
export function SkData() {
  const layout = useSkLayout();
  const report = useBuiltReport(SK_ID);
  const selection = useSk((s) => s.selection);
  const select = useSk((s) => s.select);
  const lights = layout.lights.filter((p) => !p.problem);
  let first = 1;
  return (
    <div className="schedule">
      <p className="summary">
        <b>{lights.length}</b> lights · <b>{layout.px}</b> px · {plural(layout.outputs.filter((v) => v > 0).length, 'output')} ({layout.outputs.join(' / ')} px)
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th className="num">#</th>
              <th>Unit</th>
              <th>Light</th>
              <th>Position</th>
              <th className="num">Out</th>
              <th className="num">Px</th>
              <th className="num">Index</th>
              <th>Patch (U/Ch)</th>
              <th>Data in</th>
            </tr>
          </thead>
          <tbody>
            {lights.map((p, k) => {
              const from = first;
              first += p.px.length;
              const sel = selection?.kind === 'light' && selection.id === p.id;
              return (
                <tr key={p.id} className={`clickable${sel ? ' selected' : ''}`} onClick={() => select({ kind: 'light', id: p.id })}>
                  <td className="num">{k + 1}</td>
                  <td className="mono strong">{p.unit}</td>
                  <td>{p.name}</td>
                  <td>
                    {p.light.board}, column {p.light.c}, row {p.light.r}
                  </td>
                  <td className="num">{p.output + 1}</td>
                  <td className="num">{p.px.length}</td>
                  <td className="num mono">{`${from}–${first - 1}`}</td>
                  <td className="mono">{patchOf(report, p.unit)}</td>
                  <td className="dim">{p.jump === 0 ? 'controller' : p.linked ? 'neighbour' : `${Math.round(p.jump)} mm lead`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <PowerRoll report={report} />
    </div>
  );
}
