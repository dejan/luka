/**
 * The schematic view of the virtual Arduino: the same circuit as the board
 * views, drawn the way an electronics diagram shows it. It is worked out from
 * the circuit (schematic.ts) and can't be edited. Point at any wire, pin or
 * power symbol to light up everything joined to it.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { Board2DHandle } from './Board2D';
import type { SimSnapshot } from './board';
import type { Circuit } from './circuit';
import { LED_FILL } from './draw';
import { BODY, type Dir, layoutSchematic, MARGIN, type NetKind, type Power, type Sym } from './schematic';

type Props = { circuit: Circuit; snap: SimSnapshot };
type View = { x: number; y: number; w: number; h: number };
type Pt = { x: number; y: number };

/** The colour of the connection under the pointer. */
const HOT = '#e5383b';
const TURN: Record<Dir, number> = { up: 0, right: 90, down: 180, left: 270 };
const STEP: Record<Dir, Pt> = { up: { x: 0, y: -1 }, right: { x: 1, y: 0 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 } };
const MIN_VIEW = { w: 360, h: 340 };
const POWER_TEXT: Record<NetKind, string> = { signal: '', GND: 'GND', '5V': '5V', '3.3V': '3.3V', VIN: 'VIN' };

const SchematicView = forwardRef<Board2DHandle, Props>(function SchematicView({ circuit, snap }, ref) {
  const svg = useRef<SVGSVGElement>(null);
  const s = useMemo(() => layoutSchematic(circuit), [circuit]);
  // The whole drawing, centred. A small circuit isn't blown up to fill the panel:
  // the view never shows less than MIN_VIEW across.
  const whole = useMemo<View>(() => {
    const w = Math.max(s.width, MIN_VIEW.w);
    const h = Math.max(s.height, MIN_VIEW.h);
    return { x: (s.width - w) / 2, y: -MARGIN + (s.height - h) / 2, w, h };
  }, [s]);
  const [view, setView] = useState<View>(whole);
  const [hot, setHot] = useState<string | null>(null);
  const moved = useRef(false);
  const pan = useRef<{ start: Pt; view: View; inv: DOMMatrix } | null>(null);

  const fit = useCallback(() => {
    moved.current = false;
    setView(whole);
  }, [whole]);
  useImperativeHandle(ref, () => ({ fit, cancelPending: () => {} }), [fit]);
  // Follow the drawing as the circuit grows, until the user has moved the view themselves.
  useEffect(() => {
    if (!moved.current) setView(whole);
  }, [whole]);

  const at = (e: { clientX: number; clientY: number }, inv?: DOMMatrix): Pt => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(inv ?? svg.current!.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  };

  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = at(e);
      const f = Math.exp(Math.max(-0.5, Math.min(0.5, e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))));
      moved.current = true;
      setView((v) => {
        const w = Math.max(80, Math.min(4000, v.w * f));
        const k = w / v.w;
        return { x: p.x - (p.x - v.x) * k, y: p.y - (p.y - v.y) * k, w, h: v.h * k };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const netUnder = (e: React.PointerEvent) => (e.target as Element).closest('[data-net]')?.getAttribute('data-net') ?? null;
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    svg.current?.setPointerCapture(e.pointerId);
    const inv = svg.current!.getScreenCTM()!.inverse();
    pan.current = { start: at(e, inv), view, inv };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = pan.current;
    if (!d) return setHot(netUnder(e));
    const p = at(e, d.inv);
    if (Math.hypot(p.x - d.start.x, p.y - d.start.y) > 0) moved.current = true;
    setView({ ...d.view, x: d.view.x - (p.x - d.start.x), y: d.view.y - (p.y - d.start.y) });
  };
  const onPointerUp = () => (pan.current = null);

  const stroke = (net: string) => (net === hot ? HOT : 'currentColor');
  const hotNet = hot ? s.nets.get(hot) : null;

  return (
    <>
      <svg
        ref={svg}
        // clear of the floating controls on the left
        className="absolute inset-y-0 right-0 left-11 h-full w-[calc(100%-2.75rem)] touch-none text-foreground select-none"
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        preserveAspectRatio="xMidYMid meet"
        style={{ cursor: pan.current ? 'grabbing' : hot ? 'default' : 'grab' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => setHot(null)}
        data-testid="sim-schematic"
        fontFamily="var(--font-sans)"
      >
        {/* Wires first, so the parts' outlines sit on top of where they meet. */}
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          {s.segs.map((seg, i) => (
            <g key={i} data-net={seg.net}>
              <path d={seg.d} stroke="transparent" strokeWidth={10} />
              <path d={seg.d} stroke={stroke(seg.net)} strokeWidth={seg.net === hot ? 3 : 1.3} />
            </g>
          ))}
        </g>
        {s.dots.map((d, i) => (
          <circle key={i} data-net={d.net} cx={d.x} cy={d.y} r={d.net === hot ? 4 : 2.6} fill={stroke(d.net)} />
        ))}
        {s.power.map((p, i) => (
          <PowerSymbol key={i} p={p} color={stroke(p.net)} bold={p.net === hot} />
        ))}
        {s.flags.map((f, i) =>
          f.text ? (
            // Joined to a connection that is drawn somewhere else: named, like the labels on a printed schematic.
            <g key={i} data-net={f.net} fill={stroke(f.net)}>
              <circle cx={f.x} cy={f.y} r={2.6} />
              <text x={f.x + (f.side === 'right' ? -4 : 4)} y={f.y - 5} fontSize={9} fontWeight={600} textAnchor={f.side === 'right' ? 'end' : 'start'}>
                {f.text}
              </text>
            </g>
          ) : (
            // A leg that isn't joined to anything.
            <circle key={i} cx={f.x + (f.side === 'right' ? 3 : -3)} cy={f.y} r={3} fill="none" stroke="var(--muted-foreground)" strokeWidth={1.2} />
          ),
        )}
        {s.syms.map((sym, i) => (
          <Symbol key={i} sym={sym} snap={snap} />
        ))}
      </svg>
      {hotNet && (
        <div className="pointer-events-none absolute right-2 bottom-2 rounded bg-background/85 px-1.5 py-0.5 text-[11px] text-muted-foreground">
          {hotNet.name || 'Joined together'}
        </div>
      )}
    </>
  );
});

export default SchematicView;

/** Ground (three bars) or a supply (an arrow), at the end of a lead. */
function PowerSymbol({ p, color, bold }: { p: Power; color: string; bold: boolean }) {
  const step = STEP[p.dir];
  const text = POWER_TEXT[p.kind];
  // Drawn pointing up from (0, 0), then turned the way the lead was heading.
  return (
    <g data-net={p.net}>
      <g transform={`translate(${p.x} ${p.y}) rotate(${TURN[p.dir]})`} stroke={color} strokeWidth={bold ? 2.4 : 1.4} strokeLinecap="round" strokeLinejoin="round" fill="none">
        <rect x={-9} y={-18} width={18} height={18} stroke="none" fill="transparent" />
        {p.kind === 'GND' ? (
          <path d="M0 0V-8M-7 -8H7M-4.5 -11.5H4.5M-2 -15H2" />
        ) : (
          <path d="M0 0V-13M-4.5 -8.5L0 -13L4.5 -8.5" />
        )}
      </g>
      {/* A sideways ground symbol speaks for itself; everything else is named. */}
      {(p.kind !== 'GND' || p.dir === 'down') && (
        <text
          x={p.x + step.x * 18}
          y={p.y + step.y * (p.dir === 'down' ? 25 : 17) + (step.y === 0 ? 3 : 0)}
          fontSize={8.5}
          fontWeight={600}
          fill={bold ? color : 'var(--muted-foreground)'}
          textAnchor={p.dir === 'left' ? 'end' : p.dir === 'right' ? 'start' : 'middle'}
        >
          {text}
        </text>
      )}
    </g>
  );
}

const LABEL = { fontSize: 10, fill: 'var(--muted-foreground)', fontWeight: 500 } as const;
const LINE = { stroke: 'currentColor', strokeWidth: 1.5, fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

function Symbol({ sym, snap }: { sym: Sym; snap: SimSnapshot }) {
  if (sym.type === 'uno') {
    return (
      <g>
        <rect x={sym.x} y={sym.y} width={sym.w} height={sym.h} rx={4} fill="var(--muted)" stroke="currentColor" strokeWidth={1.5} />
        <text x={sym.x} y={sym.y - 6} {...LABEL}>
          Arduino Uno
        </text>
        {sym.pins.map((pin) => (
          <text key={pin.label} x={sym.x + sym.w - 7} y={pin.y + 3.5} fontSize={10} fontWeight={600} fill="currentColor" textAnchor="end">
            {pin.label}
          </text>
        ))}
      </g>
    );
  }
  if (sym.type === 'box') {
    return (
      <g>
        <rect x={sym.x} y={sym.y} width={sym.w} height={sym.h} rx={3} fill="var(--background)" stroke="currentColor" strokeWidth={1.5} />
        <text x={sym.x} y={sym.y - 6} {...LABEL}>
          {sym.label}
        </text>
        {sym.pins.map((pin) => (
          <text key={pin.label} x={sym.x + 7} y={pin.y + 3.5} fontSize={10} fontWeight={600} fill="currentColor">
            {pin.label}
          </text>
        ))}
      </g>
    );
  }
  if (sym.type === 'pot') {
    return (
      <g>
        <rect x={sym.x - 6} y={sym.y - 20} width={12} height={40} {...LINE} fill="var(--canvas)" />
        {/* the wiper's arrow head, touching the resistor */}
        <path d={`M${sym.x - 13} ${sym.y - 4}L${sym.x - 7} ${sym.y}L${sym.x - 13} ${sym.y + 4}`} {...LINE} />
        <text x={sym.x + 13} y={sym.y + 3.5} {...LABEL}>
          {sym.label}
        </text>
      </g>
    );
  }

  const { part, x, y, flipped } = sym;
  const h = BODY / 2;
  const body = (() => {
    switch (part.kind) {
      case 'resistor':
        return <rect x={-h} y={-6} width={BODY} height={12} {...LINE} fill="var(--canvas)" />;
      case 'led': {
        const lit = snap.electrics.led.get(part.id) ?? 0;
        const color = LED_FILL[part.color ?? 'red'];
        return (
          <g {...LINE}>
            <path d={`M${-h} 0H-8M8 0H${h}`} />
            {/* the arrow points the way current flows: from + to − */}
            <path d="M-8 -9V9L8 0Z" fill={lit > 0 ? color.on : color.off} fillOpacity={lit > 0 ? 1 : 0.3} />
            <path d="M8 -9V9" />
            <path d="M1 -12L6 -18M3.5 -18.5H6.5V-15.5M8 -11L13 -17M10.5 -17.5H13.5V-14.5" strokeWidth={1.1} />
          </g>
        );
      }
      case 'button': {
        const pressed = snap.pressed.has(part.id);
        return (
          <g {...LINE}>
            <path d={`M${-h} 0H-11M11 0H${h}`} />
            <circle cx={-9} cy={0} r={2} fill="var(--canvas)" />
            <circle cx={9} cy={0} r={2} fill="var(--canvas)" />
            <path d={pressed ? 'M-10 -3H10M0 -3V-10' : 'M-10 -8H10M0 -8V-14'} stroke={pressed ? HOT : 'currentColor'} />
          </g>
        );
      }
      case 'buzzer':
        return (
          <g {...LINE}>
            <path d={`M${-h} 0H-12M12 0H${h}`} />
            <circle r={12} fill={snap.electrics.buzzing.has(part.id) ? 'var(--muted)' : 'var(--canvas)'} />
            <path d="M-4 -4.5A6 6 0 0 1 -4 4.5M0.5 -7A9.5 9.5 0 0 1 0.5 7" strokeWidth={1.1} />
          </g>
        );
      default:
        // light sensor: a resistor that light falls on
        return (
          <g {...LINE}>
            <rect x={-h} y={-6} width={BODY} height={12} fill="var(--canvas)" />
            <path d="M-12 -20L-6 -11M-9.5 -11H-6V-14.5M-2 -20L4 -11M0.5 -11H4V-14.5" strokeWidth={1.1} />
          </g>
        );
    }
  })();
  const polar = part.kind === 'led' || part.kind === 'buzzer';
  return (
    <g transform={`translate(${x} ${y})`}>
      <g transform={flipped ? 'scale(-1 1)' : undefined}>{body}</g>
      {polar && (
        <text x={(flipped ? 1 : -1) * (h + 6)} y={-5} fontSize={10} fontWeight={700} fill="var(--muted-foreground)" textAnchor="middle">
          +
        </text>
      )}
      <text x={0} y={part.kind === 'led' || part.kind === 'ldr' ? 24 : part.kind === 'buzzer' ? 26 : -12 - (part.kind === 'button' ? 6 : 0)} textAnchor="middle" {...LABEL}>
        {sym.label}
      </text>
    </g>
  );
}
