/**
 * The circuit the user builds in the simulator: parts pushed into breadboard
 * holes and jumper wires between holes, Uno header pins and part pads.
 * Plain data, so it can be saved in the project file.
 */
import type { LedColor } from './parts';

/** The first analog pin's number: A0 is pin 14 on an Uno. */
export function analogPinOffset(fqbn: string) {
  if (fqbn.includes(':mega')) return 54;
  if (fqbn.includes(':leonardo')) return 18;
  return 14;
}

export const PITCH = 0.254; // 0.1 inch, the spacing of header pins and breadboard holes (cm)

// ── The breadboard grid ───────────────────────────────────────────────
// Columns run left to right. The 14 hole rows, from the far edge to the near one:
//   0 top + rail, 1 top − rail, 2–6 rows a–e, 7–11 rows f–j, 12 bottom − rail, 13 bottom + rail.
export const BB_COLS = 46;
export const BB_X = 8.2; // where the breadboard starts, left of column 0
export const BB_D = 5.5;
export const BB_W = 0.8 + (BB_COLS - 1) * PITCH;
export const ROW_COUNT = 14;
export const ROW_NAMES = ['+', '−', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', '−', '+'];
export const ROW_Z = [0.35, 0.35 + PITCH, ...[0, 1, 2, 3, 4].map((r) => 1.25 + r * PITCH), ...[0, 1, 2, 3, 4].map((r) => 3.0 + r * PITCH), BB_D - 0.6, BB_D - 0.6 + PITCH];
export const colX = (c: number) => BB_X + 0.4 + c * PITCH;
export const isRailRow = (r: number) => r <= 1 || r >= 12;
/** Rail strips leave out every sixth hole, like a real breadboard. */
export const holeExists = (c: number, r: number) =>
  c >= 0 && c < BB_COLS && r >= 0 && r < ROW_COUNT && !(isRailRow(r) && c % 6 === 5);

// ── The Uno's header pins ─────────────────────────────────────────────
export const BOARD_W = 6.86;
export const BOARD_D = 5.34;
export const DIGITAL_Z = 0.25;
export const POWER_Z = BOARD_D - 0.25;
export const digitalPinX = (pin: number) =>
  pin <= 7 ? 6.35 - pin * PITCH : 6.35 - 7 * PITCH - 0.406 - (pin - 8) * PITCH;
export const analogPinX = (ch: number) => 5.08 + ch * PITCH;
/** Every header socket a wire can go into, with where it is (x, z on the board). */
export const UNO_PINS: Record<string, { x: number; z: number; label: string }> = (() => {
  const pins: Record<string, { x: number; z: number; label: string }> = {};
  for (let d = 0; d <= 13; d++) pins[`D${d}`] = { x: digitalPinX(d), z: DIGITAL_Z, label: `pin ${d}` };
  pins.GND3 = { x: digitalPinX(13) - PITCH, z: DIGITAL_Z, label: 'GND' };
  pins.AREF = { x: digitalPinX(13) - 2 * PITCH, z: DIGITAL_Z, label: 'AREF' };
  ['IOREF', 'RESET', '3V3', '5V', 'GND1', 'GND2', 'VIN'].forEach((name, i) => {
    pins[name] = { x: 2.79 + (i + 1) * PITCH, z: POWER_Z, label: name.replace(/\d$/, '').replace('3V', '3.3V') };
  });
  for (let a = 0; a < 6; a++) pins[`A${a}`] = { x: analogPinX(a), z: POWER_Z, label: `A${a}` };
  return pins;
})();
/** The Uno header name for a program pin number (14 → A0 on an Uno). */
export const unoPinName = (pin: number, analogOffset = 14) => (pin >= analogOffset ? `A${pin - analogOffset}` : `D${pin}`);

// ── Parts ─────────────────────────────────────────────────────────────
export type PartKind =
  | 'led'
  | 'rgb'
  | 'resistor'
  | 'button'
  | 'tilt'
  | 'pot'
  | 'ldr'
  | 'tmp36'
  | 'buzzer'
  | 'ir'
  | 'servo'
  | 'lcd'
  | 'pixels'
  | 'ultrasonic'
  | 'motor';
export type Hole = { c: number; r: number };
export type PixelShape = 'stick' | 'ring' | 'strip';

export type CircuitPart = {
  id: string;
  kind: PartKind;
  /** Breadboard parts: the hole of the first leg. */
  at?: Hole;
  /** Turned a quarter turn: the legs go down the rows instead of along them. */
  turned?: boolean;
  /** Resistors: the hole of the second leg (resistors bend to fit). */
  to?: Hole;
  color?: LedColor;
  ohms?: number;
  /** Servo, LCD and LED stick or ring sit on the desk, with wire pads: where they are (cm). */
  pos?: { x: number; z: number };
  /** Color LEDs: 8 in a row on a stick (the default), 8 around a ring, or a strip of any length. */
  shape?: PixelShape;
  /** An LED strip: how many LEDs it has. */
  count?: number;
};

export type Wire = { id: string; a: string; b: string; color: number };
export type Circuit = { parts: CircuitPart[]; wires: Wire[] };
export const emptyCircuit = (): Circuit => ({ parts: [], wires: [] });

/** The legs of each breadboard part, as column offsets from `at` (rows, when turned). */
export const LEGS: Partial<Record<PartKind, { name: string; dc: number; dr: number }[]>> = {
  led: [{ name: '+', dc: 0, dr: 0 }, { name: '−', dc: 1, dr: 0 }],
  // An RGB LED is three LEDs in one, sharing the − leg (the longest one, second in the row).
  rgb: [{ name: 'R', dc: 0, dr: 0 }, { name: '−', dc: 1, dr: 0 }, { name: 'G', dc: 2, dr: 0 }, { name: 'B', dc: 3, dr: 0 }],
  ldr: [{ name: '1', dc: 0, dr: 0 }, { name: '2', dc: 2, dr: 0 }],
  buzzer: [{ name: '+', dc: 0, dr: 0 }, { name: '−', dc: 3, dr: 0 }],
  pot: [{ name: '1', dc: 0, dr: 0 }, { name: 'wiper', dc: 1, dr: 0 }, { name: '3', dc: 2, dr: 0 }],
  tmp36: [{ name: '+', dc: 0, dr: 0 }, { name: 'out', dc: 1, dr: 0 }, { name: '−', dc: 2, dr: 0 }],
  ir: [{ name: 'S', dc: 0, dr: 0 }, { name: '+', dc: 1, dr: 0 }, { name: '−', dc: 2, dr: 0 }],
  // A push button straddles the middle gap: legs 1a/1b are always joined, so are 2a/2b;
  // pressing joins side 1 to side 2.
  button: [{ name: '1a', dc: 0, dr: 0 }, { name: '1b', dc: 0, dr: 1 }, { name: '2a', dc: 2, dr: 0 }, { name: '2b', dc: 2, dr: 1 }],
  // A tilt switch has a little ball inside: standing up, the ball joins the two legs; tipped over, it rolls away.
  tilt: [{ name: '1', dc: 0, dr: 0 }, { name: '2', dc: 2, dr: 0 }],
};
export const TURNABLE: PartKind[] = ['led', 'ldr', 'buzzer', 'tilt'];

/** Pads on the parts that sit off the breadboard. */
export const PADS: Partial<Record<PartKind, string[]>> = {
  servo: ['signal', '+', '−'],
  lcd: ['VSS', 'VDD', 'V0', 'RS', 'RW', 'E', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'A', 'K'],
  // DOUT passes the data on, so more color LEDs can be chained after these.
  pixels: ['GND', 'DIN', '5V', 'DOUT'],
  // The HC-SR04's four pins, in the order they are on the module.
  ultrasonic: ['VCC', 'Trig', 'Echo', 'GND'],
  // A motor on its driver board: EN sets the speed, IN1 and IN2 the direction.
  motor: ['5V', 'GND', 'EN', 'IN1', 'IN2'],
};

/** Parts that sit on the desk next to the breadboard, wired by their pads, not pushed into holes. */
export const DESK_KINDS: PartKind[] = ['servo', 'lcd', 'pixels', 'ultrasonic', 'motor'];
export const isDeskPart = (kind: PartKind) => DESK_KINDS.includes(kind);

/** The pads a program's pins go to, for each desk part. */
export const SIGNAL_PADS: Partial<Record<PartKind, string[]>> = {
  servo: ['signal'],
  lcd: ['RS', 'E', 'D4', 'D5', 'D6', 'D7'],
  pixels: ['DIN'],
  ultrasonic: ['Trig', 'Echo'],
  motor: ['EN', 'IN1', 'IN2'],
};

/** The distance sensor measures from 2 cm to 4 m; a new one starts with something 30 cm away. */
export const DISTANCE = { min: 2, max: 400, start: 30 };

/** How many colour LEDs the LED stick or ring (WS2812 "NeoPixels") has, and a new program's color LEDs. */
export const PIXEL_COUNT = 8;
/** A new LED strip's length, and the most LEDs a strip, or a pin's chain, can have. */
export const STRIP_COUNT = 30;
export const MAX_PIXELS = 300;
/** How many LEDs a color LED part has. */
export const pixelCount = (part: Pick<CircuitPart, 'shape' | 'count'>) =>
  part.shape === 'strip' ? Math.max(1, Math.min(MAX_PIXELS, Math.round(part.count ?? STRIP_COUNT))) : PIXEL_COUNT;

/** Where each leg of a breadboard part goes. */
export function legHoles(part: CircuitPart): { name: string; hole: Hole }[] {
  if (part.kind === 'resistor') {
    return part.at && part.to ? [{ name: '1', hole: part.at }, { name: '2', hole: part.to }] : [];
  }
  const legs = LEGS[part.kind];
  if (!legs || !part.at) return [];
  return legs.map((l) => {
    const [dc, dr] = part.turned ? [l.dr, l.dc] : [l.dc, l.dr];
    return { name: l.name, hole: { c: part.at!.c + dc, r: part.at!.r + dr } };
  });
}

// ── Wire end names ────────────────────────────────────────────────────
// "bb:<column>:<row>" a breadboard hole, "uno:<pin>" a header socket, "pad:<part id>:<pad>" a part pad.
export const holeRef = (h: Hole) => `bb:${h.c}:${h.r}`;
export const parseHole = (ref: string): Hole | null => {
  const m = /^bb:(\d+):(\d+)$/.exec(ref);
  return m ? { c: Number(m[1]), r: Number(m[2]) } : null;
};
export const padRef = (partId: string, pad: string) => `pad:${partId}:${pad}`;

/** A friendly name for a wire end, for hover labels and hints. */
export function describeEnd(ref: string, circuit?: Circuit): string {
  const hole = parseHole(ref);
  if (hole) {
    if (isRailRow(hole.r)) return `${hole.r <= 1 ? 'top' : 'bottom'} ${ROW_NAMES[hole.r] === '+' ? '+ (5V)' : '− (GND)'} rail`;
    return `row ${hole.c + 1}${ROW_NAMES[hole.r]}`;
  }
  if (ref.startsWith('uno:')) return UNO_PINS[ref.slice(4)]?.label ?? ref.slice(4);
  if (ref.startsWith('pad:')) {
    const [, id, pad] = ref.split(':');
    const part = circuit?.parts.find((p) => p.id === id);
    return `${part ? partName(part) : 'part'} ${pad}`;
  }
  return ref;
}

export const PART_NAMES: Record<PartKind, string> = {
  led: 'LED',
  rgb: 'RGB LED',
  resistor: 'resistor',
  button: 'button',
  tilt: 'tilt switch',
  pot: 'knob',
  ldr: 'light sensor',
  tmp36: 'temperature sensor',
  buzzer: 'buzzer',
  ir: 'IR receiver',
  servo: 'servo',
  lcd: 'LCD screen',
  pixels: 'LED stick',
  ultrasonic: 'distance sensor',
  motor: 'motor',
};

/** A part's name: like PART_NAMES, but an LED ring is called a ring. */
export const partName = (part: Pick<CircuitPart, 'kind' | 'shape'>) =>
  part.kind === 'pixels' && part.shape === 'ring' ? 'LED ring' : part.kind === 'pixels' && part.shape === 'strip' ? 'LED strip' : PART_NAMES[part.kind];

let counter = 0;
export const newId = (kind: string) => `${kind}-${Date.now().toString(36)}-${(counter++).toString(36)}`;

/** Holes a new part would need, or null when it doesn't fit there or bumps into another part. */
export function canPlace(circuit: Circuit, part: CircuitPart, ignoreId?: string): boolean {
  const legs = legHoles(part);
  if (legs.length === 0) return false;
  const taken = new Set<string>();
  for (const p of circuit.parts) {
    if (p.id === ignoreId) continue;
    for (const l of legHoles(p)) taken.add(holeRef(l.hole));
  }
  for (const w of circuit.wires) {
    if (w.a.startsWith('bb:')) taken.add(w.a);
    if (w.b.startsWith('bb:')) taken.add(w.b);
  }
  return legs.every((l) => holeExists(l.hole.c, l.hole.r) && !taken.has(holeRef(l.hole)));
}

export function parseCircuit(data: unknown): Circuit | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const c = data as Partial<Circuit>;
  if (!Array.isArray(c.parts) || !Array.isArray(c.wires)) return undefined;
  return {
    parts: c.parts.filter((p) => p && typeof p.id === 'string' && typeof p.kind === 'string'),
    wires: c.wires.filter((w) => w && typeof w.a === 'string' && typeof w.b === 'string'),
  };
}

/** The size of a color LED stick, which a strip shares the width of. */
export const PIXELS = { w: 6.2, h: 1.0 };
/**
 * A stick or a strip: a bar with its input pads at the left end, DOUT at the right
 * and the LEDs in between. A real strip's LEDs are 1.7 cm apart (60 a metre); here
 * they are drawn closer, so a long one still fits on the desk.
 */
export function pixelBar(part: Pick<CircuitPart, 'shape' | 'count'>) {
  const strip = part.shape === 'strip';
  const count = pixelCount(part);
  const step = strip ? 0.7 : 0.62;
  const w = strip ? count * step + 1.5 : PIXELS.w;
  return { w, h: PIXELS.h, count, x: (i: number) => -w / 2 + 1.05 + i * step };
}
/** The 8-LED ring, 32 mm across, with its 3-wire lead ending in a plug at the left. */
export const RING = { w: 5.0, h: 3.4 };
