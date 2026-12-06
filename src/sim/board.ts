/**
 * A pretend Arduino Uno that lives in the computer. The Live runner drives it
 * exactly like a real board, and the 3D view draws whatever it is doing.
 */
import { analogPinOffset } from '@/live/firmata';
import type { LiveBoard } from '@/live/board';

export type PinMode = 'unset' | 'output' | 'pwm' | 'servo' | 'input' | 'pullup' | 'analog';

export type Tone = { pin: number; hz: number; until: number };

/** A read-only picture of the board, for drawing. */
export type SimSnapshot = {
  /** Output level of each pin, 0 (off) to 255 (fully on). */
  levels: number[];
  modes: PinMode[];
  servos: Map<number, number>;
  pressed: Set<number>;
  analog: Map<number, number>;
  lcd: { rows: [string, string]; col: number; row: number };
  tone: Tone | null;
  irPin: number;
  irFlash: number;
};

const LCD_COLS = 16;
const blankRow = () => ' '.repeat(LCD_COLS);
const IR_FRESH_MS = 500;

export class SimBoard implements LiveBoard {
  private levels: number[];
  private modes: PinMode[];
  private servos = new Map<number, number>();
  private pressed = new Set<number>();
  private analog = new Map<number, number>();
  private lcdRows: [string, string] = [blankRow(), blankRow()];
  private cursor = { col: 0, row: 0 };
  private currentTone: Tone | null = null;
  private toneTimer: ReturnType<typeof setTimeout> | undefined;
  private irPin = 11;
  private irState = { code: 0, fresh: false, at: 0, flash: 0 };
  private listeners = new Set<() => void>();
  private snap: SimSnapshot | null = null;

  constructor(readonly fqbn = 'arduino:avr:uno') {
    const count = analogPinOffset(fqbn) + 6;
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
    for (const l of this.listeners) l();
  }
  /** The same object until something changes, so React can use it directly. */
  snapshot = (): SimSnapshot => {
    this.snap ??= {
      levels: [...this.levels],
      modes: [...this.modes],
      servos: new Map(this.servos),
      pressed: new Set(this.pressed),
      analog: new Map(this.analog),
      lcd: { rows: [...this.lcdRows] as [string, string], col: this.cursor.col, row: this.cursor.row },
      tone: this.currentTone,
      irPin: this.irPin,
      irFlash: this.irState.flash,
    };
    return this.snap;
  };

  /** Like pressing the reset button: outputs off, screen blank, sound off. Servos stay put. */
  reset() {
    this.levels.fill(0);
    this.modes.fill('unset');
    this.lcdRows = [blankRow(), blankRow()];
    this.cursor = { col: 0, row: 0 };
    this.irState.fresh = false;
    this.stopTone();
    this.changed();
  }

  // ── Things the user does to the pretend parts ──────────────────────
  setPressed(pin: number, down: boolean) {
    if (down === this.pressed.has(pin)) return;
    if (down) this.pressed.add(pin);
    else this.pressed.delete(pin);
    this.changed();
  }
  setAnalog(pin: number, value: number) {
    this.analog.set(pin, Math.max(0, Math.min(1023, Math.round(value))));
    this.changed();
  }
  hasAnalog(pin: number) {
    return this.analog.has(pin);
  }
  getAnalog(pin: number) {
    return this.analog.get(pin) ?? 0;
  }
  pressRemote(code: number) {
    this.irState = { code, fresh: true, at: Date.now(), flash: this.irState.flash + 1 };
    this.changed();
  }

  // ── LiveBoard ──────────────────────────────────────────────────────
  pinNumber(pin: string | number): number {
    if (typeof pin === 'number') return pin;
    if (/^A\d+$/i.test(pin)) return analogPinOffset(this.fqbn) + Number(pin.slice(1));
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
    this.modes[pin] = 'servo';
    if (this.servos.get(pin) === a) return;
    this.servos.set(pin, a);
    this.changed();
  }
  async digitalRead(pin: number, pullup = false) {
    if (this.modes[pin] !== (pullup ? 'pullup' : 'input')) {
      this.modes[pin] = pullup ? 'pullup' : 'input';
      this.levels[pin] = 0;
      this.changed();
    }
    // A button wired to GND pulls the pin LOW when pressed; one wired to 5V pulls it HIGH.
    const down = this.pressed.has(pin);
    return pullup ? !down : down;
  }
  async analogRead(pin: number) {
    if (this.modes[pin] !== 'analog') {
      this.modes[pin] = 'analog';
      this.changed();
    }
    return this.analog.get(pin) ?? 0;
  }

  lcd = {
    setup: () => {},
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
