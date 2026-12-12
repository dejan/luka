/**
 * A schematic of the circuit, worked out from the parts and wires: what is
 * joined to what (the netlist), then where to draw it.
 *
 * It shows how the circuit works rather than where the wires physically go.
 * The Arduino is a box on the left with only the pins in use. Each pin's
 * parts run to the right in a row; a connection that fans out gets a vertical
 * trunk in the channel between two columns. 5V and GND are never drawn as
 * wires: every part that touches them gets its own little power symbol, the
 * way printed schematics do it.
 */
import { type Circuit, type CircuitPart, holeRef, legHoles, PADS, parseHole, PART_NAMES, UNO_PINS } from './circuit';

// ── The netlist ───────────────────────────────────────────────────────
export type NetKind = 'signal' | 'GND' | '5V' | '3.3V' | 'VIN';
export type Net = {
  id: string;
  kind: NetKind;
  /** "pin 7", "A0", "GND"… or '' for a connection that reaches no Arduino pin. */
  name: string;
  /** The Arduino signal pins on this net (header names: D7, A0). */
  pins: string[];
  terms: { part: string; term: string }[];
};

/** The terminals a part has in a schematic. A button's four legs are two terminals. */
export function termsOf(part: CircuitPart): string[] {
  switch (part.kind) {
    case 'resistor':
    case 'ldr':
    case 'button':
      return ['1', '2'];
    case 'led':
    case 'buzzer':
      return ['+', '−'];
    case 'pot':
      return ['1', 'wiper', '3'];
    case 'tmp36':
      return ['+', 'out', '−'];
    case 'ir':
      return ['S', '+', '−'];
    default:
      return PADS[part.kind] ?? [];
  }
}

const termKey = (part: string, term: string) => `t:${part}:${term}`;

/** What a hole, header socket or pad is joined to before any wire is added. */
function node(ref: string): string {
  const hole = parseHole(ref);
  if (hole) {
    if (hole.r === 0) return 'rail:top+';
    if (hole.r === 1) return 'rail:top-';
    if (hole.r === 12) return 'rail:bottom-';
    if (hole.r === 13) return 'rail:bottom+';
    return `strip:${hole.c}:${hole.r <= 6 ? 'top' : 'bottom'}`;
  }
  if (ref.startsWith('uno:GND')) return 'GND';
  return ref;
}

const POWER_PINS: Record<string, NetKind> = { 'uno:5V': '5V', 'uno:3V3': '3.3V', 'uno:VIN': 'VIN' };
const pinOrder = (name: string) => (name.startsWith('D') ? Number(name.slice(1)) : name.startsWith('A') && name !== 'AREF' ? 100 + Number(name.slice(1)) : 200);
const pinLabel = (name: string) => (/^D\d+$/.test(name) ? `pin ${name.slice(1)}` : (UNO_PINS[name]?.label ?? name));

/** Which terminals and Arduino pins are joined together. */
export function netlist(circuit: Circuit): Net[] {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    const p = parent.get(x) ?? x;
    if (p === x) return x;
    const root = find(p);
    parent.set(x, root);
    return root;
  };
  const join = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  const terms: { part: string; term: string }[] = [];
  for (const part of circuit.parts) {
    for (const term of termsOf(part)) terms.push({ part: part.id, term });
    if (PADS[part.kind]) {
      for (const pad of PADS[part.kind]!) join(termKey(part.id, pad), `pad:${part.id}:${pad}`);
    } else {
      // A button's legs 1a/1b are one terminal, 2a/2b the other.
      for (const leg of legHoles(part)) join(termKey(part.id, part.kind === 'button' ? leg.name[0] : leg.name), node(holeRef(leg.hole)));
    }
  }
  const unoRefs = new Set<string>();
  for (const w of circuit.wires) {
    join(node(w.a), node(w.b));
    for (const end of [w.a, w.b]) if (end.startsWith('uno:') && !end.startsWith('uno:GND')) unoRefs.add(end);
  }

  const byRoot = new Map<string, Net>();
  const netAt = (root: string) => {
    let net = byRoot.get(root);
    if (!net) byRoot.set(root, (net = { id: `n${byRoot.size}`, kind: 'signal', name: '', pins: [], terms: [] }));
    return net;
  };
  for (const t of terms) netAt(find(termKey(t.part, t.term))).terms.push(t);
  for (const ref of unoRefs) {
    const net = netAt(find(ref));
    if (POWER_PINS[ref]) net.kind = POWER_PINS[ref];
    else net.pins.push(ref.slice(4));
  }
  // Ground wins: a net that touches GND is drawn as ground whatever else it touches.
  const ground = byRoot.get(find('GND'));
  if (ground) ground.kind = 'GND';

  const nets = [...byRoot.values()].filter((n) => n.terms.length > 0 || n.pins.length > 1);
  for (const net of nets) {
    net.pins.sort((a, b) => pinOrder(a) - pinOrder(b));
    net.name = net.kind !== 'signal' ? net.kind : net.pins.length ? pinLabel(net.pins[0]) : '';
  }
  return nets;
}

// ── The drawing ───────────────────────────────────────────────────────
/** One row unit, in pixels. Everything is placed on half units. */
export const U = 22;
const UNO_W = 78;
const PIN_STUB = 14;
/** Two-terminal parts: the symbol's body, and the least room a column gives it. */
export const BODY = 36;
const TWO_W = 96;
/** Boxes (servo, LCD, sensors): room for the pin stubs left of the body, and the body. */
const BOX_STUB = 34;
const BOX_BODY = 72;
const POWER_LEAD = 14;
const CHANNEL_PAD = 12;
const TRACK = 8;
const CHANNEL_MIN = 18;
/** Clear space around the drawing. Content starts at y = 0, so a view should start MARGIN above that. */
export const MARGIN = 26;

export type Dir = 'up' | 'down' | 'left' | 'right';
export type Sym =
  | { type: 'uno'; x: number; y: number; w: number; h: number; pins: { label: string; y: number }[] }
  /** Resistor, LED, button, buzzer, light sensor: drawn around (x, y), `flipped` when its second terminal is on the left. */
  | { type: 'two'; part: CircuitPart; x: number; y: number; flipped: boolean; label: string }
  /** The knob: a resistor standing up at (x, y) with its wiper coming in from the left. */
  | { type: 'pot'; part: CircuitPart; x: number; y: number; label: string }
  | { type: 'box'; part: CircuitPart; x: number; y: number; w: number; h: number; label: string; pins: { label: string; y: number }[] };
export type Seg = { net: string; d: string };
export type Dot = { net: string; x: number; y: number };
/** A power symbol at the end of a lead; `dir` is the way the lead was heading. */
export type Power = { net: string; kind: NetKind; x: number; y: number; dir: Dir };
/** A terminal joined to a net that is drawn elsewhere: named instead of wired, or left open. */
export type Flag = { net: string; x: number; y: number; side: 'left' | 'right'; text: string };
export type Schematic = {
  width: number;
  /** Including MARGIN above y = 0 and below the last row. */
  height: number;
  syms: Sym[];
  segs: Seg[];
  dots: Dot[];
  power: Power[];
  flags: Flag[];
  nets: Map<string, Net>;
};

type Shape = 'two' | 'pot' | 'box';
const shapeOf = (part: CircuitPart): Shape => (part.kind === 'pot' ? 'pot' : termsOf(part).length === 2 ? 'two' : 'box');
/** Height of a part, in row units. */
const heightOf = (part: CircuitPart) => (shapeOf(part) === 'two' ? 3 : shapeOf(part) === 'pot' ? 5 : termsOf(part).length + 2);
/** How far below its top a part's terminal sits, in row units. */
function termDy(part: CircuitPart, term: string): number {
  const shape = shapeOf(part);
  if (shape === 'two') return 1.5;
  if (shape === 'pot') return term === 'wiper' ? 2.5 : term === '1' ? 1 : 4;
  return 1.5 + termsOf(part).indexOf(term);
}

function labelOf(part: CircuitPart): string {
  if (part.kind === 'resistor') {
    const ohms = part.ohms ?? 220;
    return ohms >= 1000 ? `${ohms / 1000} kΩ` : `${ohms} Ω`;
  }
  if (part.kind === 'led') return `${(part.color ?? 'red')[0].toUpperCase()}${(part.color ?? 'red').slice(1)} LED`;
  const name = PART_NAMES[part.kind];
  return name[0].toUpperCase() + name.slice(1);
}

type Placed = { part: CircuitPart; col: number; top: number; flipped: boolean };

export function layoutSchematic(circuit: Circuit): Schematic {
  const list = netlist(circuit);
  const nets = new Map(list.map((n) => [n.id, n]));
  const netOfTerm = new Map<string, Net>();
  for (const net of list) for (const t of net.terms) netOfTerm.set(termKey(t.part, t.term), net);
  const netOf = (part: CircuitPart, term: string) => netOfTerm.get(termKey(part.id, term))!;
  const partById = new Map(circuit.parts.map((p) => [p.id, p]));
  /** A net with a single terminal and nothing else: an unconnected leg. */
  const isOpen = (net: Net) => net.kind === 'signal' && net.terms.length + net.pins.length < 2;

  // ── 1. Place the parts on a grid of columns and rows ────────────────
  const placed = new Map<string, Placed>();
  /** The channel (the gap left of that column) each net's wires are drawn in. */
  const home = new Map<string, number>();
  const visited = new Set<string>();

  /** Which side of the part a terminal comes out of. */
  const sideOf = (part: CircuitPart, term: string, flipped: boolean): 'left' | 'right' => {
    if (shapeOf(part) !== 'two') return 'left';
    const first = termsOf(part)[0] === term;
    return first !== flipped ? 'left' : 'right';
  };

  /** Place every part on `net` that isn't placed yet, in column `col` from row `minTop` down. Returns the first free row below. */
  function placeNet(net: Net, col: number, minTop: number, wantLine: number | null): number {
    visited.add(net.id);
    if (!home.has(net.id)) home.set(net.id, col);
    let cur = minTop;
    let first = true;
    for (const t of net.terms) {
      const part = partById.get(t.part)!;
      if (placed.has(part.id)) continue;
      const flipped = shapeOf(part) === 'two' && termsOf(part)[1] === t.term;
      let top = cur;
      if (first && wantLine !== null) {
        // Line the terminal up with the part that led here, for a straight wire.
        // Where that isn't possible, sit half a row off, so the two wires that
        // then meet this channel from either side can never run along each other.
        const aligned = wantLine - termDy(part, t.term);
        top = aligned >= cur ? aligned : cur + 0.5;
      }
      first = false;
      cur = placePart(part, col, top, flipped, net);
    }
    return cur;
  }

  /** Place one part, then whatever hangs off its other terminals. Returns the first free row below it all. */
  function placePart(part: CircuitPart, col: number, top: number, flipped: boolean, from: Net | null): number {
    placed.set(part.id, { part, col, top, flipped });
    let bottom = top + heightOf(part);
    for (const term of termsOf(part)) {
      const net = netOf(part, term);
      if (net === from || net.kind !== 'signal' || visited.has(net.id)) continue;
      if (sideOf(part, term, flipped) === 'right') bottom = Math.max(bottom, placeNet(net, col + 1, top, top + termDy(part, term)));
      else bottom = Math.max(bottom, placeNet(net, col, bottom, null));
    }
    return bottom;
  }

  /** Rows in the first channel already taken by a wire coming from a part in the first column. */
  const takenLines = () => {
    const taken = new Set<number>();
    for (const p of placed.values()) {
      if (p.col !== 0) continue;
      for (const term of termsOf(p.part)) if (sideOf(p.part, term, p.flipped) === 'left') taken.add(p.top + termDy(p.part, term));
    }
    return taken;
  };

  const usedPins = list.flatMap((n) => n.pins.map((pin) => ({ pin, net: n }))).sort((a, b) => pinOrder(a.pin) - pinOrder(b.pin));
  const pinLine = new Map<string, number>();
  let cur = 0;
  let lastLine = 0.5;
  for (const { pin, net } of usedPins) {
    let line: number | null = null;
    if (net.kind === 'signal' && !visited.has(net.id)) {
      const next = net.terms.find((t) => !placed.has(t.part));
      if (next) {
        // The pin lines up with the first part on its net.
        const dy = termDy(partById.get(next.part)!, next.term);
        const top = Math.max(cur, lastLine + 1 - dy);
        cur = placeNet(net, 0, top, null);
        line = top + dy;
      } else {
        visited.add(net.id);
        home.set(net.id, 0);
      }
    }
    if (line === null) {
      // Nothing new to place: tuck the pin in under the last one, clear of other wires.
      const taken = takenLines();
      line = lastLine + 1;
      while (taken.has(line)) line += 0.5;
    }
    pinLine.set(pin, line);
    lastLine = line;
  }
  // Parts that no Arduino pin leads to (only on power, or not wired up yet).
  cur = Math.max(cur, usedPins.length ? lastLine + 1.5 : 0);
  for (const part of circuit.parts) if (!placed.has(part.id)) cur = placePart(part, 0, cur, false, null);

  // ── 2. Columns, and the wires each channel has to carry ─────────────
  const cols = Math.max(0, ...[...placed.values()].map((p) => p.col + 1));
  const colW = Array.from({ length: cols }, (_, c) =>
    Math.max(TWO_W, ...[...placed.values()].filter((p) => p.col === c).map((p) => (shapeOf(p.part) === 'box' ? BOX_STUB + BOX_BODY : TWO_W))),
  );

  type Point = { side: 'L' | 'R'; y: number };
  /** Per channel, per net: where the net's leads reach the channel's edges. */
  const channels: Map<string, Point[]>[] = Array.from({ length: cols + 1 }, () => new Map());
  /** Leads whose net is drawn in another channel: they get the net's name instead of a wire. */
  const strays: { net: Net; ch: number; side: 'L' | 'R'; y: number }[] = [];
  const reach = (net: Net, ch: number, side: 'L' | 'R', y: number) => {
    if (isOpen(net)) return;
    if (!home.has(net.id)) home.set(net.id, ch);
    if (home.get(net.id) !== ch) return void strays.push({ net, ch, side, y });
    const points = channels[ch].get(net.id) ?? [];
    points.push({ side, y });
    channels[ch].set(net.id, points);
  };
  for (const { pin, net } of usedPins) if (net.kind === 'signal') reach(net, 0, 'L', pinLine.get(pin)! * U);
  for (const p of placed.values()) {
    for (const term of termsOf(p.part)) {
      const net = netOf(p.part, term);
      if (net.kind !== 'signal') continue;
      const y = (p.top + termDy(p.part, term)) * U;
      if (sideOf(p.part, term, p.flipped) === 'right') reach(net, p.col + 1, 'L', y);
      else reach(net, p.col, 'R', y);
    }
  }

  // A net needs a vertical trunk unless it is one straight wire across the channel.
  const straight = (pts: Point[]) => pts.length === 2 && pts[0].y === pts[1].y && pts[0].side !== pts[1].side;
  const track = new Map<string, number>();
  const tracks = channels.map((channel) => {
    const need = [...channel.entries()]
      .filter(([, pts]) => pts.length > 1 && !straight(pts))
      .map(([id, pts]) => ({ id, min: Math.min(...pts.map((p) => p.y)), max: Math.max(...pts.map((p) => p.y)) }))
      .sort((a, b) => a.min - b.min || a.max - b.max);
    // Trunks that overlap in height get tracks of their own.
    const ends: number[] = [];
    for (const n of need) {
      let i = ends.findIndex((end) => end < n.min - 6);
      if (i < 0) i = ends.push(0) - 1;
      ends[i] = n.max;
      track.set(n.id, i);
    }
    return ends.length;
  });
  const chW = tracks.map((n) => (n ? 2 * CHANNEL_PAD + (n - 1) * TRACK : CHANNEL_MIN));

  // ── 3. Pixels ────────────────────────────────────────────────────────
  const chX: number[] = [];
  const colX: number[] = [];
  let x = MARGIN + UNO_W + PIN_STUB;
  for (let c = 0; c <= cols; c++) {
    chX[c] = x;
    x += chW[c];
    if (c < cols) {
      colX[c] = x;
      x += colW[c];
    }
  }

  const syms: Sym[] = [];
  const segs: Seg[] = [];
  const dots: Dot[] = [];
  const power: Power[] = [];
  const flags: Flag[] = [];

  /** The end of a lead: a power symbol, an open end, or nothing (the channel's wires take over). */
  const finish = (net: Net, px: number, py: number, dir: Dir) => {
    if (net.kind !== 'signal') power.push({ net: net.id, kind: net.kind, x: px, y: py, dir });
    else if (isOpen(net)) flags.push({ net: net.id, x: px, y: py, side: dir === 'left' ? 'left' : 'right', text: '' });
  };
  /** A lead that stops short when it only has to reach a power symbol or an open end. */
  const short = (net: Net) => net.kind !== 'signal' || isOpen(net);

  // The Arduino: only the pins in use.
  const lines = [...pinLine.values()];
  const unoTop = (lines.length ? Math.min(...lines) - 1 : 0.5) * U;
  const unoBottom = (lines.length ? Math.max(...lines) + 1 : 2.5) * U;
  syms.push({
    type: 'uno',
    x: MARGIN,
    y: unoTop,
    w: UNO_W,
    h: unoBottom - unoTop,
    pins: usedPins.map(({ pin }) => ({ label: pin.startsWith('D') ? pin.slice(1) : (UNO_PINS[pin]?.label ?? pin), y: pinLine.get(pin)! * U })),
  });
  for (const { pin, net } of usedPins) {
    const y = pinLine.get(pin)! * U;
    segs.push({ net: net.id, d: `M${MARGIN + UNO_W} ${y}H${chX[0]}` });
    finish(net, chX[0], y, 'right');
  }

  for (const p of placed.values()) {
    const { part, col, top, flipped } = p;
    const left = colX[col];
    const right = left + colW[col];
    const shape = shapeOf(part);
    if (shape === 'two') {
      const cx = (left + right) / 2;
      const y = (top + 1.5) * U;
      syms.push({ type: 'two', part, x: cx, y, flipped, label: labelOf(part) });
      for (const term of termsOf(part)) {
        const net = netOf(part, term);
        if (sideOf(part, term, flipped) === 'left') {
          const end = short(net) ? cx - BODY / 2 - POWER_LEAD : left;
          segs.push({ net: net.id, d: `M${cx - BODY / 2} ${y}H${end}` });
          finish(net, end, y, net.kind === 'GND' ? 'down' : net.kind === 'signal' ? 'left' : 'up');
        } else {
          const end = short(net) ? cx + BODY / 2 + POWER_LEAD : right;
          segs.push({ net: net.id, d: `M${cx + BODY / 2} ${y}H${end}` });
          finish(net, end, y, net.kind === 'GND' ? 'down' : net.kind === 'signal' ? 'right' : 'up');
        }
      }
    } else if (shape === 'pot') {
      const cx = (left + right) / 2;
      const y = (top + 2.5) * U;
      syms.push({ type: 'pot', part, x: cx, y, label: labelOf(part) });
      const wiper = netOf(part, 'wiper');
      const wEnd = short(wiper) ? cx - 8 - POWER_LEAD - 8 : left;
      segs.push({ net: wiper.id, d: `M${cx - 8} ${y}H${wEnd}` });
      finish(wiper, wEnd, y, 'left');
      for (const [term, ty, dir] of [['1', (top + 1) * U, 'up'], ['3', (top + 4) * U, 'down']] as const) {
        const net = netOf(part, term);
        const bodyEnd = y + (dir === 'up' ? -20 : 20);
        if (net.kind === 'signal' && !isOpen(net)) {
          segs.push({ net: net.id, d: `M${cx} ${bodyEnd}V${ty}H${left}` });
        } else {
          segs.push({ net: net.id, d: `M${cx} ${bodyEnd}V${ty}` });
          // Ground belongs at the bottom and a supply at the top; the other way round they point sideways.
          const natural = net.kind === 'GND' ? dir === 'down' : net.kind !== 'signal' ? dir === 'up' : true;
          finish(net, cx, ty, natural ? dir : 'left');
        }
      }
    } else {
      const names = termsOf(part);
      const bodyX = left + BOX_STUB;
      syms.push({
        type: 'box',
        part,
        x: bodyX,
        y: (top + 0.9) * U,
        w: BOX_BODY,
        h: (names.length + 0.2) * U,
        label: labelOf(part),
        pins: names.map((name, i) => ({ label: name, y: (top + 1.5 + i) * U })),
      });
      names.forEach((term, i) => {
        const net = netOf(part, term);
        const y = (top + 1.5 + i) * U;
        const end = short(net) ? bodyX - 10 : left;
        segs.push({ net: net.id, d: `M${bodyX} ${y}H${end}` });
        finish(net, end, y, 'left');
      });
    }
  }

  // Wires in the channels.
  channels.forEach((channel, c) => {
    const x0 = chX[c];
    const x1 = chX[c] + chW[c];
    for (const [id, pts] of channel) {
      if (pts.length < 2) continue;
      if (straight(pts)) {
        segs.push({ net: id, d: `M${x0} ${pts[0].y}H${x1}` });
        continue;
      }
      const tx = x0 + CHANNEL_PAD + track.get(id)! * TRACK;
      const ys = pts.map((p) => p.y);
      const min = Math.min(...ys);
      const max = Math.max(...ys);
      let d = `M${tx} ${min}V${max}`;
      for (const p of pts) d += `M${p.side === 'L' ? x0 : x1} ${p.y}H${tx}`;
      segs.push({ net: id, d });
      // A dot wherever three or more wire ends meet.
      for (const y of new Set(ys)) {
        const stubs = pts.filter((p) => p.y === y).length;
        if (stubs + (y > min && y < max ? 2 : 1) >= 3) dots.push({ net: id, x: tx, y });
      }
    }
  });
  for (const s of strays) {
    const edge = s.side === 'L' ? chX[s.ch] : chX[s.ch] + chW[s.ch];
    flags.push({ net: s.net.id, x: edge, y: s.y, side: s.side === 'L' ? 'right' : 'left', text: s.net.name || 'joined' });
  }

  const bottom = Math.max(cur * U, unoBottom);
  return { width: x + MARGIN, height: bottom + 2 * MARGIN, syms, segs, dots, power, flags, nets };
}
