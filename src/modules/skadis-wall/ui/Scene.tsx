import { Html, Line } from '@react-three/drei';
import type { ThreeEvent } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { InstancedMesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, Plane, Vector3 } from 'three';
import type { Vec2 } from '../../../sketch/types';
import { BOARD_H, gridPos, slotsOf } from '../../../skadis/board';
import type { Vec3 } from '../../../types';
import { BENCH_COLORS as COLORS, pickMat, toLocal, toWorld } from '../../../ui/bench/util';
import type { SceneProps } from '../../../workbench/ui';
import { Handle, rayFor } from '../../shared/Handle';
import { layoutSkadis, overlap, placeLight, type SkLayout } from '../layout';
import type { SkBoard, SkLight } from '../model';
import { WALL_PLANE } from '../system';
import { brushLight, isPlaceTool, lightMovedTo, lightUnder, slotAt, snapBoard, useBrush, useSk, useSkLayout, useSkParams } from './useSk';

/** Wall point (x right, y up, out from the board) in the bench world. */
const at = (p: Vec2, out = 0): Vec3 => [p[0], -out, p[1]];
const world = (p: Vec2, out = 0) => toWorld(at(p, out));
const segs = (loops: Vec2[][], out: number) => loops.flatMap((l) => l.flatMap((p, k) => [world(p, out), world(l[(k + 1) % l.length], out)]));

/** Where a pointer ray meets the wall, `out` mm in front of the board. */
function onWall(e: ThreeEvent<PointerEvent | MouseEvent>, out: number): Vec2 | null {
  const hit = e.ray.intersectPlane(new Plane(new Vector3(0, 0, 1), -out), new Vector3());
  if (!hit) return null;
  const p = toLocal(hit);
  return [p[0], p[2]];
}

const slotMat = new MeshBasicMaterial({ color: '#15151c' });
const boardMat = new MeshStandardMaterial({ color: '#b9bac4', roughness: 0.85 });

function Boards({ boards, layout }: { boards: SkBoard[]; layout: SkLayout }) {
  const d = layout.dims.board;
  const slots = useMemo(() => boards.flatMap((b) => slotsOf(b.w, d).map(([c, r]) => { const [x, y] = gridPos(c, r, d); return [b.x + x, b.y + y] as Vec2; })), [boards, d]);
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const o = new Object3D();
    slots.forEach((p, i) => {
      o.position.copy(world(p, 0.1));
      o.updateMatrix();
      ref.current?.setMatrixAt(i, o.matrix);
    });
    if (ref.current) ref.current.instanceMatrix.needsUpdate = true;
  }, [slots]);
  return (
    <>
      {boards.map((b) => (
        <mesh key={b.id} position={world([b.x + b.w / 2, b.y + BOARD_H / 2], -d.thick / 2)} material={boardMat} raycast={() => null} receiveShadow>
          <boxGeometry args={[b.w - 1, BOARD_H - 1, d.thick]} />
        </mesh>
      ))}
      <instancedMesh key={slots.length} ref={ref} args={[undefined, slotMat, Math.max(1, slots.length)]} raycast={() => null} frustumCulled={false}>
        <planeGeometry args={[d.slotW, d.slotH]} />
      </instancedMesh>
    </>
  );
}

function Chain({ layout, out }: { layout: SkLayout; out: number }) {
  const lights = layout.lights.filter((p) => !p.problem);
  const runs = useMemo(() => {
    const near: Vector3[] = [];
    const leads: Vector3[] = [];
    lights.forEach((p, i) => {
      const prev = lights[i - 1];
      if (prev && prev.output === p.output) (p.linked ? near : leads).push(world(prev.center, out), world(p.center, out));
    });
    return { near, leads };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, out]);
  const first = lights.filter((p, i) => i === 0 || lights[i - 1].output !== p.output);
  return (
    <>
      {runs.near.length > 0 && <Line points={runs.near} segments color={COLORS.chainA} lineWidth={2.2} />}
      {runs.leads.length > 0 && <Line points={runs.leads} segments color={COLORS.darkRun} lineWidth={2} dashed dashSize={8} gapSize={6} />}
      {first.map((p) => (
        <Html key={p.id} position={world(p.center, out + 8)} center pointerEvents="none" zIndexRange={[20, 0]} className="wb-tag ctl">
          OUT {p.output + 1} · {p.unit}
        </Html>
      ))}
    </>
  );
}

/** Boards with their slots, light outlines, the light about to be placed, and the data path. */
export function SkScene({ ghost, passive }: SceneProps) {
  const design = useSk((s) => s.design);
  const drag = useSk((s) => s.drag);
  const tool = useSk((s) => s.tool);
  const selection = useSk((s) => s.selection);
  const showChain = useSk((s) => s.showChain);
  const showLabels = useSk((s) => s.showLabels);
  const params = useSkParams();
  const base = useSkLayout();
  const brush = useBrush();
  const [hover, setHover] = useState<{ slot: ReturnType<typeof slotAt>; light: string | null }>({ slot: null, light: null });
  const d = base.dims;
  const out = d.zRim + d.diffuser + 1;
  const placing = isPlaceTool(tool) && !passive;
  useEffect(() => () => void (document.body.style.cursor = ''), []);

  // The design as it would be if the thing being dragged were let go now.
  const live = useMemo(() => {
    if (!drag) return design;
    const [kind, id] = drag.id.split(':');
    const p: Vec2 = [drag.pos[0], drag.pos[2]];
    if (kind === 'skl') return { ...design, lights: design.lights.map((l) => (l.id === id ? lightMovedTo(l, design.boards, p, d) : l)) };
    if (kind === 'skb') {
      const [x, y] = snapBoard(design.boards, id, p[0], p[1]);
      return { ...design, boards: design.boards.map((b) => (b.id === id ? { ...b, x, y } : b)) };
    }
    return design;
  }, [design, drag, d]);
  const L = useMemo(() => (live === design ? base : layoutSkadis(live, params)), [live, design, base, params]);

  const next = useMemo(() => {
    if (!placing || !hover.slot) return null;
    const light = brushLight(tool, brush, hover.slot);
    const board = design.boards.find((b) => b.id === light.board);
    if (!board) return null;
    const p = placeLight({ ...light, id: 'new' } as SkLight, board, d);
    const ok = !p.problem && !base.lights.some((q) => !q.problem && q.shapes.some((s) => p.shapes.some((t) => overlap(s, t))));
    return { light, p, ok };
  }, [placing, hover.slot, tool, brush, design.boards, base, d]);

  const track = (e: ThreeEvent<PointerEvent>) => {
    const front = onWall(e, out);
    const back = onWall(e, 0);
    const light = (front && lightUnder(base, front)?.id) ?? null;
    const slot = placing && back ? slotAt(design.boards, back, d) : null;
    setHover((h) => (h.light === light && h.slot?.board === slot?.board && h.slot?.c === slot?.c && h.slot?.r === slot?.r ? h : { slot, light }));
    document.body.style.cursor = placing ? 'crosshair' : light ? 'pointer' : '';
  };
  const click = (e: ThreeEvent<MouseEvent>) => {
    // A handle in front took this one.
    if (e.delta > 4 || e.intersections[0]?.eventObject !== e.eventObject) return;
    e.stopPropagation();
    const st = useSk.getState();
    const back = onWall(e, 0);
    const front = onWall(e, out);
    if (isPlaceTool(st.tool)) {
      const slot = back && slotAt(st.design.boards, back, d);
      if (slot) st.place(brushLight(st.tool, useBrush.getState(), slot), params);
      return;
    }
    const light = front && lightUnder(base, front);
    if (st.tool === 'order') {
      if (light) st.toggleOrder(light.id);
      return;
    }
    const board = back && st.design.boards.find((b) => back[0] >= b.x && back[0] <= b.x + b.w && back[1] >= b.y && back[1] <= b.y + BOARD_H);
    st.select(light ? { kind: 'light', id: light.id } : board ? { kind: 'board', id: board.id } : null);
  };

  const good = useMemo(() => segs(L.lights.filter((p) => !p.problem).flatMap((p) => p.outlines), out), [L, out]);
  const bad = useMemo(() => segs(L.lights.filter((p) => p.problem).flatMap((p) => p.outlines), out), [L, out]);
  const sel = selection?.kind === 'light' ? L.byId.get(selection.id) : undefined;
  const selBoard = selection?.kind === 'board' ? live.boards.find((b) => b.id === selection.id) : undefined;
  const mid: Vec2 = [(base.min[0] + base.max[0]) / 2, (base.min[1] + base.max[1]) / 2];
  const pad = 600;
  const heads = new Set(showChain ? L.lights.filter((p) => !p.problem && p.jump === 0).map((p) => p.id) : []);
  const tags = L.lights.filter((p) => p.problem || p.id === sel?.id || p.id === hover.light || tool === 'order' || (showLabels && L.lights.length <= 60 && !heads.has(p.id)));

  return (
    <>
      {/* The shell lights the +Y side; this wall faces the other way. */}
      <directionalLight position={[-300, 500, 700]} intensity={1.6} />
      <Boards boards={live.boards} layout={L} />
      <mesh position={world(mid, out + 0.5)} material={pickMat} raycast={rayFor(passive)} onPointerMove={track} onPointerOut={() => { setHover({ slot: null, light: null }); document.body.style.cursor = ''; }} onClick={click}>
        <planeGeometry args={[base.max[0] - base.min[0] + pad, base.max[1] - base.min[1] + pad]} />
      </mesh>
      {good.length > 0 && <Line points={good} segments color={COLORS.node} lineWidth={1.2} transparent opacity={ghost ? 0.35 : 0.9} />}
      {bad.length > 0 && <Line points={bad} segments color={COLORS.bad} lineWidth={2.2} />}
      {sel && <Line points={segs(sel.outlines, out + 1)} segments color={sel.problem ? COLORS.bad : COLORS.selected} lineWidth={2.8} />}
      {next && <Line points={segs(next.p.outlines, out + 1)} segments color={next.ok ? COLORS.selected : COLORS.bad} lineWidth={2.4} />}
      {showChain && <Chain layout={L} out={out + 2} />}
      {tags.map((p) => {
        const hand = live.order.indexOf(p.id);
        return (
          <Html key={p.id} position={world(p.center, out + 4)} center pointerEvents="none" zIndexRange={[20, 0]} className={`wb-tag${p.id === sel?.id ? ' on' : ''}${tool === 'order' && hand >= 0 ? ' order user' : ''}`}>
            {p.problem ? `${p.name}: ${p.problem}` : tool === 'order' ? p.unit.slice(1).replace(/^0+/, '') : p.unit}
          </Html>
        );
      })}
      {tool === 'select' && sel && (
        <Handle id={`skl:${sel.id}`} pos={at(base.byId.get(sel.id)?.center ?? sel.center, out + 6)} radius={8} selected passive={passive} plane={WALL_PLANE} onMove={(p) => {
          const st = useSk.getState();
          const l = st.design.lights.find((x) => x.id === sel.id);
          if (l) st.setLight(lightMovedTo(l, st.design.boards, [p[0], p[2]], d));
        }} />
      )}
      {selBoard && <Line points={segs([[[selBoard.x, selBoard.y], [selBoard.x + selBoard.w, selBoard.y], [selBoard.x + selBoard.w, selBoard.y + BOARD_H], [selBoard.x, selBoard.y + BOARD_H]]], 2)} segments color={COLORS.selected} lineWidth={3} />}
      {tool === 'select' && design.boards.map((b) => (
        <Handle key={b.id} id={`skb:${b.id}`} pos={at([b.x, b.y], 4)} radius={11} shape="box" color={COLORS.sketch} selected={selBoard?.id === b.id} passive={passive} plane={WALL_PLANE} label={b.id} onMove={(p) => useSk.getState().moveBoard(b.id, [p[0], p[2]])} onClick={() => useSk.getState().select({ kind: 'board', id: b.id })} />
      ))}
    </>
  );
}

/** Pixel glow size follows the light cells, not the wall. */
export const useSkPixelSize = (): number => useSkLayout().dims.pitch * 9;
