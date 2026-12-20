/**
 * The virtual Arduino from above, in SVG. Put parts in the breadboard, run
 * wires, press buttons (click and hold) and turn knobs (scroll over them).
 * Scroll elsewhere to zoom, drag the empty desk to move around.
 *
 * Everything is drawn inside one group turned a quarter turn (VIEW_TURN in
 * draw.tsx), so the device stands upright in the tall device panel. Pointer
 * positions are read in that group's coordinates, which are the circuit's own;
 * only the visible area (`view`) is in the screen's orientation.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { SimBoard, SimSnapshot } from './board';
import { canPlace, type Circuit, type CircuitPart, type Hole, isDeskPart, parseHole } from './circuit';
import {
  allEnds,
  Breadboard,
  circuitBounds,
  endPos,
  GlowDefs,
  hex,
  type PartState,
  partBounds,
  PartShape,
  type Pt,
  Uno,
  VIEW_TURN,
  viewBox,
  wirePath,
} from './draw';

export type Tool =
  | { kind: 'select' }
  | { kind: 'place'; part: Omit<CircuitPart, 'id'> }
  | { kind: 'wire'; color: number }
  | { kind: 'resistor'; ohms: number };

/** fit shows the whole circuit: the one given, when it has just been set and isn't drawn yet. */
export type Board2DHandle = { fit: (next?: Circuit) => void; cancelPending: () => void };

type Props = {
  board: SimBoard;
  snap: SimSnapshot;
  circuit: Circuit;
  tool: Tool;
  selected: string | null;
  onChange: (c: Circuit) => void;
  onSelect: (id: string | null) => void;
  onHover: (ref: string | null) => void;
  onPending: (pending: boolean) => void;
};

type View = { x: number; y: number; w: number; h: number };
type Drag =
  | { kind: 'pan'; start: Pt; view: View; inv: DOMMatrix }
  | { kind: 'move'; part: CircuitPart; from: Hole | null; fromPt: Pt; moved: CircuitPart | null; pressed: boolean };

const SNAP = 0.2; // how near (cm) the pointer must be to a hole or pin

const canDrop = (circuit: Circuit, part: CircuitPart, ignoreId?: string) =>
  isDeskPart(part.kind) || canPlace(circuit, part, ignoreId);

export const Board2D = forwardRef<Board2DHandle, Props>(function Board2D(
  { board, snap, circuit, tool, selected, onChange, onSelect, onHover, onPending },
  ref,
) {
  const svg = useRef<SVGSVGElement>(null);
  const world = useRef<SVGGElement>(null);
  const [view, setView] = useState<View>(() => viewBox(circuitBounds(circuit)));
  const [pointer, setPointer] = useState<Pt | null>(null);
  const [hoverEnd, setHoverEnd] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const drag = useRef<Drag | null>(null);
  const [, redraw] = useState(0);

  const ends = useMemo(() => allEnds(circuit), [circuit]);

  const fit = useCallback((next?: Circuit) => setView(viewBox(circuitBounds(next ?? circuit))), [circuit]);
  const cancelPending = useCallback(() => {
    setPending(null);
    onPending(false);
  }, [onPending]);
  useImperativeHandle(ref, () => ({ fit, cancelPending }), [fit, cancelPending]);

  // A half-made wire makes no sense once the tool changes.
  useEffect(() => {
    setPending(null);
    onPending(false);
  }, [tool, onPending]);

  /** Screen point → circuit coordinates (cm). */
  const toSvg = (e: { clientX: number; clientY: number }): Pt => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(world.current!.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  };
  /** Screen point → the visible area's coordinates (cm, not turned), for zooming and moving around. */
  const toView = (e: { clientX: number; clientY: number }, inv?: DOMMatrix): Pt => {
    const m = inv ?? svg.current!.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return { x: p.x, y: p.y };
  };

  const nearestEnd = (p: Pt): string | null => {
    let best: string | null = null;
    let bestD = SNAP;
    for (const end of ends) {
      const d = Math.hypot(end.at.x - p.x, end.at.y - p.y);
      if (d < bestD) {
        bestD = d;
        best = end.ref;
      }
    }
    return best;
  };

  /** The part the Place tool would drop at the pointer. */
  const placement = (): CircuitPart | null => {
    if (tool.kind !== 'place' || !pointer) return null;
    const p = tool.part;
    if (isDeskPart(p.kind)) return { ...p, id: 'ghost', pos: { x: pointer.x, z: pointer.y } };
    const hole = hoverEnd ? parseHole(hoverEnd) : null;
    return hole ? { ...p, id: 'ghost', at: hole } : null;
  };

  // ── Zoom with the wheel or trackpad, around the pointer ──────────────
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // Over a knob or sensor, scrolling turns it instead of zooming.
      const id = (e.target as Element).closest('[data-turn]')?.getAttribute('data-turn');
      if (id) {
        board.setValue(id, board.getValue(id) - e.deltaY * 2);
        return;
      }
      const p = toView(e);
      const f = Math.exp(Math.max(-0.5, Math.min(0.5, e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))));
      setView((v) => {
        const w = Math.max(3, Math.min(80, v.w * f));
        const k = w / v.w;
        return { x: p.x - (p.x - v.x) * k, y: p.y - (p.y - v.y) * k, w, h: v.h * k };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board]);

  // ── Pointer ──────────────────────────────────────────────────────────
  const capture = (e: React.PointerEvent) => {
    try {
      svg.current?.setPointerCapture(e.pointerId);
    } catch {
      /* not a real pointer */
    }
  };
  const startPan = (e: React.PointerEvent) => {
    capture(e);
    const inv = svg.current!.getScreenCTM()!.inverse();
    drag.current = { kind: 'pan', start: toView(e, inv), view, inv };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) {
      if (e.button === 2 && pending) cancelPending();
      return;
    }
    const target = e.target as Element;
    const partId = target.closest('[data-part]')?.getAttribute('data-part') ?? null;
    const wireId = target.closest('[data-wire]')?.getAttribute('data-wire') ?? null;
    const p = toSvg(e);

    if (tool.kind === 'place') {
      const part = placement();
      if (part && canDrop(circuit, part)) {
        const id = `${part.kind}-${Date.now().toString(36)}`;
        onChange({ ...circuit, parts: [...circuit.parts, { ...part, id }] });
        onSelect(id);
      } else startPan(e);
      return;
    }
    if (tool.kind === 'wire' || tool.kind === 'resistor') {
      const end = nearestEnd(p);
      if (!end || (tool.kind === 'resistor' && !parseHole(end))) return startPan(e);
      if (!pending) {
        setPending(end);
        onPending(true);
        return;
      }
      if (end === pending) return cancelPending();
      const id = `${tool.kind}-${Date.now().toString(36)}`;
      onChange(
        tool.kind === 'wire'
          ? { ...circuit, wires: [...circuit.wires, { id, a: pending, b: end, color: tool.color }] }
          : { ...circuit, parts: [...circuit.parts, { id, kind: 'resistor', ohms: tool.ohms, at: parseHole(pending)!, to: parseHole(end)! }] },
      );
      cancelPending();
      return;
    }
    // Pick: select a part or wire; drag a part to move it. Holding a button presses it.
    onSelect(partId ?? wireId);
    const part = circuit.parts.find((x) => x.id === partId);
    if (part) {
      capture(e);
      const end = nearestEnd(p);
      const pressed = part.kind === 'button';
      if (pressed) board.setPressed(part.id, true);
      drag.current = { kind: 'move', part, from: end ? parseHole(end) : null, fromPt: p, moved: null, pressed };
    } else if (!wireId) startPan(e);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (d?.kind === 'pan') {
      const p = toView(e, d.inv);
      setView({ ...d.view, x: d.view.x - (p.x - d.start.x), y: d.view.y - (p.y - d.start.y) });
      return;
    }
    const p = toSvg(e);
    if (d?.kind === 'move') {
      const part = d.part;
      let moved: CircuitPart | null = null;
      if (part.pos) {
        moved = { ...part, pos: { x: part.pos.x + p.x - d.fromPt.x, z: part.pos.z + p.y - d.fromPt.y } };
      } else if (part.at && d.from) {
        const h = parseHole(nearestEnd(p) ?? '');
        if (h) {
          const dc = h.c - d.from.c;
          const dr = h.r - d.from.r;
          const shift = (x: Hole | undefined) => (x ? { c: x.c + dc, r: x.r + dr } : x);
          const candidate = { ...part, at: shift(part.at), to: shift(part.to) };
          if (canDrop(circuit, candidate, part.id)) moved = candidate;
        }
      }
      if (moved && JSON.stringify(moved) !== JSON.stringify(d.moved)) {
        // Moving a button lets go of it.
        if (d.pressed) {
          d.pressed = false;
          board.setPressed(part.id, false);
        }
        d.moved = moved;
        redraw((n) => n + 1);
      }
      return;
    }
    setPointer(p);
    const end = nearestEnd(p);
    if (end !== hoverEnd) {
      setHoverEnd(end);
      onHover(end);
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === 'move' && d.pressed) board.setPressed(d.part.id, false);
    // A click on a tilt switch tips it over, and another stands it up again.
    if (d?.kind === 'move' && !d.moved && d.part.kind === 'tilt') board.setPressed(d.part.id, !board.snapshot().pressed.has(d.part.id));
    if (d?.kind === 'move' && d.moved) {
      const moved = d.moved;
      onChange({ ...circuit, parts: circuit.parts.map((p) => (p.id === moved.id ? moved : p)) });
    }
  };

  const onPointerLeave = () => {
    setPointer(null);
    setHoverEnd(null);
    onHover(null);
  };

  // ── Drawing ──────────────────────────────────────────────────────────
  const el = snap.electrics;
  const stateOf = (p: CircuitPart): PartState => ({
    led: el.led.get(p.id),
    pressed: snap.pressed.has(p.id),
    value: snap.values.get(p.id),
    buzzing: el.buzzing.has(p.id),
    servo: el.servo.get(p.id),
    lcd: el.lcd.get(p.id),
    lcdRows: snap.lcd.rows,
    pixels: el.pixels.get(p.id),
    rgb: el.rgb.get(p.id),
    motor: el.motor.get(p.id),
    irFlash: false,
  });
  const draft = drag.current?.kind === 'move' ? drag.current.moved : null;
  const parts = circuit.parts.map((p) => (draft && draft.id === p.id ? draft : p));
  // Parts off the breadboard first, so wires sit on top of them.
  const order = [...parts].sort((a, b) => Number(!!b.pos) - Number(!!a.pos));
  const ghost = placement();
  const ghostOk = ghost ? canDrop(circuit, ghost) : false;
  const selectedPart = parts.find((p) => p.id === selected);
  const selBox = selectedPart ? partBounds(selectedPart) : null;
  const pendingAt = pending ? endPos(pending, circuit) : null;
  const hoverAt = hoverEnd ? endPos(hoverEnd, circuit) : null;
  const target = hoverAt ?? pointer;
  const turnable = new Set(['pot', 'ldr', 'tmp36', 'ultrasonic']);
  const cursor = tool.kind === 'select' ? 'default' : hoverEnd || tool.kind === 'place' ? 'crosshair' : 'grab';

  return (
    <svg
      ref={svg}
      className="absolute inset-0 size-full touch-none select-none"
      viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
      preserveAspectRatio="xMidYMid meet"
      style={{ cursor }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={onPointerLeave}
      onContextMenu={(e) => e.preventDefault()}
      data-testid="sim-board"
    >
      <GlowDefs />
      {/* circuit coordinates, turned upright */}
      <g ref={world} transform={VIEW_TURN}>
        <Uno led13={(snap.levels[13] ?? 0) / 255} power={snap.power} />
        <Breadboard />

        {order.map((p) => (
          <g
            key={p.id}
            data-part={p.id}
            data-turn={turnable.has(p.kind) ? p.id : undefined}
            className={tool.kind !== 'select' ? undefined : p.kind === 'button' || p.kind === 'tilt' ? 'cursor-pointer' : 'cursor-move'}
          >
            <PartShape part={p} state={stateOf(p)} />
            {/* an invisible hit area, so small parts are easy to grab */}
            {tool.kind === 'select' &&
              (() => {
                const b = partBounds(p);
                return b ? <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="transparent" /> : null;
              })()}
          </g>
        ))}

        {circuit.wires.map((w) => {
          const a = endPos(w.a, { ...circuit, parts });
          const b = endPos(w.b, { ...circuit, parts });
          if (!a || !b) return null;
          const d = wirePath(a, b);
          const isSel = w.id === selected;
          return (
            <g key={w.id} data-wire={w.id} className={tool.kind === 'select' ? 'cursor-pointer' : undefined}>
              <path d={d} fill="none" stroke="transparent" strokeWidth={0.3} />
              {isSel && <path d={d} fill="none" stroke="#3b82f6" strokeWidth={0.2} strokeLinecap="round" opacity={0.6} />}
              <path d={d} fill="none" stroke="rgba(0,0,0,.35)" strokeWidth={0.12} strokeLinecap="round" />
              <path d={d} fill="none" stroke={hex(w.color)} strokeWidth={0.085} strokeLinecap="round" />
              <circle cx={a.x} cy={a.y} r={0.07} fill={hex(w.color)} stroke="rgba(0,0,0,.4)" strokeWidth={0.02} />
              <circle cx={b.x} cy={b.y} r={0.07} fill={hex(w.color)} stroke="rgba(0,0,0,.4)" strokeWidth={0.02} />
            </g>
          );
        })}

        {selBox && (
          <rect
            x={selBox.x - 0.08}
            y={selBox.y - 0.08}
            width={selBox.w + 0.16}
            height={selBox.h + 0.16}
            rx={0.1}
            fill="none"
            stroke="#3b82f6"
            strokeWidth={0.04}
            strokeDasharray="0.15 0.1"
            pointerEvents="none"
          />
        )}

        {ghost && (
          <g opacity={0.55} pointerEvents="none" style={ghostOk ? undefined : { filter: 'grayscale(1) sepia(1) saturate(6) hue-rotate(-30deg)' }}>
            <PartShape part={ghost} />
          </g>
        )}

        {pendingAt && target && (
          <g pointerEvents="none">
            {tool.kind === 'resistor' ? (
              <line x1={pendingAt.x} y1={pendingAt.y} x2={target.x} y2={target.y} stroke="#c9a34a" strokeWidth={0.12} strokeLinecap="round" opacity={0.7} />
            ) : (
              <path d={wirePath(pendingAt, target)} fill="none" stroke={hex(tool.kind === 'wire' ? tool.color : 0)} strokeWidth={0.085} strokeLinecap="round" opacity={0.7} />
            )}
            <circle cx={pendingAt.x} cy={pendingAt.y} r={0.12} fill="none" stroke="#3b82f6" strokeWidth={0.04} />
          </g>
        )}

        {tool.kind !== 'select' && hoverAt && (
          <circle cx={hoverAt.x} cy={hoverAt.y} r={0.12} fill="none" stroke="#3b82f6" strokeWidth={0.04} pointerEvents="none" />
        )}
      </g>
    </svg>
  );
});

