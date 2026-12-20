/**
 * C++ projects: the kit parts a sketch seems to
 * use (for "Wire it for me"), and the compiler's complaints as places in the text.
 */
import type { LcdPins, Part } from '@/sim/parts';
import { MAX_PIXELS, PIXEL_COUNT } from '@/sim/circuit';

const LED_COLORS = ['red', 'yellow', 'green', 'blue', 'white'] as const;

/** The text without comments and string contents, so they are not read as code. */
function stripped(code: string) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\/.*$/gm, '')
    .replace(/"(?:\\.|[^"\\\n])*"/g, '""');
}

/**
 * The parts a sketch uses, read off its calls: pinMode, digitalWrite, analogRead, tone,
 * Servo attach, LiquidCrystal, IrReceiver, Adafruit_NeoPixel and pulseIn. A guess from the text, good enough to build
 * a starting circuit; pins worked out while the program runs can't be seen here.
 */
export function partsFromCode(source: string, analogOffset = 14): Part[] {
  const code = stripped(source);
  // Names for pins: `const int LED = 9;`, `#define LED 9`, `int knob = A0;`
  const names = new Map<string, number>([['LED_BUILTIN', 13]]);
  const literal = (text: string): number | null => {
    const t = text.trim();
    if (/^\d+$/.test(t)) return Number(t);
    const a = /^A(\d)$/.exec(t);
    if (a) return analogOffset + Number(a[1]);
    return names.get(t) ?? null;
  };
  for (const m of code.matchAll(/(?:^|[;{}\n])\s*(?:static\s+)?(?:const\s+)?(?:constexpr\s+)?(?:unsigned\s+)?(?:int|byte|uint8_t|char|short|long|auto)\s+(?:const\s+)?([A-Za-z_]\w*)\s*=\s*([A-Za-z_]?\w*)\s*;/g)) {
    const v = literal(m[2]);
    if (v !== null) names.set(m[1], v);
  }
  for (const m of code.matchAll(/^\s*#define\s+([A-Za-z_]\w*)\s+(\w+)\s*$/gm)) {
    const v = literal(m[2]);
    if (v !== null) names.set(m[1], v);
  }
  const ok = (pin: number | null): pin is number => pin !== null && pin >= 2 && pin < analogOffset + 6;
  const pinsOf = (re: RegExp) => [...code.matchAll(re)].map((m) => literal(m[1])).filter(ok);

  const servos = new Set(pinsOf(/\.\s*attach\s*\(\s*(\w+)/g));
  const buzzers = new Set(pinsOf(/\btone\s*\(\s*(\w+)/g));
  let lcd: LcdPins | null = null;
  const lcdMatch = /\bLiquidCrystal\s+\w+\s*\(([^)]*)\)/.exec(code);
  if (lcdMatch) {
    const p = lcdMatch[1].split(',').map(literal);
    // (rs, en, d4, d5, d6, d7), or with rw after rs.
    const six = p.length === 7 ? [p[0], ...p.slice(2)] : p;
    if (six.length === 6 && six.every(ok)) {
      const [RS, EN, D4, D5, D6, D7] = six as number[];
      lcd = { RS, EN, D4, D5, D6, D7 };
    }
  }
  const irPin = pinsOf(/\bIrReceiver\s*\.\s*begin\s*\(\s*(\w+)/g)[0] ?? pinsOf(/\bIRrecv\s+\w+\s*\(\s*(\w+)/g)[0] ?? null;
  // Adafruit_NeoPixel strip(8, 6, NEO_GRB + NEO_KHZ800); or ... = Adafruit_NeoPixel(8, 6, ...);
  // The first number is how many LEDs are chained on the pin.
  const pixelCounts = new Map<number, number>();
  for (const m of code.matchAll(/\bAdafruit_NeoPixel\s+\w+\s*(?:=\s*Adafruit_NeoPixel\s*)?\(\s*([^,()]+),\s*(\w+)/g)) {
    const pin = literal(m[2]);
    if (!ok(pin)) continue;
    const count = literal(m[1]);
    pixelCounts.set(pin, count && count > 0 ? Math.min(count, MAX_PIXELS) : PIXEL_COUNT);
  }
  const pixels = new Set(pixelCounts.keys());
  // A distance sensor: the pin pulseIn listens on is its Echo. Its Trig is the pin with "trig" in its
  // name, which is what nearly every sketch calls it. NewPing names both: NewPing sonar(trig, echo).
  const sonars: { trig: number; echo: number }[] = [];
  const trigPin = [...names].find(([name, pin]) => /trig/i.test(name) && ok(pin))?.[1];
  const echoPin = pinsOf(/\bpulseIn(?:Long)?\s*\(\s*(\w+)/g)[0];
  if (trigPin !== undefined && echoPin !== undefined && trigPin !== echoPin) sonars.push({ trig: trigPin, echo: echoPin });
  for (const m of code.matchAll(/\bNewPing\s+\w+\s*\(\s*(\w+)\s*,\s*(\w+)/g)) {
    const [trig, echo] = [literal(m[1]), literal(m[2])];
    if (ok(trig) && ok(echo) && !sonars.some((s) => s.trig === trig)) sonars.push({ trig, echo });
  }
  // A helper that takes both pins, as Luka's own readDistance(trigPin, echoPin) does: each call names a sensor.
  for (const def of code.matchAll(/\b([A-Za-z_]\w*)\s*\(([^()]*)\)\s*\{/g)) {
    const params = def[2].split(',').map((p) => p.trim().split(/\s+/).pop() ?? '');
    const [t, e] = [params.findIndex((p) => /trig/i.test(p)), params.findIndex((p) => /echo/i.test(p))];
    if (t < 0 || e < 0) continue;
    for (const call of code.matchAll(new RegExp(`\\b${def[1]}\\s*\\(([^()]*)\\)(?!\\s*\\{)`, 'g'))) {
      const args = call[1].split(',').map(literal);
      const [trig, echo] = [args[t] ?? null, args[e] ?? null];
      if (ok(trig) && ok(echo) && trig !== echo && !sonars.some((s) => s.trig === trig && s.echo === echo)) sonars.push({ trig, echo });
    }
  }
  const taken = new Set<number>([
    ...servos,
    ...buzzers,
    ...pixels,
    ...(lcd ? Object.values(lcd) : []),
    ...(irPin !== null ? [irPin] : []),
    ...sonars.flatMap((s) => [s.trig, s.echo]),
  ]);

  const buttons = new Map<number, boolean>();
  for (const pin of pinsOf(/\bpinMode\s*\(\s*(\w+)\s*,\s*INPUT_PULLUP\b/g)) buttons.set(pin, true);
  for (const pin of [...pinsOf(/\bpinMode\s*\(\s*(\w+)\s*,\s*INPUT\s*\)/g), ...pinsOf(/\bdigitalRead\s*\(\s*(\w+)/g)]) {
    if (!buttons.has(pin)) buttons.set(pin, false);
  }
  const sensors = new Set(pinsOf(/\banalogRead\s*\(\s*(\w+)/g).map((p) => (p < 6 ? p + analogOffset : p)));
  const leds = new Set([
    ...pinsOf(/\bpinMode\s*\(\s*(\w+)\s*,\s*OUTPUT\b/g),
    ...pinsOf(/\bdigitalWrite\s*\(\s*(\w+)/g),
    ...pinsOf(/\banalogWrite\s*\(\s*(\w+)/g),
  ]);

  const parts: Part[] = [];
  [...leds]
    .filter((pin) => !taken.has(pin) && !buttons.has(pin))
    .sort((a, b) => b - a)
    .forEach((pin, i) => parts.push({ kind: 'led', pin, color: LED_COLORS[i % LED_COLORS.length] }));
  for (const [pin, pullup] of [...buttons].sort((a, b) => a[0] - b[0])) if (!taken.has(pin)) parts.push({ kind: 'button', pin, pullup });
  for (const pin of [...sensors].sort((a, b) => a - b)) {
    if (pin >= analogOffset && !taken.has(pin)) parts.push({ kind: 'sensor', pin, sensor: 'POT', label: `A${pin - analogOffset}` });
  }
  for (const pin of [...servos].sort((a, b) => a - b)) parts.push({ kind: 'servo', pin });
  for (const pin of [...buzzers].sort((a, b) => a - b)) parts.push({ kind: 'buzzer', pin });
  for (const s of sonars) parts.push({ kind: 'ultrasonic', ...s });
  for (const pin of [...pixels].sort((a, b) => a - b)) {
    const count = pixelCounts.get(pin)!;
    parts.push(count !== PIXEL_COUNT ? { kind: 'pixels', pin, count } : { kind: 'pixels', pin });
  }
  if (lcd) parts.push({ kind: 'lcd', pins: lcd });
  if (irPin !== null) parts.push({ kind: 'ir', pin: irPin, remote: 'mini' });
  return parts;
}

export type Diagnostic = {
  /** 1 is the first line, and the first column. */
  line: number;
  column: number;
  severity: 'error' | 'warning';
  message: string;
};

/**
 * The compiler's errors and warnings about the sketch itself, from arduino-cli's output:
 * lines such as `/tmp/sketch/sketch.ino:7:3: error: 'x' was not declared in this scope`.
 * Complaints about other files (a library's) have no place in the editor and are left out.
 */
export function parseDiagnostics(output: string): Diagnostic[] {
  const found: Diagnostic[] = [];
  const seen = new Set<string>();
  for (const raw of output.split('\n')) {
    const m = /\.ino:(\d+):(?:(\d+):)?\s*(fatal error|error|warning):\s*(.*)$/.exec(raw.trimEnd());
    if (!m) continue;
    const d: Diagnostic = {
      line: Number(m[1]),
      column: Number(m[2] ?? 1),
      severity: m[3] === 'warning' ? 'warning' : 'error',
      message: m[4],
    };
    const key = `${d.line}:${d.column}:${d.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    found.push(d);
  }
  return found;
}

/** The first error as one line, for the message over the editor. */
export function firstError(output: string): string | null {
  const d = parseDiagnostics(output).find((x) => x.severity === 'error');
  return d ? `Line ${d.line}: ${d.message}` : null;
}
