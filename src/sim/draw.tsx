/**
 * The 2D look of the virtual Arduino: the Uno, the breadboard, every part and
 * the wires, drawn from above in SVG. Units are centimetres, like circuit.ts.
 *
 * The circuit's own coordinates lay the Uno and the breadboard side by side,
 * left to right. On screen everything is shown turned a quarter turn (see
 * VIEW_TURN), USB socket up and the breadboard below the Uno, which suits the
 * tall device panel. Shapes are still drawn in circuit coordinates; labels are
 * turned back so they read normally.
 */
import { memo } from 'react';
import {
  BB_COLS,
  BB_D,
  BB_W,
  BB_X,
  BOARD_D,
  BOARD_W,
  type Circuit,
  type CircuitPart,
  colX,
  type Hole,
  holeExists,
  legHoles,
  PADS,
  parseHole,
  PIXEL_COUNT,
  pixelBar,
  PITCH,
  RING,
  ROW_COUNT,
  ROW_NAMES,
  ROW_Z,
  UNO_PINS,
} from './circuit';
import type { LcdView } from './electrics';

export type Pt = { x: number; y: number };
export type Box = { x: number; y: number; w: number; h: number };

/** Put this on a group to show circuit coordinates the way the screen does: turned a quarter turn. */
export const VIEW_TURN = 'rotate(90)';
/** The area on screen (inside a VIEW_TURN group's parent) that a box in circuit coordinates covers. */
export const viewBox = (b: Box): Box => ({ x: -(b.y + b.h), y: b.x, w: b.h, h: b.w });
/** Keeps a label readable in the turned view: turn it back around the point it is anchored to. */
const upright = (x: number, y: number) => `rotate(-90 ${x} ${y})`;

export const holePos = (h: Hole): Pt => ({ x: colX(h.c), y: ROW_Z[h.r] });
export const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

// ── Off-breadboard parts ──────────────────────────────────────────────
export const SERVO = { w: 2.3, h: 1.2 };
export const LCD = { w: 8, h: 3.6 };
/** The HC-SR04 distance sensor: a 45 mm by 20 mm board with two round "eyes", its pins toward the breadboard. */
export const SONAR = { w: 2.0, h: 4.5 };
/** A motor driver board with its motor under it, and a propeller on the motor so you can see it spin. */
export const MOTOR = { w: 2.4, h: 4.6 };
/** The driver board is the top of the part. */
const MOTOR_BOARD = { x: -MOTOR.w / 2, y: -MOTOR.h / 2, w: MOTOR.w, h: 2.2 };
/** Where the motor's shaft is, measured from the part's middle. */
const MOTOR_HUB = { x: 0, y: 1.15 };
/** The WS2812 stick: a strip of board 53 mm by 10 mm with 8 LEDs along it. */
/** The 8-LED ring, 32 mm across, with its 3-wire lead ending in a plug at the left. */
const RING_C = { x: 0.8, y: 0 };
const RING_R = 1.6;
/** A point around the ring, in 8ths of a turn from the top, clockwise. LED 1 is at 0. */
const onRing = (eighths: number): Pt => {
  const a = -Math.PI / 2 + (eighths * 2 * Math.PI) / PIXEL_COUNT;
  return { x: RING_C.x + Math.cos(a) * (RING_R - 0.42), y: RING_C.y + Math.sin(a) * (RING_R - 0.42) };
};
type DeskShape = 'servo' | 'lcd' | 'pixels' | 'ring' | 'ultrasonic' | 'motor';
const deskShape = (part: Pick<CircuitPart, 'kind' | 'shape'>): DeskShape =>
  part.kind === 'pixels' && part.shape === 'ring' ? 'ring' : (part.kind as DeskShape);
const deskSize = (part: Pick<CircuitPart, 'kind' | 'shape' | 'count'>) => {
  const kind = deskShape(part);
  return kind === 'pixels' ? pixelBar(part) : kind === 'ring' ? RING : kind === 'servo' ? SERVO : kind === 'ultrasonic' ? SONAR : kind === 'motor' ? MOTOR : LCD;
};

/**
 * A servo, LCD or LED stick is drawn around its own middle, the right way up on screen:
 * x to the right, y down. In circuit coordinates that is a quarter turn back.
 */
const deskTurn = (part: CircuitPart) => `translate(${part.pos!.x} ${part.pos!.z}) rotate(-90)`;
const fromDesk = (part: CircuitPart, p: Pt): Pt => ({ x: part.pos!.x + p.y, y: part.pos!.z - p.x });

/** Where each wire pad of a desk part is, measured from the part's middle (see deskTurn). */
function deskPads(part: Pick<CircuitPart, 'kind' | 'shape' | 'count'>): Record<string, Pt> {
  const out: Record<string, Pt> = {};
  const kind = deskShape(part);
  const pads = PADS[part.kind] ?? [];
  if (kind === 'servo') pads.forEach((pad, i) => (out[pad] = { x: -SERVO.w / 2 + 0.35 + i * PITCH, y: -SERVO.h / 2 - 0.3 }));
  // a column at the stick's or strip's left end, as on the real one, and DOUT at the other end
  else if (kind === 'pixels') {
    const { w } = pixelBar(part);
    pads.forEach((pad, i) => (out[pad] = pad === 'DOUT' ? { x: w / 2 - 0.25, y: 0 } : { x: -w / 2 + 0.28, y: (i - 1) * 0.3 }));
  }
  // the ring's lead ends in a 3-pin plug; DOUT is a pad on the ring, between LEDs 3 and 4
  else if (kind === 'ring') pads.forEach((pad, i) => (out[pad] = pad === 'DOUT' ? onRing(2.5) : { x: -RING.w / 2 + 0.2, y: (i - 1) * PITCH }));
  // a column of pins between the sensor's eyes, on the edge nearest the breadboard
  else if (kind === 'ultrasonic') pads.forEach((pad, i) => (out[pad] = { x: SONAR.w / 2 - 0.2, y: (i - 1.5) * PITCH * 1.5 }));
  // down the driver board's edge nearest the breadboard
  else if (kind === 'motor') pads.forEach((pad, i) => (out[pad] = { x: MOTOR.w / 2 - 0.2, y: MOTOR_BOARD.y + 0.34 + i * PITCH * 1.5 }));
  // along the LCD's top edge, nearest the Uno, so wires don't cross the screen
  else pads.forEach((pad, i) => (out[pad] = { x: -LCD.w / 2 + 0.6 + i * 0.381, y: -LCD.h / 2 + 0.25 }));
  return out;
}

/** Where each wire pad of a desk part is, in circuit coordinates. */
export function padPositions(part: CircuitPart): Record<string, Pt> {
  const out: Record<string, Pt> = {};
  if (!PADS[part.kind] || !part.pos) return out;
  for (const [pad, p] of Object.entries(deskPads(part))) out[pad] = fromDesk(part, p);
  return out;
}

/** Where a wire end is: a breadboard hole, an Uno header socket or a part pad. */
export function endPos(ref: string, circuit: Circuit): Pt | null {
  const hole = parseHole(ref);
  if (hole) return holePos(hole);
  if (ref.startsWith('uno:')) {
    const p = UNO_PINS[ref.slice(4)];
    return p ? { x: p.x, y: p.z } : null;
  }
  if (ref.startsWith('pad:')) {
    const [, id, pad] = ref.split(':');
    const part = circuit.parts.find((p) => p.id === id);
    return part ? (padPositions(part)[pad] ?? null) : null;
  }
  return null;
}

/** Every place a wire can go, for snapping the pointer. */
export function allEnds(circuit: Circuit): { ref: string; at: Pt }[] {
  const ends: { ref: string; at: Pt }[] = [];
  for (let c = 0; c < BB_COLS; c++)
    for (let r = 0; r < ROW_COUNT; r++) if (holeExists(c, r)) ends.push({ ref: `bb:${c}:${r}`, at: holePos({ c, r }) });
  for (const [name, p] of Object.entries(UNO_PINS)) ends.push({ ref: `uno:${name}`, at: { x: p.x, y: p.z } });
  for (const part of circuit.parts)
    for (const [pad, at] of Object.entries(padPositions(part))) ends.push({ ref: `pad:${part.id}:${pad}`, at });
  return ends;
}

/** The area a part covers, for picking it and drawing the selection. */
export function partBounds(part: CircuitPart): Box | null {
  if (part.pos) {
    const s = deskSize(part);
    const extra = part.kind === 'servo' ? 0.45 : 0; // the servo's plug sticks out of its top
    // Upright on screen means a quarter turn in circuit coordinates: width and height swap.
    return { x: part.pos.x - s.h / 2 - extra, y: part.pos.z - s.w / 2, w: s.h + extra, h: s.w };
  }
  const legs = legHoles(part).map((l) => holePos(l.hole));
  if (legs.length === 0) return null;
  const pad = part.kind === 'buzzer' ? 0.62 : part.kind === 'pot' ? 0.5 : part.kind === 'rgb' ? 0.4 : 0.32;
  const xs = legs.map((p) => p.x);
  const ys = legs.map((p) => p.y);
  const x0 = Math.min(...xs) - pad;
  const y0 = Math.min(...ys) - pad;
  return { x: x0, y: y0, w: Math.max(...xs) + pad - x0, h: Math.max(...ys) + pad - y0 };
}

/** Everything in the circuit, in circuit coordinates (viewBox() gives the area on screen). */
export function circuitBounds(circuit: Circuit): Box {
  let x0 = -0.7;
  let y0 = -0.5;
  let x1 = BB_X + BB_W + 0.4;
  let y1 = Math.max(BOARD_D, BB_D) + 0.4;
  for (const p of circuit.parts) {
    const b = p.pos ? partBounds(p) : null;
    if (!b) continue;
    x0 = Math.min(x0, b.x - 0.4);
    y0 = Math.min(y0, b.y - 0.4);
    x1 = Math.max(x1, b.x + b.w + 0.4);
    y1 = Math.max(y1, b.y + b.h + 0.4);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// ── The Uno ───────────────────────────────────────────────────────────
const HEADER = '#1c1c1c';

function Header({ names }: { names: string[] }) {
  const pts = names.map((n) => UNO_PINS[n]);
  const xs = pts.map((p) => p.x);
  const y = pts[0].z;
  return (
    <g>
      <rect x={Math.min(...xs) - 0.15} y={y - 0.14} width={Math.max(...xs) - Math.min(...xs) + 0.3} height={0.28} rx={0.03} fill={HEADER} />
      {pts.map((p, i) => (
        <rect key={i} x={p.x - 0.055} y={y - 0.055} width={0.11} height={0.11} fill="#000" />
      ))}
    </g>
  );
}

// The Uno and the breadboard are hundreds of shapes that never change while a program runs,
// so they are kept between redraws (memo): the page then has little to do each time a pin
// changes, and a melody on the virtual Arduino keeps its beat.
export const Uno = memo(function Uno({ led13, power, blink }: { led13: number; power: boolean; blink?: boolean }) {
  const digital = [...Array(14).keys()].map((d) => `D${d}`).concat(['GND3', 'AREF']);
  const pwm = new Set([3, 5, 6, 9, 10, 11]);
  const label = (name: string) => (name.startsWith('D') ? `${pwm.has(+name.slice(1)) ? '~' : ''}${name.slice(1)}` : UNO_PINS[name].label);
  return (
    <g>
      {/* USB socket and power jack stick out of the left edge */}
      <rect x={-0.62} y={1.0} width={1.6} height={1.15} rx={0.05} fill="#b8bcc2" stroke="#8b9096" strokeWidth={0.03} />
      <rect x={-0.3} y={3.75} width={1.35} height={0.95} rx={0.08} fill="#202020" />
      <rect x={0} y={0} width={BOARD_W} height={BOARD_D} rx={0.18} fill="#0a7c86" stroke="#06636b" strokeWidth={0.04} />
      {/* mounting holes */}
      {[
        [1.4, 0.25],
        [6.6, 1.5],
        [6.6, 4.3],
        [1.5, 5.1],
      ].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={0.16} fill="var(--canvas)" stroke="#d7dbd8" strokeWidth={0.04} />
      ))}
      <Header names={digital.slice(0, 8)} />
      <Header names={digital.slice(8)} />
      <Header names={['IOREF', 'RESET', '3V3', '5V', 'GND1', 'GND2', 'VIN']} />
      <Header names={['A0', 'A1', 'A2', 'A3', 'A4', 'A5']} />
      <g fill="#e8f3f3" fontSize={0.15} fontFamily="ui-sans-serif, system-ui" fontWeight={600}>
        {digital.map((n) => (
          <text key={n} x={UNO_PINS[n].x} y={0.48} textAnchor="end" transform={`rotate(-90 ${UNO_PINS[n].x} 0.48)`} dominantBaseline="middle">
            {label(n)}
          </text>
        ))}
        {['IOREF', 'RESET', '3V3', '5V', 'GND1', 'GND2', 'VIN', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5'].map((n) => (
          <text key={n} x={UNO_PINS[n].x} y={BOARD_D - 0.47} textAnchor="start" transform={`rotate(-90 ${UNO_PINS[n].x} ${BOARD_D - 0.47})`} dominantBaseline="middle">
            {label(n)}
          </text>
        ))}
        <text x={3.2} y={1.55} fontSize={0.2} opacity={0.85}>DIGITAL (PWM ~)</text>
        <text x={4.9} y={4.05} fontSize={0.2} opacity={0.85}>ANALOG IN</text>
        <text x={2.6} y={4.05} fontSize={0.2} opacity={0.85}>POWER</text>
        <text x={4.15} y={2.45} fontSize={0.42} fontWeight={800} textAnchor="middle" opacity={0.95} transform={upright(4.15, 2.3)}>UNO</text>
      </g>
      {/* the chip */}
      <rect x={2.5} y={3.0} width={3.3} height={0.62} rx={0.04} fill="#1d1d1d" />
      <circle cx={2.65} cy={3.31} r={0.06} fill="#333" />
      {/* reset button */}
      <rect x={0.45} y={0.25} width={0.6} height={0.6} rx={0.06} fill="#c9ccd0" />
      <circle cx={0.75} cy={0.55} r={0.2} fill="#b02a2a" />
      {/* on-board LEDs: L (pin 13) and ON */}
      <g className={blink ? 'usb-blink' : undefined}>
        <BoardLed x={2.2} y={1.35} on={led13} color="#ffb020" label="L" />
      </g>
      <BoardLed x={5.85} y={2.25} on={power ? 1 : 0} color="#3ee26a" label="ON" />
    </g>
  );
});

function BoardLed({ x, y, on, color, label }: { x: number; y: number; on: number; color: string; label: string }) {
  return (
    <g>
      {on > 0 && <circle cx={x} cy={y} r={0.22} fill={color} opacity={0.3 * on} />}
      <rect x={x - 0.08} y={y - 0.05} width={0.16} height={0.1} fill={on > 0 ? color : '#c8c2a0'} />
      <text x={x} y={y - 0.16} fontSize={0.14} fill="#e8f3f3" dominantBaseline="middle" fontFamily="ui-sans-serif, system-ui" transform={upright(x, y - 0.16)}>
        {label}
      </text>
    </g>
  );
}

// ── The breadboard ────────────────────────────────────────────────────
export const Breadboard = memo(function Breadboard() {
  const holes: React.ReactNode[] = [];
  for (let c = 0; c < BB_COLS; c++) {
    for (let r = 0; r < ROW_COUNT; r++) {
      if (!holeExists(c, r)) continue;
      const p = holePos({ c, r });
      holes.push(<rect key={`${c}:${r}`} x={p.x - 0.045} y={p.y - 0.045} width={0.09} height={0.09} rx={0.015} fill="#545454" />);
    }
  }
  const x0 = BB_X;
  const x1 = BB_X + BB_W;
  const gap = (ROW_Z[6] + ROW_Z[7]) / 2;
  const line = (y: number, color: string) => <line x1={x0 + 0.25} x2={x1 - 0.25} y1={y} y2={y} stroke={color} strokeWidth={0.03} />;
  return (
    <g>
      <rect x={x0} y={0} width={BB_W} height={BB_D} rx={0.12} fill="#efeee9" stroke="#cfcdc5" strokeWidth={0.03} />
      <rect x={x0 + 0.1} y={gap - 0.12} width={BB_W - 0.2} height={0.24} fill="#dcdad2" />
      {line(0.15, '#d64545')}
      {line(ROW_Z[1] + 0.2, '#3a6fd8')}
      {line(ROW_Z[12] - 0.2, '#3a6fd8')}
      {line(ROW_Z[13] + 0.2, '#d64545')}
      {holes}
      <g fill="#8a877c" fontSize={0.15} fontFamily="ui-sans-serif, system-ui" dominantBaseline="middle" textAnchor="middle">
        {[2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((r) => (
          <text key={r} x={x0 + 0.17} y={ROW_Z[r]} transform={upright(x0 + 0.17, ROW_Z[r])}>
            {ROW_NAMES[r]}
          </text>
        ))}
        {[0, 4, 9, 14, 19, 24, 29, 34, 39, 44].map((c) => (
          <text key={c} x={colX(c)} y={ROW_Z[2] - 0.22} transform={upright(colX(c), ROW_Z[2] - 0.22)}>
            {c + 1}
          </text>
        ))}
      </g>
    </g>
  );
});

// ── Parts ─────────────────────────────────────────────────────────────
export const LED_FILL: Record<string, { off: string; on: string }> = {
  red: { off: '#a3262a', on: '#ff3b30' },
  yellow: { off: '#b39a1c', on: '#ffe14a' },
  green: { off: '#1f7a35', on: '#3dff6b' },
  blue: { off: '#1f4fa3', on: '#4aa3ff' },
  white: { off: '#c9c9c9', on: '#ffffff' },
};

const BAND = ['#000', '#7a4a1d', '#d42a2a', '#ef7a1a', '#f3d21c', '#2aa34a', '#2a5fd4', '#8a3fd4', '#8a8a8a', '#fff'];
function bands(ohms: number) {
  const digits = String(Math.round(ohms));
  const a = Number(digits[0]);
  const b = Number(digits[1] ?? 0);
  const mult = Math.max(0, digits.length - 2);
  return [BAND[a], BAND[b], BAND[mult], '#c9a34a'];
}

/** What a part is doing right now. */
export type PartState = {
  led?: number;
  pressed?: boolean;
  value?: number;
  buzzing?: boolean;
  servo?: number | null;
  lcd?: LcdView;
  lcdRows?: [string, string];
  irFlash?: boolean;
  /** An LED stick's colours (0xRRGGBB), or null with no power. */
  pixels?: number[] | null;
  /** An RGB LED's colour (0xRRGGBB). */
  rgb?: number;
  /** A motor's speed, −1 to 1, or null with no power. */
  motor?: number | null;
};

export function PartShape({ part, state = {} }: { part: CircuitPart; state?: PartState }) {
  if (part.kind === 'servo' && part.pos) return <Servo part={part} angle={state.servo} />;
  if (part.kind === 'lcd' && part.pos) return <Lcd part={part} view={state.lcd} rows={state.lcdRows} />;
  if (part.kind === 'ultrasonic' && part.pos) return <Sonar part={part} cm={state.value} />;
  if (part.kind === 'motor' && part.pos) return <Motor part={part} speed={state.motor} />;
  if (part.kind === 'pixels' && part.pos) {
    return part.shape === 'ring' ? <PixelRing part={part} colors={state.pixels} /> : <PixelStick part={part} colors={state.pixels} />;
  }

  const legs = legHoles(part).map((l) => ({ name: l.name, at: holePos(l.hole) }));
  if (legs.length === 0) return null;
  const first = legs[0].at;
  const last = legs[legs.length - 1].at;
  const cx = legs.reduce((s, l) => s + l.at.x, 0) / legs.length;
  const cy = legs.reduce((s, l) => s + l.at.y, 0) / legs.length;
  const angle = (Math.atan2(last.y - first.y, last.x - first.x) * 180) / Math.PI;
  const len = Math.hypot(last.x - first.x, last.y - first.y);
  const legDots = legs.map((l) => <circle key={l.name} cx={l.at.x} cy={l.at.y} r={0.05} fill="#9aa0a6" />);

  switch (part.kind) {
    case 'resistor': {
      const body = Math.min(0.8, Math.max(0.3, len - 0.25));
      const colors = bands(part.ohms ?? 220);
      return (
        <g>
          <line x1={first.x} y1={first.y} x2={last.x} y2={last.y} stroke="#a7acb1" strokeWidth={0.05} strokeLinecap="round" />
          {legDots}
          <g transform={`translate(${cx} ${cy}) rotate(${angle})`}>
            <rect x={-body / 2} y={-0.11} width={body} height={0.22} rx={0.1} fill="#e3c99a" stroke="#b89f70" strokeWidth={0.02} />
            {colors.map((c, i) => (
              <rect key={i} x={-body / 2 + body * (0.18 + i * 0.19) - (i === 3 ? -body * 0.06 : 0)} y={-0.11} width={0.05} height={0.22} fill={c} />
            ))}
          </g>
        </g>
      );
    }
    case 'led': {
      const fill = LED_FILL[part.color ?? 'red'];
      const on = state.led ?? 0;
      return (
        <g transform={`translate(${cx} ${cy}) rotate(${angle})`}>
          {on > 0 && <circle r={0.75} fill={`url(#glow-${part.color ?? 'red'})`} opacity={Math.min(1, 0.25 + on)} />}
          <circle r={0.29} fill={fill.off} opacity={0.55} />
          {/* the flat edge marks the short (−) leg */}
          <circle r={0.25} fill={on > 0 ? fill.on : fill.off} stroke="rgba(0,0,0,.25)" strokeWidth={0.02} />
          <line x1={0.22} y1={-0.15} x2={0.22} y2={0.15} stroke="rgba(0,0,0,.35)" strokeWidth={0.03} />
          <circle cx={-0.07} cy={-0.08} r={0.07} fill="#fff" opacity={0.45} />
          <text x={-len / 2} y={0.42} fontSize={0.2} fontWeight={700} fill="#d64545" textAnchor="middle" transform={`rotate(${-angle} ${-len / 2} 0.42)`}>
            +
          </text>
        </g>
      );
    }
    case 'rgb': {
      // One clear dome over four legs; the dots say which leg is which color.
      const { hue, level } = pixelLook(state.rgb ?? 0);
      const dot: Record<string, string> = { R: '#e5484d', G: '#30a46c', B: '#3e7bfa', '−': '#8b9096' };
      return (
        <g>
          {legs.map((l) => (
            <circle key={l.name} cx={l.at.x} cy={l.at.y} r={0.07} fill={dot[l.name]} />
          ))}
          <g transform={`translate(${cx} ${cy})`}>
            {level > 0 && <circle r={0.8} fill={hue} opacity={0.2 + 0.5 * level} filter="url(#pixel-glow)" />}
            <circle r={0.33} fill="#d9d9d4" opacity={0.6} />
            <circle r={0.29} fill="#f4f4f0" stroke="rgba(0,0,0,.25)" strokeWidth={0.02} />
            {level > 0 && <circle r={0.29} fill={hue} opacity={0.5 + 0.5 * level} />}
            <circle cx={-0.08} cy={-0.09} r={0.08} fill="#fff" opacity={0.6} />
          </g>
        </g>
      );
    }
    case 'tilt': {
      // A little metal can. Standing up it is seen from above, as a circle; tipped over, it lies on its side.
      const tilted = !!state.pressed;
      return (
        <g>
          {legDots}
          <g transform={`translate(${cx} ${cy}) rotate(${angle})`}>
            {tilted ? (
              <>
                <rect x={-0.24} y={-1.0} width={0.48} height={1.1} rx={0.12} fill="#b98b2e" stroke="#7d5c17" strokeWidth={0.03} />
                <rect x={-0.24} y={-1.0} width={0.48} height={0.2} rx={0.1} fill="#d9b44a" />
                <circle cx={0} cy={-0.72} r={0.1} fill="#f0e2b0" opacity={0.9} />
              </>
            ) : (
              <>
                <circle r={0.27} fill="#b98b2e" stroke="#7d5c17" strokeWidth={0.03} />
                <circle r={0.17} fill="#d9b44a" />
              </>
            )}
          </g>
        </g>
      );
    }
    case 'button': {
      const pressed = !!state.pressed;
      return (
        <g>
          {legDots}
          <rect x={cx - 0.36} y={cy - 0.36} width={0.72} height={0.72} rx={0.06} fill="#2b2b2b" stroke="#111" strokeWidth={0.02} />
          <circle cx={cx} cy={cy} r={0.22} fill={pressed ? '#1a1a1a' : '#4a4a4a'} stroke={pressed ? '#3b82f6' : '#5a5a5a'} strokeWidth={0.04} />
        </g>
      );
    }
    case 'pot': {
      const v = state.value ?? 512;
      const turn = -135 + (v / 1023) * 270;
      return (
        <g>
          {legDots}
          <rect x={cx - 0.48} y={cy - 0.5} width={0.96} height={0.62} rx={0.06} fill="#2f5fb3" />
          <circle cx={cx} cy={cy - 0.2} r={0.36} fill="#ddd" stroke="#999" strokeWidth={0.03} />
          <line
            x1={cx}
            y1={cy - 0.2}
            x2={cx}
            y2={cy - 0.5}
            stroke="#333"
            strokeWidth={0.06}
            strokeLinecap="round"
            transform={`rotate(${turn} ${cx} ${cy - 0.2})`}
          />
        </g>
      );
    }
    case 'ldr':
      return (
        <g transform={`translate(${cx} ${cy}) rotate(${angle})`}>
          <circle r={0.26} fill="#e9d3a0" stroke="#b9a26c" strokeWidth={0.02} />
          <path d="M-0.15 -0.1 h0.3 v0.07 h-0.3 v0.07 h0.3" fill="none" stroke="#b2452b" strokeWidth={0.035} />
        </g>
      );
    case 'tmp36':
      return (
        <g>
          {legDots}
          <path d={`M${cx - 0.32} ${cy + 0.12} h0.64 v-0.12 a0.32 0.26 0 0 0 -0.64 0 z`} fill="#202020" />
          <text x={cx} y={cy + 0.02} fontSize={0.11} fill="#bbb" textAnchor="middle" fontFamily="ui-sans-serif, system-ui" transform={upright(cx, cy - 0.02)}>
            TMP
          </text>
        </g>
      );
    case 'buzzer':
      return (
        <g transform={`translate(${cx} ${cy}) rotate(${angle})`}>
          {state.buzzing && (
            <g fill="none" stroke="currentColor" strokeWidth={0.03} className="text-muted-foreground">
              <circle r={0.7} className="sim-buzz" />
              <circle r={0.7} className="sim-buzz sim-buzz-late" />
            </g>
          )}
          <circle r={0.6} fill="#1e1e1e" />
          <circle r={0.12} fill="#3a3a3a" />
          <text x={-len / 2} y={-0.3} fontSize={0.2} fontWeight={700} fill="#ff6b6b" textAnchor="middle">
            +
          </text>
        </g>
      );
    case 'ir':
      return (
        <g>
          {legDots}
          <rect x={cx - 0.32} y={cy - 0.42} width={0.64} height={0.5} rx={0.05} fill="#222" />
          <circle cx={cx} cy={cy - 0.17} r={0.14} fill={state.irFlash ? '#ff5a5a' : '#444'} />
        </g>
      );
    default:
      return null;
  }
}

function Servo({ part, angle }: { part: CircuitPart; angle?: number | null }) {
  const hub = { x: SERVO.w / 2 - 0.55, y: 0 };
  const turn = (angle ?? 90) - 90;
  const padColor: Record<string, string> = { signal: '#f97316', '+': '#d62828', '−': '#5b3a1a' };
  return (
    <g transform={deskTurn(part)}>
      <rect x={-SERVO.w / 2} y={-SERVO.h / 2} width={SERVO.w} height={SERVO.h} rx={0.08} fill="#2f6fd0" />
      <rect x={-SERVO.w / 2 - 0.25} y={-0.12} width={0.25} height={0.24} fill="#2f6fd0" />
      <rect x={SERVO.w / 2} y={-0.12} width={0.25} height={0.24} fill="#2f6fd0" />
      <text x={-0.3} y={0.05} fontSize={0.22} fill="#dbe8ff" textAnchor="middle" fontFamily="ui-sans-serif, system-ui" fontWeight={700}>
        SERVO
      </text>
      <rect x={-SERVO.w / 2 + 0.2} y={-SERVO.h / 2 - 0.45} width={3 * PITCH + 0.1} height={0.3} rx={0.03} fill="#1c1c1c" />
      {Object.entries(deskPads({ kind: 'servo' })).map(([pad, p]) => (
        <g key={pad}>
          <line x1={p.x} y1={p.y} x2={p.x} y2={-SERVO.h / 2} stroke={padColor[pad]} strokeWidth={0.06} />
          <circle cx={p.x} cy={p.y} r={0.06} fill="#000" />
        </g>
      ))}
      <g transform={`rotate(${turn} ${hub.x} ${hub.y})`} opacity={angle === null ? 0.7 : 1}>
        <path d={`M${hub.x - 0.12} ${hub.y} L${hub.x - 0.06} ${hub.y - 0.95} h0.12 L${hub.x + 0.12} ${hub.y} z`} fill="#f3f3f3" stroke="#bbb" strokeWidth={0.02} />
        <circle cx={hub.x} cy={hub.y} r={0.2} fill="#f3f3f3" stroke="#bbb" strokeWidth={0.02} />
      </g>
    </g>
  );
}

/** A gold pad on a desk part's right edge, with its name beside it. */
function EdgePad({ at, name, ink }: { at: Pt; name: string; ink: string }) {
  return (
    <g>
      <circle cx={at.x} cy={at.y} r={0.09} fill="#d9b44a" />
      <circle cx={at.x} cy={at.y} r={0.045} fill="#222" />
      <text x={at.x - 0.16} y={at.y} fontSize={0.15} fontWeight={600} fill={ink} textAnchor="end" dominantBaseline="central" fontFamily="ui-sans-serif, system-ui">
        {name}
      </text>
    </g>
  );
}

/** The HC-SR04: one eye sends a ping too high to hear, the other listens for it to come back. */
function Sonar({ part, cm }: { part: CircuitPart; cm?: number }) {
  const eye = (y: number) => (
    <g>
      <circle cx={-0.1} cy={y} r={0.8} fill="#c9ccd0" stroke="#8b9096" strokeWidth={0.03} />
      <circle cx={-0.1} cy={y} r={0.62} fill="#33363b" />
      <circle cx={-0.1} cy={y} r={0.62} fill="none" stroke="#4b4f56" strokeWidth={0.05} strokeDasharray="0.06 0.06" />
    </g>
  );
  return (
    <g transform={deskTurn(part)}>
      <rect x={-SONAR.w / 2} y={-SONAR.h / 2} width={SONAR.w} height={SONAR.h} rx={0.1} fill="#1f5fbf" stroke="#174a96" strokeWidth={0.03} />
      {eye(-1.38)}
      {eye(1.38)}
      {cm !== undefined && (
        <text x={-0.42} y={0} fontSize={0.24} fontWeight={700} fill="#dbe8ff" textAnchor="middle" dominantBaseline="central" fontFamily="ui-sans-serif, system-ui">
          {Math.round(cm)} cm
        </text>
      )}
      {Object.entries(deskPads({ kind: 'ultrasonic' })).map(([pad, p]) => (
        <EdgePad key={pad} at={p} name={pad} ink="#dbe8ff" />
      ))}
    </g>
  );
}

/** How long one turn of the propeller takes on screen, in seconds: 4 turns a second at full speed. */
const spinSeconds = (speed: number) => Math.min(8, 0.25 / Math.max(0.03, Math.abs(speed)));

function Motor({ part, speed }: { part: CircuitPart; speed?: number | null }) {
  const board = MOTOR_BOARD;
  const hub = MOTOR_HUB;
  const spinning = !!speed && Math.abs(speed) > 0.01;
  const foot = board.y + board.h - 0.1;
  return (
    <g transform={deskTurn(part)}>
      {/* the driver board, with its chip */}
      <rect x={board.x} y={board.y} width={board.w} height={board.h} rx={0.1} fill="#b3262b" stroke="#8a1c21" strokeWidth={0.03} />
      <rect x={board.x + 0.2} y={board.y + 0.75} width={1.15} height={0.7} rx={0.04} fill="#1d1d1d" />
      <text x={board.x + 0.775} y={board.y + 1.1} fontSize={0.2} fill="#bbb" textAnchor="middle" dominantBaseline="central" fontFamily="ui-sans-serif, system-ui" fontWeight={700}>
        DRIVER
      </text>
      {Object.entries(deskPads({ kind: 'motor' })).map(([pad, p]) => (
        <EdgePad key={pad} at={p} name={pad} ink="#ffe3e3" />
      ))}
      {/* the two wires from the board to the motor */}
      <path d={`M-0.75 ${foot} C-0.75 ${foot + 0.4} -0.55 ${hub.y - 1.0} -0.45 ${hub.y - 0.6}`} fill="none" stroke="#d62828" strokeWidth={0.07} />
      <path d={`M-0.5 ${foot} C-0.5 ${foot + 0.4} -0.35 ${hub.y - 1.0} -0.25 ${hub.y - 0.7}`} fill="none" stroke="#1b1b1b" strokeWidth={0.07} />
      {/* the motor, seen from its shaft end */}
      <circle cx={hub.x} cy={hub.y} r={0.78} fill="#c9ccd0" stroke="#8b9096" strokeWidth={0.03} />
      <circle cx={hub.x} cy={hub.y} r={0.3} fill="#e7e9ec" stroke="#8b9096" strokeWidth={0.02} />
      <g transform={`translate(${hub.x} ${hub.y})`} opacity={speed === null ? 0.7 : 1}>
        <g className={spinning ? 'sim-spin' : undefined} style={spinning ? { animationDuration: `${spinSeconds(speed!)}s`, animationDirection: speed! < 0 ? 'reverse' : 'normal' } : undefined}>
          {/* an unseen circle keeps the middle of the blades at the shaft, whatever way they point */}
          <circle r={1.08} fill="none" />
          {[0, 120, 240].map((a) => (
            <path key={a} d="M0 0 C0.35 -0.25 0.55 -0.8 0.12 -1.05 C-0.2 -0.85 -0.15 -0.35 0 0 Z" fill="#f2c230" stroke="#b98b2e" strokeWidth={0.02} transform={`rotate(${a})`} />
          ))}
          <circle r={0.14} fill="#5b6170" />
        </g>
      </g>
    </g>
  );
}

function Lcd({ part, view, rows }: { part: CircuitPart; view?: LcdView; rows?: [string, string] }) {
  const screen = { x: -LCD.w / 2 + 0.6, y: -LCD.h / 2 + 1.3, w: LCD.w - 1.2, h: 1.75 };
  const lit = view?.backlight;
  const text = view?.text === 'ok' ? rows : view?.text === 'garbage' ? (['█'.repeat(16), '█'.repeat(16)] as [string, string]) : undefined;
  return (
    <g transform={deskTurn(part)}>
      <rect x={-LCD.w / 2} y={-LCD.h / 2} width={LCD.w} height={LCD.h} rx={0.1} fill="#1e7a3a" />
      <rect x={screen.x - 0.2} y={screen.y - 0.2} width={screen.w + 0.4} height={screen.h + 0.4} rx={0.05} fill="#141414" />
      <rect x={screen.x} y={screen.y} width={screen.w} height={screen.h} fill={lit ? '#8fd14f' : view?.power ? '#5c7a3a' : '#3e4a35'} />
      {text && (
        <g fontFamily="ui-monospace, Menlo, monospace" fontSize={0.6} fill="#13260b" opacity={view?.faint ? 0.25 : 0.9}>
          {text.map((row, i) => (
            <text key={i} x={screen.x + 0.12} y={screen.y + 0.68 + i * 0.75} textLength={screen.w - 0.24} lengthAdjust="spacingAndGlyphs" xmlSpace="preserve">
              {row.padEnd(16, ' ')}
            </text>
          ))}
        </g>
      )}
      {Object.entries(deskPads({ kind: 'lcd' })).map(([pad, p]) => (
        <g key={pad}>
          <circle cx={p.x} cy={p.y} r={0.09} fill="#d9b44a" />
          <circle cx={p.x} cy={p.y} r={0.045} fill="#222" />
          <text x={p.x} y={p.y + 0.18} fontSize={0.11} fill="#cfe9d5" textAnchor="end" transform={`rotate(-90 ${p.x} ${p.y + 0.18})`} dominantBaseline="middle" fontFamily="ui-sans-serif, system-ui">
            {pad}
          </text>
        </g>
      ))}
    </g>
  );
}

/**
 * How a colour LED looks: its hue at full strength, and how bright it looks (0–1).
 * A dim red is still red, just less of it.
 */
export function pixelLook(color: number): { hue: string; level: number } {
  const r = (color >> 16) & 0xff;
  const g = (color >> 8) & 0xff;
  const b = color & 0xff;
  const top = Math.max(r, g, b);
  if (top === 0) return { hue: '#000000', level: 0 };
  const k = 255 / top;
  // The eye sees a dim LED as brighter than its share of the light: 20 % looks about half as bright.
  return { hue: hex((Math.round(r * k) << 16) | (Math.round(g * k) << 8) | Math.round(b * k)), level: Math.sqrt(top / 255) };
}

/** One 5050 colour LED, lit in its colour. */
function Pixel({ at, color }: { at: Pt; color: number }) {
  const { hue, level } = pixelLook(color);
  const { x, y } = at;
  return (
    <g>
      <rect x={x - 0.25} y={y - 0.25} width={0.5} height={0.5} rx={0.04} fill="#eceae2" stroke="#b9b6ac" strokeWidth={0.02} />
      <circle cx={x} cy={y} r={0.17} fill="#d8d4c6" />
      {level > 0 && (
        <>
          <circle cx={x} cy={y} r={0.5} fill={hue} opacity={0.15 + 0.45 * level} filter="url(#pixel-glow)" />
          <circle cx={x} cy={y} r={0.19} fill={hue} opacity={0.55 + 0.45 * level} />
          <circle cx={x - 0.05} cy={y - 0.05} r={0.06} fill="#fff" opacity={0.25 + 0.5 * level} />
        </>
      )}
    </g>
  );
}

function PixelRing({ part, colors }: { part: CircuitPart; colors?: number[] | null }) {
  const { DOUT: out, ...lead } = deskPads(part);
  const leadColor: Record<string, string> = { GND: '#1b1b1b', DIN: '#22c55e', '5V': '#d62828' };
  const plug = -RING.w / 2 + 0.2;
  return (
    <g transform={deskTurn(part)}>
      {/* the lead, from the back of the ring to its plug */}
      {Object.entries(lead).map(([pad, p]) => (
        <path key={pad} d={`M${plug + 0.15} ${p.y} C${plug + 0.9} ${p.y} ${RING_C.x - RING_R - 0.3} ${p.y * 0.5} ${RING_C.x - RING_R + 0.25} ${p.y * 0.5}`} fill="none" stroke={leadColor[pad]} strokeWidth={0.07} />
      ))}
      <rect x={plug - 0.2} y={-0.42} width={0.4} height={0.84} rx={0.05} fill="#f2f2ee" stroke="#b9b6ac" strokeWidth={0.02} />
      {Object.entries(lead).map(([pad, p]) => (
        <g key={pad}>
          <circle cx={p.x} cy={p.y} r={0.07} fill="#222" />
          <text x={p.x - 0.28} y={p.y + 0.01} fontSize={0.12} textAnchor="end" fill="currentColor" className="text-muted-foreground" dominantBaseline="middle" fontFamily="ui-sans-serif, system-ui">
            {pad}
          </text>
        </g>
      ))}
      <circle cx={RING_C.x} cy={RING_C.y} r={RING_R - 0.42} fill="none" stroke="#1b1d22" strokeWidth={0.84} />
      <circle cx={RING_C.x} cy={RING_C.y} r={RING_R} fill="none" stroke="#0c0d10" strokeWidth={0.03} />
      <circle cx={RING_C.x} cy={RING_C.y} r={RING_R - 0.84} fill="none" stroke="#0c0d10" strokeWidth={0.03} />
      {Array.from({ length: PIXEL_COUNT }, (_, i) => (
        <Pixel key={i} at={onRing(i)} color={colors?.[i] ?? 0} />
      ))}
      <PixelPad at={out} name="DO" />
    </g>
  );
}

/** A gold solder pad with its name beside it, on a stick, strip or ring. */
function PixelPad({ at, name, left, ink = '#c9ccd3' }: { at: Pt; name: string; left?: boolean; ink?: string }) {
  return (
    <g>
      <rect x={at.x - 0.1} y={at.y - 0.09} width={0.2} height={0.18} rx={0.03} fill="#d9b44a" />
      <circle cx={at.x} cy={at.y} r={0.045} fill="#222" />
      <text x={at.x + (left ? -0.17 : 0.17)} y={at.y + 0.01} fontSize={0.11} fill={ink} textAnchor={left ? 'end' : 'start'} dominantBaseline="middle" fontFamily="ui-sans-serif, system-ui">
        {name}
      </text>
    </g>
  );
}

/** A stick, or a strip of any length. */
function PixelStick({ part, colors }: { part: CircuitPart; colors?: number[] | null }) {
  const pads = deskPads(part);
  const bar = pixelBar(part);
  const strip = part.shape === 'strip';
  return (
    <g transform={deskTurn(part)}>
      <rect x={-bar.w / 2} y={-bar.h / 2} width={bar.w} height={bar.h} rx={0.06} fill={strip ? '#f1f0ea' : '#1b1d22'} stroke={strip ? '#c9c6bb' : '#0c0d10'} strokeWidth={0.03} />
      {strip && (
        <>
          {/* the copper tracks a strip has along each edge */}
          <rect x={-bar.w / 2 + 0.5} y={-bar.h / 2 + 0.08} width={bar.w - 1} height={0.06} fill="#d9b44a" opacity={0.6} />
          <rect x={-bar.w / 2 + 0.5} y={bar.h / 2 - 0.14} width={bar.w - 1} height={0.06} fill="#d9b44a" opacity={0.6} />
        </>
      )}
      {Object.entries(pads).map(([pad, p]) => (
        <PixelPad key={pad} at={p} name={pad === 'DOUT' ? 'DO' : pad} left={pad === 'DOUT'} ink={strip ? '#4a4d55' : undefined} />
      ))}
      {Array.from({ length: bar.count }, (_, i) => (
        <Pixel key={i} at={{ x: bar.x(i), y: 0 }} color={colors?.[i] ?? 0} />
      ))}
    </g>
  );
}

// ── Wires ─────────────────────────────────────────────────────────────
/** A wire from a to b with a gentle bend, like a jumper wire lying on the desk. */
export function wirePath(a: Pt, b: Pt) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const bend = Math.min(0.6, len * 0.12);
  const mx = (a.x + b.x) / 2 - (dy / len) * bend;
  const my = (a.y + b.y) / 2 + (dx / len) * bend;
  return `M${a.x} ${a.y} Q${mx} ${my} ${b.x} ${b.y}`;
}

/** Radial gradients for lit LEDs. */
export function GlowDefs() {
  return (
    <defs>
      {Object.entries(LED_FILL).map(([name, c]) => (
        <radialGradient key={name} id={`glow-${name}`}>
          <stop offset="0%" stopColor={c.on} stopOpacity={0.9} />
          <stop offset="100%" stopColor={c.on} stopOpacity={0} />
        </radialGradient>
      ))}
      <filter id="pixel-glow" x="-1" y="-1" width="3" height="3">
        <feGaussianBlur stdDeviation={0.14} />
      </filter>
    </defs>
  );
}
