/** The 3D view of the virtual Arduino: a React wrapper around the three.js scene. */
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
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

  useEffect(() => {
    if (!host.current) return;
    const s = new SimScene(host.current, {
      onPress: (id, down) => board.setPressed(id, down),
      onTurn: (id, value) => board.setValue(id, value),
      getValue: (id) => board.getValue(id),
      onChange: (c) => latest.current.onChange(c),
      onSelect: (id) => latest.current.onSelect(id),
      onHover: (end) => latest.current.onHover(end),
      onPending: (p) => latest.current.onPending(p),
    });
    s.setMode('edit');
    scene.current = s;
    return () => {
      s.dispose();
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

  return <div ref={host} className="absolute inset-0" data-testid="sim-3d" />;
});

export default View3D;
