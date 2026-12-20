/**
 * Works out what the circuit does: which holes, wires and pins are joined,
 * which LEDs light, what a pin reads, and what's wired wrong. It is not a
 * full electrical simulation, just enough to behave like the kit and to
 * explain mistakes in words a kid understands.
 */
import { type Circuit, type CircuitPart, DISTANCE, holeRef, isDeskPart, legHoles, padRef, partName, parseHole, pixelCount, SIGNAL_PADS } from './circuit';

export type ChipState = {
  modes: string[];
  levels: number[];
  servos: Map<number, number>;
  /** The colours sent to an LED stick on each pin. */
  pixels?: Map<number, number[]>;
  tone: { pin: number } | null;
  irPin: number;
  /** The LCD pins the program uses. */
  lcdPins: { RS: number; EN: number; D4: number; D5: number; D6: number; D7: number };
  /** The pins the program has pinged a distance sensor on. */
  sonarPins?: { trig: number; echo: number }[];
  analogOffset: number;
};

/** Held buttons and tipped tilt switches (pressed), and knob, sensor and distance settings (values). */
export type Controls = { pressed: Set<string>; values: Map<string, number> };

export type Issue = { partId?: string; level: 'error' | 'warn'; text: string };

export type LcdView = { power: boolean; backlight: boolean; text: 'ok' | 'garbage' | 'off'; faint: boolean };

export type Electrics = {
  led: Map<string, number>;
  /** The colour each RGB LED shows (0xRRGGBB), black when it is off. */
  rgb: Map<string, number>;
  buzzing: Set<string>;
  /** The angle a servo is being told to go to, or null when it isn't working. */
  servo: Map<string, number | null>;
  lcd: Map<string, LcdView>;
  /** The colours each LED stick shows (0xRRGGBB), or null when it has no power. */
  pixels: Map<string, number[] | null>;
  /** How fast each motor spins, from −1 (full speed backward) to 1 (full speed forward), or null when it has no power. */
  motor: Map<string, number | null>;
  /** The IR receiver is wired up and on the pin the program listens to. */
  irOk: boolean;
  /**
   * The pins the first LCD's pads, the first IR receiver's S leg and every chain of color
   * LEDs are wired to, whatever the program says, and the parts in each chain, in order.
   * Also the distance sensors that are wired up and powered, with the pins their Trig and Echo are on.
   */
  wired: {
    lcd: Partial<LcdPinsWired> | null;
    ir: number | null;
    pixels: number[];
    chains: { pin: number; ids: string[] }[];
    sonars: { id: string; trig: number; echo: number }[];
  };
  issues: Issue[];
  readDigital(pin: number, pullup: boolean): boolean;
  readAnalog(pin: number): number;
  /** What a distance sensor with these pins measures, in cm; 0 when there isn't one (no echo comes back). */
  readDistance(trig: number, echo: number): number;
};

type LcdPinsWired = { RS: number; EN: number; D4: number; D5: number; D6: number; D7: number };

type Entry = { kind: '5V' | 'GND' | 'pin'; pin?: number; resistors: number };

class Nets {
  private parent = new Map<string, string>();
  find(x: string): string {
    let p = this.parent.get(x) ?? x;
    if (p === x) return x;
    p = this.find(p);
    this.parent.set(x, p);
    return p;
  }
  join(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}

/** The node a hole, header socket or pad belongs to before wires are added. */
function baseNode(ref: string, analogOffset: number): string {
  const hole = parseHole(ref);
  if (hole) {
    if (hole.r === 0) return 'rail:top+';
    if (hole.r === 1) return 'rail:top-';
    if (hole.r === 12) return 'rail:bottom-';
    if (hole.r === 13) return 'rail:bottom+';
    return `strip:${hole.c}:${hole.r <= 6 ? 'top' : 'bottom'}`;
  }
  if (ref.startsWith('uno:')) {
    const name = ref.slice(4);
    if (name.startsWith('GND')) return 'GND';
    if (name === '5V' || name === '3V3') return '5V';
    if (/^D\d+$/.test(name)) return `pin:${Number(name.slice(1))}`;
    if (/^A\d$/.test(name)) return `pin:${analogOffset + Number(name.slice(1))}`;
    return ref;
  }
  return ref;
}

const legNode = (part: CircuitPart, leg: string) => `leg:${part.id}:${leg}`;

export function evaluate(circuit: Circuit, chip: ChipState, controls: Controls, usedPins: number[] = []): Electrics {
  const nets = new Nets();
  const off = chip.analogOffset;
  const issues: Issue[] = [];
  const name = (p: CircuitPart) => (p.kind === 'led' ? `${p.color ?? 'red'} LED` : partName(p));

  for (const part of circuit.parts) {
    for (const leg of legHoles(part)) nets.join(legNode(part, leg.name), baseNode(holeRef(leg.hole), off));
    if (part.kind === 'button') {
      nets.join(legNode(part, '1a'), legNode(part, '1b'));
      nets.join(legNode(part, '2a'), legNode(part, '2b'));
      if (controls.pressed.has(part.id)) nets.join(legNode(part, '1a'), legNode(part, '2a'));
    }
    // Standing up, a tilt switch's ball joins its legs; tipped over (kept in `pressed`), it doesn't.
    if (part.kind === 'tilt' && !controls.pressed.has(part.id)) nets.join(legNode(part, '1'), legNode(part, '2'));
  }
  for (const w of circuit.wires) nets.join(baseNode(w.a, off), baseNode(w.b, off));

  // Which pins, 5V and GND each net touches.
  const members = new Map<string, Entry[]>();
  const add = (node: string, e: Entry) => {
    const n = nets.find(node);
    const list = members.get(n) ?? [];
    list.push(e);
    members.set(n, list);
  };
  add('5V', { kind: '5V', resistors: 0 });
  add('GND', { kind: 'GND', resistors: 0 });
  for (let p = 0; p < chip.modes.length; p++) add(`pin:${p}`, { kind: 'pin', pin: p, resistors: 0 });

  // Resistors join nets weakly.
  const edges = new Map<string, string[]>();
  for (const part of circuit.parts) {
    if (part.kind !== 'resistor') continue;
    const [a, b] = legHoles(part).map((l) => nets.find(legNode(part, l.name)));
    if (!a || !b || a === b) continue;
    edges.set(a, [...(edges.get(a) ?? []), b]);
    edges.set(b, [...(edges.get(b) ?? []), a]);
  }

  /** Everything a net reaches, directly or through resistors (fewest resistors kept). */
  const reachCache = new Map<string, Entry[]>();
  const reach = (start: string): Entry[] => {
    const cached = reachCache.get(start);
    if (cached) return cached;
    const seen = new Map<string, number>([[start, 0]]);
    const queue = [start];
    const out: Entry[] = [];
    while (queue.length) {
      const n = queue.shift()!;
      const depth = seen.get(n)!;
      for (const e of members.get(n) ?? []) out.push({ ...e, resistors: depth });
      for (const next of edges.get(n) ?? []) {
        if (!seen.has(next)) {
          seen.set(next, depth + 1);
          queue.push(next);
        }
      }
    }
    reachCache.set(start, out);
    return out;
  };
  const netOf = (part: CircuitPart, leg: string) => nets.find(legNode(part, leg));
  const padNet = (part: CircuitPart, pad: string) => nets.find(baseNode(padRef(part.id, pad), off));

  const isOutput = (pin: number) => chip.modes[pin] === 'output' || chip.modes[pin] === 'pwm';
  const highLevel = (e: Entry) => (e.kind === '5V' ? 255 : e.kind === 'pin' && isOutput(e.pin!) && chip.levels[e.pin!] > 0 ? chip.levels[e.pin!] : 0);
  const isLow = (e: Entry) => e.kind === 'GND' || (e.kind === 'pin' && isOutput(e.pin!) && chip.levels[e.pin!] === 0);
  const has = (entries: Entry[], kind: Entry['kind'], maxResistors = Infinity) =>
    entries.some((e) => e.kind === kind && e.resistors <= maxResistors);
  const pinsIn = (entries: Entry[], maxResistors = Infinity) =>
    entries.filter((e) => e.kind === 'pin' && e.resistors <= maxResistors).map((e) => e.pin!);
  const pinName = (pin: number) => (pin >= off ? `A${pin - off}` : `pin ${pin}`);

  // ── Short circuits ──────────────────────────────────────────────────
  const shortNets = new Set<string>();
  for (const [net, list] of members) {
    const highs = list.filter((e) => highLevel(e) > 0);
    const lows = list.filter((e) => isLow(e));
    if (highs.length && lows.length) {
      shortNets.add(net);
      const what = list.some((e) => e.kind === '5V') && list.some((e) => e.kind === 'GND') ? '5V is wired straight to GND' : 'a pin is wired straight to 5V or GND';
      issues.push({ level: 'error', text: `Short circuit: ${what}. Unplug that wire!` });
    }
  }

  // ── LEDs ────────────────────────────────────────────────────────────
  const led = new Map<string, number>();
  for (const part of circuit.parts.filter((p) => p.kind === 'led')) {
    const a = netOf(part, '+');
    const k = netOf(part, '−');
    led.set(part.id, 0);
    if (a === k) {
      issues.push({ partId: part.id, level: 'warn', text: `The ${name(part)}'s legs are in the same row, so no electricity goes through it. Move one leg to another row.` });
      continue;
    }
    const up = reach(a);
    const down = reach(k);
    const upSource = up.some((e) => e.kind !== 'GND');
    const downSink = down.some((e) => e.kind === 'GND' || e.kind === 'pin');
    if (!upSource && !down.length && !up.length) {
      issues.push({ partId: part.id, level: 'warn', text: `The ${name(part)} isn't wired up yet.` });
      continue;
    }
    if (has(up, 'GND') && !upSource && down.some((e) => e.kind !== 'GND')) {
      issues.push({ partId: part.id, level: 'warn', text: `The ${name(part)} is the wrong way round. The long leg (+) goes toward the pin, the short leg (−) toward GND.` });
      continue;
    }
    if (!upSource) {
      issues.push({ partId: part.id, level: 'warn', text: `The ${name(part)}'s long leg (+) needs a wire to a pin.` });
      continue;
    }
    if (!downSink) {
      issues.push({ partId: part.id, level: 'warn', text: `The ${name(part)}'s short leg (−) needs to go to GND, through a resistor.` });
      continue;
    }
    const level = Math.max(0, ...up.map(highLevel));
    const lowPath = down.filter(isLow);
    const minR = Math.min(...up.filter((e) => highLevel(e) > 0 || e.kind === 'pin').map((e) => e.resistors)) + Math.min(...(lowPath.length ? lowPath : down).map((e) => e.resistors));
    if (minR === 0) {
      issues.push({ partId: part.id, level: 'warn', text: `The ${name(part)} has no resistor. Add a 220 Ω resistor so it doesn't burn out.` });
    }
    led.set(part.id, lowPath.length && !shortNets.has(a) ? level / 255 : 0);
  }

  // ── RGB LEDs ────────────────────────────────────────────────────────
  // Three LEDs in one: each colour leg is lit by its pin, and they share the − leg.
  const rgb = new Map<string, number>();
  for (const part of circuit.parts.filter((p) => p.kind === 'rgb')) {
    rgb.set(part.id, 0);
    const k = netOf(part, '−');
    const down = reach(k);
    const legs = (['R', 'G', 'B'] as const).map((leg, i) => ({ net: netOf(part, leg), up: reach(netOf(part, leg)), shift: 16 - i * 8 }));
    if (new Set([k, ...legs.map((l) => l.net)]).size < 4) {
      issues.push({ partId: part.id, level: 'warn', text: 'Two legs of the RGB LED are in the same row. Give each of its four legs a row of its own.' });
      continue;
    }
    const fed = legs.filter((l) => l.up.some((e) => e.kind !== 'GND'));
    if (!fed.length && !down.length) {
      issues.push({ partId: part.id, level: 'warn', text: 'The RGB LED isn\'t wired up yet.' });
      continue;
    }
    if (!down.some((e) => e.kind === 'GND' || e.kind === 'pin')) {
      issues.push({ partId: part.id, level: 'warn', text: 'The RGB LED\'s longest leg (−) needs to go to GND.' });
      continue;
    }
    if (!fed.length) {
      issues.push({ partId: part.id, level: 'warn', text: 'The RGB LED\'s R, G and B legs each need a wire to a pin, through a resistor.' });
      continue;
    }
    const lowPath = down.filter(isLow);
    const downR = Math.min(...(lowPath.length ? lowPath : down).map((e) => e.resistors));
    let color = 0;
    let bare = false;
    for (const l of fed) {
      const sources = l.up.filter((e) => highLevel(e) > 0 || e.kind === 'pin');
      if (sources.length && Math.min(...sources.map((e) => e.resistors)) + downR === 0) bare = true;
      if (lowPath.length && !shortNets.has(l.net)) color |= Math.max(0, ...l.up.map(highLevel)) << l.shift;
    }
    if (bare) issues.push({ partId: part.id, level: 'warn', text: 'The RGB LED needs a 220 Ω resistor on each color leg so it doesn\'t burn out.' });
    rgb.set(part.id, color);
  }

  // ── Buzzers ─────────────────────────────────────────────────────────
  const buzzing = new Set<string>();
  for (const part of circuit.parts.filter((p) => p.kind === 'buzzer')) {
    const up = reach(netOf(part, '+'));
    const down = reach(netOf(part, '−'));
    const pins = pinsIn(up);
    if (!pins.length) issues.push({ partId: part.id, level: 'warn', text: 'The buzzer\'s + leg needs a wire to a pin.' });
    else if (!has(down, 'GND')) issues.push({ partId: part.id, level: 'warn', text: 'The buzzer\'s − leg needs to go to GND.' });
    else if (chip.tone && pins.includes(chip.tone.pin)) buzzing.add(part.id);
  }

  // ── Power checks shared by several parts ────────────────────────────
  const powered = (part: CircuitPart, plus: string, minus: string, usePads = false) => {
    const p = reach(usePads ? padNet(part, plus) : netOf(part, plus));
    const m = reach(usePads ? padNet(part, minus) : netOf(part, minus));
    const ok5 = has(p, '5V', 0);
    const okG = has(m, 'GND', 0);
    if (!ok5 || !okG) {
      issues.push({
        partId: part.id,
        level: 'warn',
        text: `The ${name(part)} needs power: ${!ok5 ? `${plus} to 5V` : ''}${!ok5 && !okG ? ' and ' : ''}${!okG ? `${minus} to GND` : ''}.`,
      });
    }
    return ok5 && okG;
  };

  // ── Servos ──────────────────────────────────────────────────────────
  const servo = new Map<string, number | null>();
  for (const part of circuit.parts.filter((p) => p.kind === 'servo')) {
    servo.set(part.id, null);
    const pins = pinsIn(reach(padNet(part, 'signal')), 0);
    const ok = powered(part, '+', '−', true);
    if (!pins.length) {
      issues.push({ partId: part.id, level: 'warn', text: 'The servo\'s signal wire (orange) needs to go to a pin.' });
      continue;
    }
    const driving = pins.find((p) => chip.servos.has(p));
    if (ok && driving !== undefined) servo.set(part.id, chip.servos.get(driving)!);
  }

  // ── Motors ──────────────────────────────────────────────────────────
  // The driver board turns the motor one way with IN1 high and IN2 low, the other way with
  // them swapped, and not at all when they are the same. EN says how fast, from 0 to 255.
  const motor = new Map<string, number | null>();
  for (const part of circuit.parts.filter((p) => p.kind === 'motor')) {
    motor.set(part.id, null);
    const ok = powered(part, '5V', 'GND', true);
    const level = (pad: string) => Math.max(0, ...reach(padNet(part, pad)).filter((e) => e.resistors === 0).map(highLevel)) / 255;
    const toPin = (pad: string) => pinsIn(reach(padNet(part, pad)), 0).length > 0;
    if (!toPin('EN') && !has(reach(padNet(part, 'EN')), '5V', 0)) {
      issues.push({ partId: part.id, level: 'warn', text: 'The motor\'s EN pad sets its speed: it needs a wire to a pin with a ~.' });
    }
    const loose = ['IN1', 'IN2'].filter((pad) => !toPin(pad));
    if (loose.length) {
      issues.push({ partId: part.id, level: 'warn', text: `The motor's ${loose.join(' and ')} ${loose.length > 1 ? 'pads set its direction: they each need' : 'pad needs'} a wire to a pin.` });
    }
    if (ok) motor.set(part.id, level('EN') * (level('IN1') - level('IN2')));
  }

  const wired: Electrics['wired'] = { lcd: null, ir: null, pixels: [], chains: [], sonars: [] };

  // ── Distance sensors ────────────────────────────────────────────────
  const sonarParts: { part: CircuitPart; trig: number; echo: number }[] = [];
  for (const part of circuit.parts.filter((p) => p.kind === 'ultrasonic')) {
    const ok = powered(part, 'VCC', 'GND', true);
    const [trig, echo] = ['Trig', 'Echo'].map((pad) => pinsIn(reach(padNet(part, pad)), 0));
    for (const [pad, pins] of [['Trig', trig], ['Echo', echo]] as const) {
      if (!pins.length) issues.push({ partId: part.id, level: 'warn', text: `The distance sensor's ${pad} pad needs a wire to a pin.` });
    }
    if (!trig.length || !echo.length) continue;
    sonarParts.push({ part, trig: trig[0], echo: echo[0] });
    if (ok) wired.sonars.push({ id: part.id, trig: trig[0], echo: echo[0] });
  }
  // The program pings pins no sensor is on: most often Trig and Echo are swapped.
  const same = (a: { trig: number; echo: number }, b: { trig: number; echo: number }) => a.trig === b.trig && a.echo === b.echo;
  const unanswered = (chip.sonarPins ?? []).filter((asked) => !sonarParts.some((s) => same(s, asked)));
  for (const s of sonarParts) {
    const want = unanswered[0];
    if (!want || (chip.sonarPins ?? []).some((asked) => same(s, asked))) continue;
    issues.push({
      partId: s.part.id,
      level: 'warn',
      text: `The distance sensor's Trig is on ${pinName(s.trig)} and Echo on ${pinName(s.echo)}, but the program uses ${pinName(want.trig)} for Trig and ${pinName(want.echo)} for Echo.`,
    });
  }
  const readDistance = (trig: number, echo: number) => {
    const sonar = wired.sonars.find((s) => s.trig === trig && s.echo === echo);
    return sonar ? Math.max(DISTANCE.min, Math.min(DISTANCE.max, controls.values.get(sonar.id) ?? DISTANCE.start)) : 0;
  };

  // ── Color LEDs (sticks, rings, strips) ──────────────────────────────
  // Each one keeps the first LEDs' worth of data and passes the rest on from DOUT, so a part
  // whose DIN is wired to another's DOUT shows the LEDs after that one's.
  const pixels = new Map<string, number[] | null>();
  const pixelParts = circuit.parts.filter((p) => p.kind === 'pixels');
  /** Where each part's data comes from: a pin (first in a chain), or the part before it. */
  const feed = new Map<string, { pin: number } | { after: CircuitPart }>();
  for (const part of pixelParts) {
    const din = padNet(part, 'DIN');
    // A small resistor in the data line is fine, and good practice.
    const pins = pinsIn(reach(din), 1);
    const before = pixelParts.find((p) => p !== part && padNet(p, 'DOUT') === din);
    if (before) feed.set(part.id, { after: before });
    else if (pins.length) feed.set(part.id, { pin: pins[0] });
  }
  /** The pin a part's data starts at, and how many LEDs come before it on the way. */
  const placeOf = (part: CircuitPart, seen = new Set<string>()): { pin: number; offset: number } | null => {
    const f = feed.get(part.id);
    if (!f || seen.has(part.id)) return null;
    if ('pin' in f) return { pin: f.pin, offset: 0 };
    seen.add(part.id);
    const prev = placeOf(f.after, seen);
    return prev && { pin: prev.pin, offset: prev.offset + pixelCount(f.after) };
  };
  const order: { pin: number; offset: number; id: string }[] = [];
  for (const part of pixelParts) {
    const ok = powered(part, '5V', 'GND', true);
    const place = placeOf(part);
    if (place) {
      if (place.offset === 0 && !wired.pixels.includes(place.pin)) wired.pixels.push(place.pin);
      order.push({ ...place, id: part.id });
    } else {
      issues.push({ partId: part.id, level: 'warn', text: `The ${name(part)}'s DIN pad needs a wire to a pin, or to the DOUT of the color LEDs before it.` });
    }
    const sent = place ? chip.pixels?.get(place.pin) : undefined;
    const from = place?.offset ?? 0;
    pixels.set(part.id, ok ? Array.from({ length: pixelCount(part) }, (_, i) => sent?.[from + i] ?? 0) : null);
  }
  for (const pin of wired.pixels) {
    const ids = order.filter((o) => o.pin === pin).sort((a, b) => a.offset - b.offset).map((o) => o.id);
    wired.chains.push({ pin, ids });
    // A chained ring the program doesn't know about stays dark: say how to reach it.
    const sent = chip.pixels?.get(pin)?.length ?? 0;
    const parts = ids.map((id) => pixelParts.find((p) => p.id === id)!);
    const total = parts.reduce((sum, p) => sum + pixelCount(p), 0);
    if (sent > 0 && sent < total) {
      let upTo = 0;
      const dark = parts.find((p) => (upTo += pixelCount(p)) > sent);
      issues.push({
        partId: dark?.id,
        level: 'warn',
        text: `The program drives ${sent} color LEDs on ${pinName(pin)}, but ${total} are chained there, so the rest stay dark. Make it ${total} with "color LEDs on pin … : … LEDs in all" (in C++, the first number of Adafruit_NeoPixel).`,
      });
    }
  }

  // ── IR receiver ─────────────────────────────────────────────────────
  let irOk = false;
  for (const part of circuit.parts.filter((p) => p.kind === 'ir')) {
    const ok = powered(part, '+', '−');
    const pins = pinsIn(reach(netOf(part, 'S')), 0);
    if (wired.ir === null && pins.length) wired.ir = pins[0];
    if (!pins.length) issues.push({ partId: part.id, level: 'warn', text: 'The IR receiver\'s S leg needs a wire to a pin.' });
    else if (!pins.includes(chip.irPin)) {
      issues.push({ partId: part.id, level: 'warn', text: `The IR receiver is on ${pinName(pins[0])}, but the program listens on ${pinName(chip.irPin)}.` });
    } else if (ok) irOk = true;
  }

  // ── LCD ─────────────────────────────────────────────────────────────
  const lcd = new Map<string, LcdView>();
  for (const part of circuit.parts.filter((p) => p.kind === 'lcd')) {
    const power = powered(part, 'VDD', 'VSS', true);
    const backlight = has(reach(padNet(part, 'A')), '5V') && has(reach(padNet(part, 'K')), 'GND');
    const v0 = reach(padNet(part, 'V0'));
    const faint = !has(v0, 'GND') && !circuit.parts.some((p) => p.kind === 'pot' && netOf(p, 'wiper') === padNet(part, 'V0'));
    if (power && faint) issues.push({ partId: part.id, level: 'warn', text: 'Connect the LCD\'s V0 pad to GND (or a knob) so you can see the letters.' });
    const rwOk = has(reach(padNet(part, 'RW')), 'GND', 0);
    if (power && !rwOk) issues.push({ partId: part.id, level: 'warn', text: 'Connect the LCD\'s RW pad to GND.' });
    if (power && !backlight) issues.push({ partId: part.id, level: 'warn', text: 'For the backlight, connect the LCD\'s A pad to 5V and K to GND.' });
    let pinsOk = true;
    const first = !wired.lcd;
    if (first) wired.lcd = {};
    for (const pad of ['RS', 'E', 'D4', 'D5', 'D6', 'D7'] as const) {
      const want = chip.lcdPins[pad === 'E' ? 'EN' : pad];
      const got = pinsIn(reach(padNet(part, pad)), 0);
      if (first && got.length) wired.lcd![pad === 'E' ? 'EN' : pad] = got[0];
      if (!got.includes(want)) {
        pinsOk = false;
        if (power) {
          issues.push({
            partId: part.id,
            level: 'warn',
            text: got.length ? `The LCD's ${pad} pad is on ${pinName(got[0])}, but the program uses ${pinName(want)}.` : `The LCD's ${pad} pad needs a wire to ${pinName(want)}.`,
          });
        }
      }
    }
    lcd.set(part.id, { power, backlight: power && backlight, text: !power ? 'off' : pinsOk && rwOk ? 'ok' : 'garbage', faint });
  }

  // ── Reading pins ────────────────────────────────────────────────────
  const floating = new Set<number>();
  const readDigital = (pin: number, pullup: boolean) => {
    const n = nets.find(`pin:${pin}`);
    const all = reach(n).filter((e) => !(e.kind === 'pin' && e.pin === pin));
    for (const maxR of [0, Infinity]) {
      const near = all.filter((e) => e.resistors <= maxR);
      const high = near.some((e) => highLevel(e) > 0);
      const low = near.some(isLow);
      if (high && !low) return true;
      if (low && !high) return false;
      if (high && low) {
        // both: the one through fewer resistors wins (a pull-down loses to a pressed button)
        const hr = Math.min(...near.filter((e) => highLevel(e) > 0).map((e) => e.resistors));
        const lr = Math.min(...near.filter(isLow).map((e) => e.resistors));
        if (hr !== lr) return hr < lr;
      }
    }
    if (!pullup) floating.add(pin);
    return pullup;
  };

  const readAnalog = (pin: number) => {
    const n = nets.find(`pin:${pin}`);
    for (const part of circuit.parts) {
      const value = controls.values.get(part.id) ?? 0;
      if (part.kind === 'pot' && netOf(part, 'wiper') === n) {
        const a = reach(netOf(part, '1'));
        const b = reach(netOf(part, '3'));
        if (has(a, '5V', 0) && has(b, 'GND', 0)) return value;
        if (has(b, '5V', 0) && has(a, 'GND', 0)) return 1023 - value;
      }
      if (part.kind === 'tmp36' && netOf(part, 'out') === n) {
        if (has(reach(netOf(part, '+')), '5V', 0) && has(reach(netOf(part, '−')), 'GND', 0)) return value;
        return 0;
      }
      if (part.kind === 'ldr') {
        const [l1, l2] = [netOf(part, '1'), netOf(part, '2')];
        if (l1 !== n && l2 !== n) continue;
        const other = reach(l1 === n ? l2 : l1);
        const here = reach(n);
        if (has(other, '5V', 0) && has(here, 'GND')) return has(here, 'GND', 0) ? 0 : value;
        if (has(other, 'GND', 0) && has(here, '5V')) return has(here, '5V', 0) ? 1023 : 1023 - value;
      }
    }
    const all = reach(n).filter((e) => !(e.kind === 'pin' && e.pin === pin));
    if (all.some((e) => highLevel(e) > 0)) return 1023;
    if (all.some(isLow)) return 0;
    floating.add(pin);
    // A pin with nothing on it picks up noise, like the real thing.
    return Math.round(280 + Math.random() * 180);
  };

  // ── Sensors that are wired wrong ────────────────────────────────────
  for (const part of circuit.parts) {
    if (part.kind === 'pot') {
      const pins = pinsIn(reach(netOf(part, 'wiper')), 0);
      if (!pins.length) issues.push({ partId: part.id, level: 'warn', text: 'The knob\'s middle leg needs a wire to an analog pin (A0–A5).' });
      const ends = [reach(netOf(part, '1')), reach(netOf(part, '3'))];
      if (!(ends.some((e) => has(e, '5V', 0)) && ends.some((e) => has(e, 'GND', 0)))) {
        issues.push({ partId: part.id, level: 'warn', text: 'The knob\'s outside legs go to 5V and GND, one each.' });
      }
    }
    if (part.kind === 'tmp36') {
      powered(part, '+', '−');
      if (!pinsIn(reach(netOf(part, 'out')), 0).length) issues.push({ partId: part.id, level: 'warn', text: 'The temperature sensor\'s middle leg needs a wire to an analog pin.' });
    }
    if (part.kind === 'ldr') {
      const sides = [reach(netOf(part, '1')), reach(netOf(part, '2'))];
      const toPin = sides.findIndex((s) => pinsIn(s, 0).length > 0);
      if (toPin < 0) issues.push({ partId: part.id, level: 'warn', text: 'One leg of the light sensor needs a wire to an analog pin.' });
      else {
        const other = sides[1 - toPin];
        const here = sides[toPin];
        if (!has(other, '5V', 0) && !has(other, 'GND', 0)) issues.push({ partId: part.id, level: 'warn', text: 'The light sensor\'s other leg goes to 5V.' });
        else if (!here.some((e) => (e.kind === '5V' || e.kind === 'GND') && e.resistors === 1)) {
          issues.push({ partId: part.id, level: 'warn', text: 'Add a 10k resistor from the light sensor\'s pin row to GND.' });
        }
      }
    }
    if (part.kind === 'button') {
      const sides = [reach(netOf(part, '1a')), reach(netOf(part, '2a'))];
      if (!controls.pressed.has(part.id) && !sides.some((s) => pinsIn(s, 0).length)) {
        issues.push({ partId: part.id, level: 'warn', text: 'One side of the button needs a wire to a pin.' });
      }
    }
    if (part.kind === 'tilt') {
      // Standing up, both legs are one net: look at what either reaches.
      const sides = [reach(netOf(part, '1')), reach(netOf(part, '2'))];
      if (!sides.some((s) => pinsIn(s, 0).length)) {
        issues.push({ partId: part.id, level: 'warn', text: 'One leg of the tilt switch needs a wire to a pin.' });
      }
    }
  }

  // ── Pins the program uses that have nothing on them ────────────────
  for (const pin of usedPins) {
    const n = nets.find(`pin:${pin}`);
    const touchesPart = circuit.parts.some(
      (p) => legHoles(p).some((l) => reach(netOf(p, l.name)).some((e) => e.kind === 'pin' && e.pin === pin)) ||
        (isDeskPart(p.kind) && (SIGNAL_PADS[p.kind] ?? []).some((pad) => padNet(p, pad) === n)),
    );
    if (!touchesPart) issues.push({ level: 'warn', text: `Your program uses ${pinName(pin)}, but nothing is plugged into ${pinName(pin)} yet.` });
  }

  // Keep each hint once.
  const seen = new Set<string>();
  const unique = issues.filter((i) => (seen.has(i.text + i.partId) ? false : (seen.add(i.text + i.partId), true)));

  return { led, rgb, buzzing, servo, lcd, pixels, motor, irOk, wired, issues: unique, readDigital, readAnalog, readDistance };
}
