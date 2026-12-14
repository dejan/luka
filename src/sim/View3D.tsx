/** The 3D view of the virtual Arduino: a React wrapper around the three.js scene. */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { afterPaint, Loading } from '@/components/Loading';
import type { Board2DHandle, Tool } from './Board2D';
import type { SimBoard, SimSnapshot } from './board';
import type { Circuit } from './circuit';
import { SimScene } from './scene3d';

type Props = {
  board: SimBoard;
  snap: SimSnapshot;
  circuit: Circuit;
  tool: Tool;
  selected: string | null;
  dark: boolean;
  onChange: (c: Circuit) => void;
  onSelect: (id: string | null) => void;
  onHover: (ref: string | null) => void;
  onPending: (pending: boolean) => void;
};

const View3D = forwardRef<Board2DHandle, Props>(function View3D(
  { board, snap, circuit, tool, selected, dark, onChange, onSelect, onHover, onPending },
  ref,
) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<SimScene | null>(null);
  // The scene keeps these callbacks; always call the latest ones.
  const latest = useRef({ onChange, onSelect, onHover, onPending });
  latest.current = { onChange, onSelect, onHover, onPending };
  // What the scene should show: a scene made after a wait catches up from this.
  const shown = useRef({ circuit, dark, snap, tool, selected });
  shown.current = { circuit, dark, snap, tool, selected };
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let s: SimScene | null = null;
    let gone = false;
    setReady(false);
    // Paint "Loading 3D" first: building the scene and its shaders takes a moment.
    afterPaint().then(() => {
      if (gone || !host.current) return;
      s = new SimScene(host.current, {
        onPress: (id, down) => board.setPressed(id, down),
        onTurn: (id, value) => board.setValue(id, value),
        getValue: (id) => board.getValue(id),
        onChange: (c) => latest.current.onChange(c),
        onSelect: (id) => latest.current.onSelect(id),
        onHover: (end) => latest.current.onHover(end),
        onPending: (p) => latest.current.onPending(p),
      });
      s.setMode('edit');
      const now = shown.current;
      s.setDark(now.dark);
      s.setTool(now.tool);
      s.setSelected(now.selected);
      s.update(now.snap);
      s.setCircuit(now.circuit);
      scene.current = s;
      s.ready.then(() => !gone && setReady(true));
    });
    return () => {
      gone = true;
      s?.dispose();
      scene.current = null;
    };
  }, [board]);

  useImperativeHandle(ref, () => ({
    fit: () => scene.current?.resetView(),
    cancelPending: () => scene.current?.cancelPending(),
  }));

  useEffect(() => scene.current?.setCircuit(circuit), [circuit, board]);
  useEffect(() => scene.current?.setDark(dark), [dark, board]);
  useEffect(() => scene.current?.update(snap), [snap, board]);
  useEffect(() => scene.current?.setTool(tool), [tool, board]);
  useEffect(() => scene.current?.setSelected(selected), [selected, board]);

  return (
    <>
      <div ref={host} className="absolute inset-0" data-testid="sim-3d" />
      {!ready && <Loading label="Loading 3D…" className="bg-canvas" />}
    </>
  );
});

export default View3D;
