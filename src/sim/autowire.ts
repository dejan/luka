/**
 * "Assemble it for me": builds a correct circuit, the way the kit book does it,
 * for the parts a program uses. Kids can copy it onto a real breadboard.
 */
import {
  BB_COLS,
  BB_X,
  BB_W,
  BB_D,
  type Circuit,
  type CircuitPart,
  type Hole,
  holeExists,
  holeRef,
  legHoles,
  newId,
  padRef,
  pixelBar,
  RING,
  unoPinName,
  type Wire,
} from './circuit';
import { pixelChain, type Part } from './parts';

export const WIRE = {
  red: 0xd62828,
  black: 0x1b1b1b,
  signal: [0xf97316, 0x22c55e, 0x3b82f6, 0xeab308, 0xa855f7, 0x06b6d4, 0xec4899, 0x84cc16],
};

// Rows (see circuit.ts): 0 top +, 1 top −, 2–6 a–e, 7–11 f–j, 12 bottom −, 13 bottom +.
const TOP_PLUS = 0;
const TOP_GND = 1;
const BOTTOM_GND = 12;
const BOTTOM_PLUS = 13;

export function autoCircuit(parts: Part[], analogOffset = 14): Circuit {
  return autoCircuitReport(parts, analogOffset).circuit;
}

/**
 * The circuit, and the parts there was no room for. Parts go along the breadboard one
 * after the other. When that runs past its end, they are packed closer instead: the ones
 * for the top half (LEDs, buzzers) and the ones for the bottom half (knobs, sensors, the
 * IR receiver) side by side. What still doesn't fit is left out, never put past the end.
 */
export function autoCircuitReport(parts: Part[], analogOffset = 14): { circuit: Circuit; leftOut: Part[] } {
  const roomy = build(parts, analogOffset, false);
  return roomy.leftOut.length ? build(parts, analogOffset, true) : roomy;
}

function build(parts: Part[], analogOffset: number, packed: boolean): { circuit: Circuit; leftOut: Part[] } {
  const circuit: Circuit = { parts: [], wires: [] };
  const leftOut: Part[] = [];
  const used = new Set<string>();
  let signalColor = 0;
  const nextColor = () => WIRE.signal[signalColor++ % WIRE.signal.length];

  const wire = (a: string, b: string, color: number) => {
    const w: Wire = { id: newId('wire'), a, b, color };
    circuit.wires.push(w);
    if (a.startsWith('bb:')) used.add(a);
    if (b.startsWith('bb:')) used.add(b);
  };
  const part = (p: Omit<CircuitPart, 'id'>) => {
    const full = { ...p, id: newId(p.kind) } as CircuitPart;
    circuit.parts.push(full);
    return full;
  };
  const take = (h: Hole) => {
    used.add(holeRef(h));
    return h;
  };
  /** The free rail hole nearest a column (rails skip every sixth hole). */
  const railHole = (row: number, near: number): Hole => {
    for (let d = 0; d < BB_COLS; d++) {
      for (const c of [near + d, near - d]) {
        if (holeExists(c, row) && !used.has(holeRef({ c, r: row }))) return take({ c, r: row });
      }
    }
    return { c: near, r: row };
  };
  /** Something takes 5V from a rail: only then does the Uno's 5V pin get a wire. */
  let needsPlus = false;
  const toRail = (from: Hole, row: number) => {
    const plus = row === TOP_PLUS || row === BOTTOM_PLUS;
    if (plus) needsPlus = true;
    wire(holeRef(take(from)), holeRef(railHole(row, from.c)), plus ? WIRE.red : WIRE.black);
  };
  const toPin = (pin: number, h: Hole) => wire(`uno:${unoPinName(pin, analogOffset)}`, holeRef(take(h)), nextColor());
  const resistor = (ohms: number, at: Hole, to: Hole) => {
    take(at);
    take(to);
    part({ kind: 'resistor', ohms, at, to });
  };
  const legsTaken = (p: CircuitPart) => {
    for (const h of legHolesOf(p)) take(h);
  };

  // Where the next part goes, in each half of the breadboard. Unless packed, both move together.
  let top = 2;
  let bottom = 2;
  let topRails = { plus: false, gnd: false };
  /** How many columns each part's legs, resistor and wires take, and which half they are in. */
  const SPACE = {
    led: { half: 'top', used: 5, step: packed ? 5 : 6 },
    rgb: { half: 'both', used: 4, step: packed ? 5 : 6 },
    tilt: { half: 'bottom', used: 3, step: packed ? 4 : 5 },
    buzzer: { half: 'top', used: 4, step: packed ? 5 : 6 },
    button: { half: 'both', used: 3, step: packed ? 4 : 5 },
    sensor: { half: 'bottom', used: 3, step: packed ? 4 : 5 },
    ir: { half: 'bottom', used: 3, step: packed ? 4 : 5 },
  } as const;

  for (const p of parts) {
    if (p.kind === 'servo' || p.kind === 'lcd' || p.kind === 'pixels' || p.kind === 'ultrasonic' || p.kind === 'motor') continue;
    const space = SPACE[p.kind];
    const half = packed ? space.half : 'both';
    const c = half === 'top' ? top : half === 'bottom' ? bottom : Math.max(top, bottom);
    // The last two columns are kept for the wires that join the rails.
    if (c + space.used > BB_COLS - 2) {
      leftOut.push(p);
      continue;
    }
    if (half !== 'bottom') top = c + space.step;
    if (half !== 'top') bottom = c + space.step;
    switch (p.kind) {
      case 'led': {
        // pin → + leg (long); − leg (short) → 220 Ω → a wire to the top GND rail
        legsTaken(part({ kind: 'led', color: p.color, at: { c, r: 4 } }));
        toPin(p.pin, { c, r: 2 });
        resistor(220, { c: c + 1, r: 3 }, { c: c + 4, r: 3 });
        toRail({ c: c + 4, r: 2 }, TOP_GND);
        topRails.gnd = true;
        break;
      }
      case 'rgb': {
        // Each color leg → a 220 Ω resistor across the middle gap → its pin; the long leg (−) → the top GND rail
        legsTaken(part({ kind: 'rgb', at: { c, r: 4 } }));
        const legs = [['R', c, WIRE.signal[0]], ['G', c + 2, WIRE.signal[1]], ['B', c + 3, WIRE.signal[2]]] as const;
        for (const [leg, col, color] of legs) {
          resistor(220, { c: col, r: 6 }, { c: col, r: 8 });
          wire(`uno:${unoPinName(p.pins[leg], analogOffset)}`, holeRef(take({ c: col, r: 10 })), color);
        }
        toRail({ c: c + 1, r: 2 }, TOP_GND);
        topRails.gnd = true;
        break;
      }
      case 'tilt': {
        legsTaken(part({ kind: 'tilt', at: { c, r: 8 } }));
        toPin(p.pin, { c: c + 2, r: 7 });
        if (p.pullup) {
          // INPUT_PULLUP: standing up joins the pin to GND
          toRail({ c, r: 10 }, BOTTOM_GND);
        } else {
          // wired like the kit's button: standing up joins the pin to 5V; a 10k resistor holds it at GND when tilted
          toRail({ c, r: 10 }, BOTTOM_PLUS);
          resistor(10000, { c: c + 2, r: 10 }, railHole(BOTTOM_GND, c + 2));
        }
        break;
      }
      case 'buzzer': {
        legsTaken(part({ kind: 'buzzer', at: { c, r: 4 } }));
        toPin(p.pin, { c, r: 2 });
        toRail({ c: c + 3, r: 2 }, TOP_GND);
        topRails.gnd = true;
        break;
      }
      case 'button': {
        // straddles the middle gap: side 1 in column c, side 2 in column c+2
        legsTaken(part({ kind: 'button', at: { c, r: 6 } }));
        toPin(p.pin, { c: c + 2, r: 2 });
        if (p.pullup) {
          // INPUT_PULLUP: pressing joins the pin to GND
          toRail({ c, r: 3 }, TOP_GND);
          topRails.gnd = true;
        } else {
          // kit wiring: pressing joins the pin to 5V; a 10k resistor holds it at GND otherwise
          toRail({ c, r: 3 }, TOP_PLUS);
          topRails.plus = true;
          resistor(10000, { c: c + 2, r: 10 }, railHole(BOTTOM_GND, c + 2));
        }
        break;
      }
      case 'sensor': {
        if (p.sensor === 'LIGHT') {
          // 5V → light sensor → pin row, with a 10k resistor from that row to GND
          legsTaken(part({ kind: 'ldr', at: { c, r: 8 } }));
          toRail({ c, r: 10 }, BOTTOM_PLUS);
          toPin(p.pin, { c: c + 2, r: 7 });
          resistor(10000, { c: c + 2, r: 10 }, railHole(BOTTOM_GND, c + 2));
        } else {
          // knob: outside legs to 5V and GND, middle to the pin. TMP36: +, out, −.
          legsTaken(part({ kind: p.sensor === 'POT' ? 'pot' : 'tmp36', at: { c, r: 8 } }));
          toRail({ c, r: 10 }, BOTTOM_PLUS);
          toPin(p.pin, { c: c + 1, r: 7 });
          toRail({ c: c + 2, r: 10 }, BOTTOM_GND);
        }
        break;
      }
      case 'ir': {
        legsTaken(part({ kind: 'ir', at: { c, r: 8 } }));
        toPin(p.pin, { c, r: 7 });
        toRail({ c: c + 1, r: 10 }, BOTTOM_PLUS);
        toRail({ c: c + 2, r: 10 }, BOTTOM_GND);
        break;
      }
      default:
        break;
    }
  }

  const servos = parts.filter((p) => p.kind === 'servo');
  servos.forEach((p, i) => {
    if (p.kind !== 'servo') return;
    const s = part({ kind: 'servo', pos: { x: BB_X + 2 + i * 4, z: BB_D + 1.8 } });
    wire(padRef(s.id, 'signal'), `uno:${unoPinName(p.pin, analogOffset)}`, 0xf97316);
    wire(padRef(s.id, '+'), holeRef(railHole(BOTTOM_PLUS, 2 + i * 15)), WIRE.red);
    needsPlus = true;
    wire(padRef(s.id, '−'), holeRef(railHole(BOTTOM_GND, 2 + i * 15)), 0x5b3a1a);
  });

  // Distance sensors and the motor stand in a row after the servos, in front of the breadboard.
  let deskX = servos.length ? BB_X + 2 + (servos.length - 1) * 4 + 2 : BB_X + 0.4;
  const onDesk = (kind: 'ultrasonic' | 'motor', width: number) => {
    const made = part({ kind, pos: { x: deskX + width / 2, z: BB_D + 1.8 } });
    // power goes straight across to the rail: the sensor's pins are in its middle, the driver board's at its start
    const near = Math.round((deskX + (kind === 'motor' ? 0.5 : width / 2) - BB_X - 0.4) / 0.254);
    deskX += width + 0.5;
    wire(padRef(made.id, kind === 'motor' ? '5V' : 'VCC'), holeRef(railHole(BOTTOM_PLUS, near)), WIRE.red);
    wire(padRef(made.id, 'GND'), holeRef(railHole(BOTTOM_GND, near)), WIRE.black);
    needsPlus = true;
    return (pad: string, pin: number) => wire(padRef(made.id, pad), `uno:${unoPinName(pin, analogOffset)}`, nextColor());
  };
  for (const p of parts) {
    if (p.kind === 'ultrasonic') {
      const toPad = onDesk('ultrasonic', 4.5);
      toPad('Trig', p.trig);
      toPad('Echo', p.echo);
    } else if (p.kind === 'motor') {
      const toPad = onDesk('motor', 4.6);
      toPad('EN', p.pins.EN);
      toPad('IN1', p.pins.IN1);
      toPad('IN2', p.pins.IN2);
    }
  }

  // Color LEDs lie beside the Uno's digital pins, so the data wire is short; power comes from the top rails.
  // A chain stands in a row, each one's DIN end nearest the Uno and wired to the DOUT of the one before.
  let pixelsX = 3.4;
  let railCol = 0;
  parts.forEach((p) => {
    if (p.kind !== 'pixels') return;
    const color = nextColor();
    let prev: CircuitPart | null = null;
    for (const link of pixelChain(p)) {
      const ring = link.shape === 'ring';
      // a bar's DIN end lines up with the stick's, however long it is; the ring sits where it always has
      const z = ring ? -3.6 : -0.5 - pixelBar(link).w / 2;
      const s = part({ kind: 'pixels', ...link, pos: { x: pixelsX, z } });
      pixelsX -= ring ? RING.h + 0.2 : 1.6;
      wire(padRef(s.id, 'DIN'), prev ? padRef(prev.id, 'DOUT') : `uno:${unoPinName(p.pin, analogOffset)}`, color);
      wire(padRef(s.id, '5V'), holeRef(railHole(TOP_PLUS, railCol)), WIRE.red);
      wire(padRef(s.id, 'GND'), holeRef(railHole(TOP_GND, railCol)), WIRE.black);
      railCol++;
      prev = s;
    }
    topRails = { plus: true, gnd: true };
    needsPlus = true;
  });

  const lcdPart = parts.find((p) => p.kind === 'lcd');
  if (lcdPart && lcdPart.kind === 'lcd') {
    const l = part({ kind: 'lcd', pos: { x: BB_X + BB_W / 2, z: -4.6 } });
    const near = Math.floor(BB_COLS / 2);
    for (const pad of ['VSS', 'V0', 'RW', 'K']) wire(padRef(l.id, pad), holeRef(railHole(TOP_GND, near)), WIRE.black);
    for (const pad of ['VDD', 'A']) wire(padRef(l.id, pad), holeRef(railHole(TOP_PLUS, near)), WIRE.red);
    const pins = lcdPart.pins;
    for (const [pad, pin] of [['RS', pins.RS], ['E', pins.EN], ['D4', pins.D4], ['D5', pins.D5], ['D6', pins.D6], ['D7', pins.D7]] as const) {
      wire(padRef(l.id, pad), `uno:${unoPinName(pin, analogOffset)}`, nextColor());
    }
    topRails = { plus: true, gnd: true };
    needsPlus = true;
  }

  if (circuit.parts.length > 0) {
    // The Uno's 5V and GND go to the bottom rails, which are right next to its power pins.
    // LEDs and buzzers only need GND, so a circuit of just those has no red wire.
    wire('uno:GND1', holeRef(railHole(BOTTOM_GND, 0)), WIRE.black);
    if (needsPlus) wire('uno:5V', holeRef(railHole(BOTTOM_PLUS, 0)), WIRE.red);
    // Bridges from the bottom rails to the top ones, at the far right end.
    const end = Math.min(BB_COLS - 2, Math.max(top, bottom) + 1);
    if (topRails.gnd) wire(holeRef(railHole(BOTTOM_GND, end)), holeRef(railHole(TOP_GND, end)), WIRE.black);
    if (topRails.plus) wire(holeRef(railHole(BOTTOM_PLUS, end - 1)), holeRef(railHole(TOP_PLUS, end - 1)), WIRE.red);
  }
  return { circuit, leftOut };
}

const legHolesOf = (p: CircuitPart) => legHoles(p).map((l) => l.hole);

/**
 * One more of a color LED part (a ring after a ring), put down beside the end of its chain
 * and wired on, the way you'd solder a second ring on: its DIN to the last one's DOUT, its
 * 5V and GND to the last one's. Returns the new circuit and the new part's id.
 */
export function chainAnother(circuit: Circuit, id: string): { circuit: Circuit; added: string } | null {
  const byId = new Map(circuit.parts.map((p) => [p.id, p]));
  let last = byId.get(id);
  if (last?.kind !== 'pixels' || !last.pos) return null;
  // Walk to the end of the chain: from each DOUT, the wire to the next one's DIN.
  const seen = new Set<string>();
  for (;;) {
    seen.add(last.id);
    const out = padRef(last.id, 'DOUT');
    const next = circuit.wires
      .map((w) => (w.a === out ? w.b : w.b === out ? w.a : null))
      .map((end) => (end?.startsWith('pad:') && end.endsWith(':DIN') ? byId.get(end.split(':')[1]) : undefined))
      .find((p) => p?.kind === 'pixels' && p.pos && !seen.has(p.id));
    if (!next) break;
    last = next;
  }
  const from = last;
  const step = from.shape === 'ring' ? RING.h + 0.2 : 1.6;
  const pos = { x: from.pos!.x - step, z: from.pos!.z };
  // Step past anything already on the desk there.
  for (let i = 0; i < 40 && circuit.parts.some((p) => p.pos && Math.abs(p.pos.x - pos.x) < step - 0.1 && Math.abs(p.pos.z - pos.z) < 2); i++) pos.x -= step;
  const added: CircuitPart = { id: newId('pixels'), kind: 'pixels', pos, ...(from.shape ? { shape: from.shape } : {}), ...(from.count ? { count: from.count } : {}) };
  const din = padRef(from.id, 'DIN');
  const dataColor = circuit.wires.find((w) => w.a === din || w.b === din)?.color ?? WIRE.signal[1];
  const wires: Wire[] = [
    { id: newId('wire'), a: padRef(added.id, 'DIN'), b: padRef(from.id, 'DOUT'), color: dataColor },
    { id: newId('wire'), a: padRef(added.id, '5V'), b: padRef(from.id, '5V'), color: WIRE.red },
    { id: newId('wire'), a: padRef(added.id, 'GND'), b: padRef(from.id, 'GND'), color: WIRE.black },
  ];
  return { circuit: { parts: [...circuit.parts, added], wires: [...circuit.wires, ...wires] }, added: added.id };
}
