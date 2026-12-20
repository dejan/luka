/**
 * A pretend Arduino Uno that lives in the computer. The block runner drives it
 * like a real board. What the pins read, and what the parts do,
 * comes from the circuit the user built (see electrics.ts).
 */
import type { SimPins } from './pins';
import { DEFAULT_LCD_PINS } from '@/blockly/generator';
import { analogPinOffset, type Circuit, DISTANCE, emptyCircuit, MAX_PIXELS, PIXEL_COUNT } from './circuit';
import { type Electrics, evaluate } from './electrics';

export type PinMode = 'unset' | 'output' | 'pwm' | 'servo' | 'input' | 'pullup' | 'analog';

export type Tone = { pin: number; hz: number; until: number };

/** A read-only picture of the board and circuit, for drawing. */
export type SimSnapshot = {
  /** Output level of each pin, 0 (off) to 255 (fully on). */
  levels: number[];
  modes: PinMode[];
  lcd: { rows: [string, string]; col: number; row: number };
  tone: Tone | null;
  irFlash: number;
  circuit: Circuit;
  pressed: Set<string>;
  values: Map<string, number>;
  electrics: Electrics;
  /** The power switch is on: the green ON light is lit. */
  power: boolean;
  /** The colours an LED stick on each pin is showing (0xRRGGBB, first LED first). */
  pixels: Map<number, number[]>;
};

/** A colour at a brightness from 0 to 255, the way the Adafruit library scales it. */
export const dimColor = (color: number, level: number) => {
  if (level >= 255) return color;
  const ch = (shift: number) => ((((color >> shift) & 0xff) * (level + 1)) >> 8) << shift;
  return ch(16) | ch(8) | ch(0);
};

const LCD_COLS = 16;
const blankRow = () => ' '.repeat(LCD_COLS);
const IR_FRESH_MS = 500;
const lcdDefaults = () => ({
  RS: Number(DEFAULT_LCD_PINS.RS),
  EN: Number(DEFAULT_LCD_PINS.EN),
  D4: Number(DEFAULT_LCD_PINS.D4),
  D5: Number(DEFAULT_LCD_PINS.D5),
  D6: Number(DEFAULT_LCD_PINS.D6),
  D7: Number(DEFAULT_LCD_PINS.D7),
});

export class SimBoard implements SimPins {
  private levels: number[];
  private modes: PinMode[];
  private servos = new Map<number, number>();
  /** What the program has set each LED stick's LEDs to, and its brightness. */
  private pixelData = new Map<number, { colors: number[]; level: number }>();
  /** What each LED stick shows. */
  private pixelShown = new Map<number, number[]>();
  private lcdRows: [string, string] = [blankRow(), blankRow()];
  private cursor = { col: 0, row: 0 };
  private lcdPins = lcdDefaults();
  private currentTone: Tone | null = null;
  private toneTimer: ReturnType<typeof setTimeout> | undefined;
  private serialQueue: string[] = [];
  private serialLast = '';
  private irPin = 11;
  /** The pins the program has pinged a distance sensor on. */
  private sonarPins: { trig: number; echo: number }[] = [];
  private irState = { code: 0, fresh: false, at: 0, flash: 0 };
  private circuit: Circuit = emptyCircuit();
  private usedPins: number[] = [];
  private pressed = new Set<string>();
  private values = new Map<string, number>();
  private listeners = new Set<() => void>();
  private remoteListeners = new Set<(code: number) => void>();
  private serialInputListeners = new Set<(text: string) => void>();
  private power = true;
  private snap: SimSnapshot | null = null;
  private elec: Electrics | null = null;
  readonly analogOffset: number;

  constructor(readonly fqbn = 'arduino:avr:uno') {
    this.analogOffset = analogPinOffset(fqbn);
    const count = this.analogOffset + 6;
    this.levels = Array(count).fill(0);
    this.modes = Array(count).fill('unset');
  }

  // ── Watching for changes ───────────────────────────────────────────
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private changed() {
    this.snap = null;
    this.elec = null;
    for (const l of this.listeners) l();
  }

  /** What the circuit does right now. */
  electrics(): Electrics {
    this.elec ??= evaluate(
      this.circuit,
      {
        modes: this.modes,
        levels: this.levels,
        servos: this.servos,
        pixels: this.pixelShown,
        tone: this.currentTone,
        irPin: this.irPin,
        lcdPins: this.lcdPins,
        sonarPins: this.sonarPins,
        analogOffset: this.analogOffset,
      },
      { pressed: this.pressed, values: this.values },
      this.usedPins,
    );
    return this.elec;
  }

  /** The same object until something changes, so React can use it directly. */
  snapshot = (): SimSnapshot => {
    this.snap ??= {
      levels: [...this.levels],
      modes: [...this.modes],
      lcd: { rows: [...this.lcdRows] as [string, string], col: this.cursor.col, row: this.cursor.row },
      tone: this.currentTone,
      irFlash: this.irState.flash,
      circuit: this.circuit,
      pressed: new Set(this.pressed),
      values: new Map(this.values),
      electrics: this.electrics(),
      power: this.power,
      pixels: new Map(this.pixelShown),
    };
    return this.snap;
  };

  /** Like pressing the reset button: outputs off, screen blank, sound off. Servos stay put. */
  reset() {
    this.levels.fill(0);
    this.modes.fill('unset');
    this.lcdRows = [blankRow(), blankRow()];
    this.cursor = { col: 0, row: 0 };
    this.lcdPins = lcdDefaults();
    this.pixelData.clear();
    this.pixelShown.clear();
    this.sonarPins = [];
    this.irState.fresh = false;
    this.serialQueue = [];
    this.serialLast = '';
    this.stopTone();
    this.changed();
  }

  /** The power switch, for the board's ON light. What runs is up to the app. */
  setPower(on: boolean) {
    if (on === this.power) return;
    this.power = on;
    this.changed();
  }

  // ── The circuit and the things the user does to it ─────────────────
  setCircuit(circuit: Circuit) {
    if (circuit === this.circuit) return;
    this.circuit = circuit;
    const ids = new Set(circuit.parts.map((p) => p.id));
    for (const id of [...this.pressed]) if (!ids.has(id)) this.pressed.delete(id);
    this.changed();
  }
  /** Pins the program uses, so the hints can point out ones with nothing plugged in. */
  setUsedPins(pins: number[]) {
    if (pins.join() === this.usedPins.join()) return;
    this.usedPins = pins;
    this.changed();
  }
  setPressed(partId: string, down: boolean) {
    if (down === this.pressed.has(partId)) return;
    if (down) this.pressed.add(partId);
    else this.pressed.delete(partId);
    this.changed();
  }
  /** Knob position, light level or temperature reading of a part (0–1023), or what a distance sensor sees, in cm. */
  setValue(partId: string, value: number) {
    const distance = this.circuit.parts.some((p) => p.id === partId && p.kind === 'ultrasonic');
    const [low, high] = distance ? [DISTANCE.min, DISTANCE.max] : [0, 1023];
    this.values.set(partId, Math.max(low, Math.min(high, Math.round(value))));
    this.changed();
  }
  hasValue(partId: string) {
    return this.values.has(partId);
  }
  getValue(partId: string) {
    return this.values.get(partId) ?? 0;
  }
  /** A remote button press. Returns false when no IR receiver is wired up to hear it. */
  pressRemote(code: number) {
    if (!this.electrics().irOk) return false;
    this.irState = { code, fresh: true, at: Date.now(), flash: this.irState.flash + 1 };
    this.changed();
    for (const l of this.remoteListeners) l(code);
    return true;
  }
  /** Remote presses, for a program on the emulated chip: it gets them as pulses on the receiver's pin. */
  onRemote(listener: (code: number) => void) {
    this.remoteListeners.add(listener);
    return () => void this.remoteListeners.delete(listener);
  }
  /** Messages typed on the computer, for a program on the emulated chip. */
  onSerialInput(listener: (text: string) => void) {
    this.serialInputListeners.add(listener);
    return () => void this.serialInputListeners.delete(listener);
  }

  // ── Driven by the emulated chip (C++ projects, see avr/runner.ts) ──
  /** A pin as the chip drives it right now. */
  drivePin(pin: number, mode: PinMode, level: number) {
    this.set(pin, mode, level);
  }
  /** A servo being sent pulses for this angle. */
  driveServo(pin: number, angle: number) {
    void this.servoWrite(pin, angle);
  }
  /** The pin that is flipping at a sound's pitch, or null when none is. */
  driveTone(tone: { pin: number; hz: number } | null) {
    const now = this.currentTone;
    if (!tone ? !now : now && now.pin === tone.pin && now.hz === tone.hz) return;
    this.stopTone();
    this.currentTone = tone && { ...tone, until: Infinity };
    this.changed();
  }
  /** The colours an LED stick took in, read off its data line. */
  drivePixels(pin: number, colors: number[]) {
    this.pixelShown.set(pin, [...colors]);
    this.changed();
  }
  /** What the LCD's own chip shows, worked out from its pins. */
  showLcd(rows: [string, string], col: number, row: number) {
    this.lcdRows = rows;
    this.cursor = { col, row };
    this.changed();
  }

  // ── SimPins ──────────────────────────────────────────────────────
  pinNumber(pin: string | number): number {
    if (typeof pin === 'number') return pin;
    if (/^A\d+$/i.test(pin)) return this.analogOffset + Number(pin.slice(1));
    return Number(pin);
  }

  private set(pin: number, mode: PinMode, level: number) {
    if (this.modes[pin] === mode && this.levels[pin] === level) return;
    this.modes[pin] = mode;
    this.levels[pin] = level;
    this.changed();
  }

  async digitalWrite(pin: number, high: boolean) {
    this.set(pin, 'output', high ? 255 : 0);
  }
  async analogWrite(pin: number, value: number) {
    this.set(pin, 'pwm', Math.max(0, Math.min(255, Math.round(value))));
  }
  async servoWrite(pin: number, angle: number) {
    const a = Math.max(0, Math.min(180, Math.round(angle)));
    if (this.modes[pin] === 'servo' && this.servos.get(pin) === a) return;
    this.modes[pin] = 'servo';
    this.levels[pin] = 0;
    this.servos.set(pin, a);
    this.changed();
  }
  async digitalRead(pin: number, pullup = false) {
    if (this.modes[pin] !== (pullup ? 'pullup' : 'input')) this.set(pin, pullup ? 'pullup' : 'input', 0);
    return this.electrics().readDigital(pin, pullup);
  }
  async analogRead(pin: number) {
    if (this.modes[pin] !== 'analog') this.set(pin, 'analog', 0);
    return this.electrics().readAnalog(pin);
  }

  lcd = {
    setup: (pins: { RS: number; EN: number; D4: number; D5: number; D6: number; D7: number }) => {
      this.lcdPins = { ...pins };
      this.changed();
    },
    print: (text: string) => {
      const { row } = this.cursor;
      let line = this.lcdRows[row];
      let col = this.cursor.col;
      for (const ch of text) {
        if (col >= LCD_COLS) break; // the real screen hides text past the edge
        line = line.slice(0, col) + ch + line.slice(col + 1);
        col++;
      }
      this.lcdRows[row] = line;
      this.cursor.col = col;
      this.changed();
    },
    setCursor: (col: number, row: number) => {
      this.cursor = { col: Math.max(0, Math.min(LCD_COLS, col)), row: Math.max(0, Math.min(1, row)) };
      this.changed();
    },
    clear: () => {
      this.lcdRows = [blankRow(), blankRow()];
      this.cursor = { col: 0, row: 0 };
      this.changed();
    },
  };

  // Each change shows straight away: the blocks have no separate "show" step.
  private pixelsOf(pin: number) {
    let d = this.pixelData.get(pin);
    if (!d) this.pixelData.set(pin, (d = { colors: Array(PIXEL_COUNT).fill(0), level: 255 }));
    return d;
  }
  private showPixels(pin: number) {
    const d = this.pixelsOf(pin);
    this.drivePixels(pin, d.colors.map((c) => dimColor(c, d.level)));
  }

  pixels = {
    setup: (pin: number, count: number) => {
      const d = this.pixelsOf(pin);
      const n = Math.max(1, Math.min(MAX_PIXELS, Math.round(count)));
      if (n === d.colors.length) return;
      d.colors = Array.from({ length: n }, (_, i) => d.colors[i] ?? 0);
      this.showPixels(pin);
    },
    set: (pin: number, index: number, color: number) => {
      const d = this.pixelsOf(pin);
      if (index < 0 || index >= d.colors.length) return; // like the library, LEDs past the end are left alone
      d.colors[index] = color & 0xffffff;
      this.showPixels(pin);
    },
    fill: (pin: number, color: number) => {
      this.pixelsOf(pin).colors.fill(color & 0xffffff);
      this.showPixels(pin);
    },
    /** LEDs `first` to `last`, counted from 0; like the library, the ones past the end are left alone. */
    fillRange: (pin: number, first: number, last: number, color: number) => {
      const d = this.pixelsOf(pin);
      for (let i = Math.max(0, first); i <= Math.min(last, d.colors.length - 1); i++) d.colors[i] = color & 0xffffff;
      this.showPixels(pin);
    },
    brightness: (pin: number, level: number) => {
      this.pixelsOf(pin).level = Math.max(0, Math.min(255, Math.round(level)));
      this.showPixels(pin);
    },
  };

  private stopTone() {
    clearTimeout(this.toneTimer);
    this.currentTone = null;
  }

  sound = {
    play: (pin: number, hz: number, ms: number) => {
      this.stopTone();
      this.currentTone = { pin, hz, until: Date.now() + ms };
      this.toneTimer = setTimeout(() => {
        this.currentTone = null;
        this.changed();
      }, ms);
      this.changed();
    },
    stop: (pin: number) => {
      if (this.currentTone?.pin !== pin) return;
      this.stopTone();
      this.changed();
    },
  };

  /** A message typed on the computer, sent to the board. */
  sendSerial(text: string) {
    for (const line of text.split('\n')) if (line.trim()) this.serialQueue.push(line.trim());
    for (const l of this.serialInputListeners) l(text);
  }

  serialIn = {
    received: () => {
      const next = this.serialQueue.shift();
      if (next === undefined) return false;
      this.serialLast = next;
      return true;
    },
    message: () => this.serialLast,
  };

  sonar = {
    read: (trig: number, echo: number) => {
      // Like the uploaded program: Trig is an output that sends the ping, Echo an input that hears it.
      if (!this.sonarPins.some((s) => s.trig === trig && s.echo === echo)) {
        this.sonarPins = [...this.sonarPins, { trig, echo }];
        this.modes[trig] = 'output';
        this.levels[trig] = 0;
        this.modes[echo] = 'input';
        this.levels[echo] = 0;
        this.changed();
      }
      return this.electrics().readDistance(trig, echo);
    },
  };

  private irFresh() {
    if (this.irState.fresh && Date.now() - this.irState.at > IR_FRESH_MS) this.irState.fresh = false;
    return this.irState.fresh;
  }

  ir = {
    setup: (pin: number) => {
      if (this.irPin === pin) return;
      this.irPin = pin;
      this.changed();
    },
    anyPressed: () => {
      if (!this.irFresh()) return false;
      this.irState.fresh = false;
      return true;
    },
    pressed: (code: number) => {
      if (!this.irFresh() || this.irState.code !== code) return false;
      this.irState.fresh = false;
      return true;
    },
    lastCode: () => this.irState.code,
  };
}
