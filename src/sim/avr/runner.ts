/**
 * Runs a compiled C++ sketch on the virtual Arduino. avr8js pretends to be the
 * Uno's chip (an ATmega328P) and runs the very machine code that would go onto
 * the real board, so anything that compiles runs, libraries and all.
 *
 * The chip only switches its pins on and off. The parts work out what that
 * means the way the real ones do: an LED looks at its pin, a servo measures
 * how long each pulse lasts, a buzzer hears how fast its pin flips, the LCD
 * reads the letters off its data lines (see lcd.ts), and an LED stick reads
 * the colours off its data line (see ws2812.ts). The other way round,
 * buttons and knobs set what the input pins read, the remote sends real NEC
 * pulses to the IR receiver's pin, a distance sensor answers a ping on Trig with a pulse
 * on Echo as long as the sound's trip, and typed messages arrive on the serial port.
 */
import {
  ADCMuxInputType,
  adcConfig,
  AVRADC,
  AVRClock,
  AVREEPROM,
  AVRIOPort,
  AVRTimer,
  AVRTWI,
  AVRUSART,
  avrInstruction,
  clockConfig,
  CPU,
  EEPROMMemoryBackend,
  PinState,
  portBConfig,
  portCConfig,
  portDConfig,
  timer0Config,
  timer1Config,
  timer2Config,
  twiConfig,
  usart0Config,
} from 'avr8js';
import type { SimBoard } from '../board';
import type { LcdPins } from '../parts';
import { loadHex } from './hex';
import { Hd44780 } from './lcd';
import { necSteps } from './nec';
import { Ws2812 } from './ws2812';
import { MAX_PIXELS } from '../circuit';

export const CLOCK_HZ = 16_000_000;
const PIN_COUNT = 20;
/** At most this much of the program's time is run in one go, so a slow moment doesn't freeze the window. */
const MAX_FRAME_MS = 50;
/** A pin that has not flipped for this long is steady again. */
const STEADY_MS = 60;
/** A change in pitch smaller than this is the pin wobbling, not a new note: a semitone is 6%. */
const PITCH_WOBBLE = 0.02;
/** How long after its trigger a distance sensor takes to send its burst of sound and start listening. */
const SONAR_BURST_US = 450;
/** Sound goes 343 metres a second: a centimetre there and a centimetre back takes this many microseconds. */
const SONAR_US_PER_CM = 58.3;

/** Which port and bit each Uno pin is: 0–7 on port D, 8–13 on port B, A0–A5 (14–19) on port C. */
const PIN_PORT: ['B' | 'C' | 'D', number][] = Array.from({ length: PIN_COUNT }, (_, pin) =>
  pin < 8 ? ['D', pin] : pin < 14 ? ['B', pin - 8] : ['C', pin - 14],
);

/** The pins with a PWM output (analogWrite), and the timer registers behind each one. */
const PWM: Record<number, { tccr: number; com: number; ocr: number }> = {
  6: { tccr: 0x44, com: 0x80, ocr: 0x47 },
  5: { tccr: 0x44, com: 0x20, ocr: 0x48 },
  9: { tccr: 0x80, com: 0x80, ocr: 0x88 },
  10: { tccr: 0x80, com: 0x20, ocr: 0x8a },
  11: { tccr: 0xb0, com: 0x80, ocr: 0xb3 },
  3: { tccr: 0xb0, com: 0x20, ocr: 0xb4 },
};

/** How a pin has been flipping, measured in clock cycles. */
type Track = { high: boolean; rise: number; lastEdge: number; width: number; period: number };

export type AvrHooks = {
  /** Text the program sent with Serial. */
  print?: (text: string) => void;
};

export class AvrRunner {
  readonly cpu: CPU;
  private ports: Record<'B' | 'C' | 'D', AVRIOPort>;
  private usart: AVRUSART;
  private adc: AVRADC;
  private tracks: Track[] = Array.from({ length: PIN_COUNT }, () => ({ high: false, rise: -1, lastEdge: -Infinity, width: 0, period: 0 }));
  private lcd = new Hd44780();
  private lcdShown = -1;
  private lcdPins: LcdPins | null = null;
  private irPin: number | null = null;
  /** The LED sticks, by the pin their DIN is wired to. */
  private sticks = new Map<number, { chip: Ws2812; shown: number }>();
  private irHigh = true;
  /** The distance sensors that are wired up, and what each one's Echo pin reads right now. */
  private sonars: { id: string; trig: number; echo: number }[] = [];
  private echoHigh = new Map<number, boolean>();
  /** Echo pins of the sensors whose sound is on its way out. */
  private pinging = new Set<number>();
  private serialOut = '';
  private serialIn: number[] = [];
  private analogPins = new Set<number>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastWall = 0;
  private stopped = false;
  private unsubscribe: (() => void)[] = [];

  constructor(
    private board: SimBoard,
    hex: string,
    private hooks: AvrHooks = {},
  ) {
    this.cpu = new CPU(loadHex(hex));
    const cpu = this.cpu;
    new AVRTimer(cpu, timer0Config);
    new AVRTimer(cpu, timer1Config);
    new AVRTimer(cpu, timer2Config);
    const clock = new AVRClock(cpu, CLOCK_HZ, clockConfig);
    void clock;
    new AVREEPROM(cpu, new EEPROMMemoryBackend(1024));
    new AVRTWI(cpu, twiConfig, CLOCK_HZ);
    this.ports = {
      B: new AVRIOPort(cpu, portBConfig),
      C: new AVRIOPort(cpu, portCConfig),
      D: new AVRIOPort(cpu, portDConfig),
    };
    for (const name of ['B', 'C', 'D'] as const) {
      this.ports[name].addListener((value, old) => this.portChanged(name, value, old));
    }

    this.usart = new AVRUSART(cpu, usart0Config, CLOCK_HZ);
    this.usart.onByteTransmit = (byte) => {
      this.serialOut += String.fromCharCode(byte);
    };
    this.usart.onRxComplete = () => this.feedSerial();

    this.adc = new AVRADC(cpu, adcConfig);
    this.adc.onADCRead = (input) => {
      let value = 0;
      if (input.type === ADCMuxInputType.SingleEnded && input.channel < 6) {
        const pin = 14 + input.channel;
        this.analogPins.add(pin);
        value = this.board.electrics().readAnalog(pin);
      }
      cpu.addClockEvent(() => this.adc.completeADCRead(value), this.adc.sampleCycles);
    };

    // The board starts like a freshly reset Uno.
    board.reset();
    this.unsubscribe.push(board.subscribe(() => this.boardChanged()));
    this.unsubscribe.push(board.onRemote((code) => this.sendIr(code)));
    this.unsubscribe.push(board.onSerialInput((text) => this.queueSerial(text)));
    this.boardChanged();
  }

  /** Runs in step with the clock on the wall until stopped. */
  start() {
    this.lastWall = performance.now();
    const frame = () => {
      if (this.stopped) return;
      const now = performance.now();
      const ms = Math.min(MAX_FRAME_MS, now - this.lastWall);
      this.lastWall = now;
      this.runFor(ms);
      this.timer = setTimeout(frame, 8);
    };
    this.timer = setTimeout(frame, 0);
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    for (const off of this.unsubscribe) off();
    this.unsubscribe = [];
  }

  /** Runs this many milliseconds of the program, then shows what the pins did. */
  runFor(ms: number) {
    const cpu = this.cpu;
    const end = cpu.cycles + Math.round((ms * CLOCK_HZ) / 1000);
    while (cpu.cycles < end && !this.stopped) {
      avrInstruction(cpu);
      cpu.tick();
    }
    this.sync();
  }

  /** The program's own time, in milliseconds since it started. */
  get millis() {
    return (this.cpu.cycles * 1000) / CLOCK_HZ;
  }

  // ── Pins going out ───────────────────────────────────────────────────

  private pinHigh(pin: number) {
    const [port, bit] = PIN_PORT[pin];
    return this.ports[port].pinState(bit) === PinState.High;
  }

  private portChanged(port: 'B' | 'C' | 'D', value: number, old: number) {
    const changed = value ^ old;
    if (!changed) return;
    const now = this.cpu.cycles;
    for (let bit = 0; bit < 8; bit++) {
      if (!(changed & (1 << bit))) continue;
      const pin = port === 'D' ? bit : port === 'B' ? bit + 8 : bit + 14;
      if (pin >= PIN_COUNT) continue;
      const high = !!(value & (1 << bit));
      if (this.lcdPins && pin === this.lcdPins.EN && !high) this.strobeLcd();
      // The end of the pulse on Trig sets a distance sensor off.
      if (!high) for (const sonar of this.sonars) if (sonar.trig === pin) this.ping(sonar);
      // An LED stick's data line flips far too fast to watch like the other pins.
      const stick = this.sticks.get(pin);
      if (stick) {
        stick.chip.edge(high, now);
        continue;
      }
      // A PWM timer's own flips are not the program's: its duty is read from the timer (see sync).
      const pwm = PWM[pin];
      if (pwm && this.cpu.data[pwm.tccr] & pwm.com) continue;
      const t = this.tracks[pin];
      t.high = high;
      t.lastEdge = now;
      if (high) {
        if (t.rise >= 0) t.period = now - t.rise;
        t.rise = now;
      } else if (t.rise >= 0) {
        t.width = now - t.rise;
      }
    }
  }

  /**
   * The pitch a flipping pin plays, kept the same while it only wobbles. The interrupt that flips
   * the pin for tone() now and then waits for another one (millis, Serial) to finish, so a
   * single period can come out a few cycles long; high notes would then seem to change pitch
   * many times a second, and the sound would start again each time.
   */
  private steadyPitch(pin: number, hz: number) {
    const now = this.board.snapshot().tone;
    if (now && now.pin === pin && Math.abs(hz - now.hz) / now.hz < PITCH_WOBBLE) return now.hz;
    return Math.round(hz);
  }

  private strobeLcd() {
    const p = this.lcdPins!;
    const bit = (pin: number) => (this.pinHigh(pin) ? 1 : 0);
    this.lcd.strobe(!!bit(p.RS), bit(p.D4) | (bit(p.D5) << 1) | (bit(p.D6) << 2) | (bit(p.D7) << 3));
  }

  /** Shows what each pin is doing on the virtual board. */
  private sync() {
    const data = this.cpu.data;
    const now = this.cpu.cycles;
    const steady = (STEADY_MS * CLOCK_HZ) / 1000;
    let tone: { pin: number; hz: number } | null = null;
    for (let pin = 0; pin < PIN_COUNT; pin++) {
      const [port, bit] = PIN_PORT[pin];
      const state = this.ports[port].pinState(bit);
      const t = this.tracks[pin];
      if (state === PinState.Input || state === PinState.InputPullUp) {
        if (this.analogPins.has(pin)) this.board.drivePin(pin, 'analog', 0);
        else this.board.drivePin(pin, state === PinState.InputPullUp ? 'pullup' : 'unset', 0);
        continue;
      }
      const pwm = PWM[pin];
      if (pwm && data[pwm.tccr] & pwm.com) {
        // analogWrite: the timer makes the pulses; how wide they are is in its compare register.
        this.board.drivePin(pin, 'pwm', data[pwm.ocr]);
        t.period = 0;
        t.rise = -1;
        continue;
      }
      // Faster than the eye can follow (a servo's pulses, PWM, a tone). A slower blink shows as on and off.
      const flipping = t.period > 0 && t.period < steady && now - t.lastEdge < steady;
      if (!flipping) {
        this.board.drivePin(pin, 'output', state === PinState.High ? 255 : 0);
        continue;
      }
      const us = (t.width * 1e6) / CLOCK_HZ;
      const periodMs = (t.period * 1000) / CLOCK_HZ;
      if (periodMs > 8 && periodMs < 40 && us > 300 && us < 3000) {
        // A servo pulse: 544 µs is 0°, 2400 µs is 180° (the Servo library's own numbers).
        const angle = Math.round(((us - 544) * 180) / (2400 - 544));
        this.board.driveServo(pin, Math.max(0, Math.min(180, angle)));
        continue;
      }
      const duty = Math.max(0, Math.min(1, t.width / t.period));
      this.board.drivePin(pin, 'pwm', Math.round(duty * 255));
      const hz = CLOCK_HZ / t.period;
      if (!tone && hz >= 20 && hz <= 20000) tone = { pin, hz: this.steadyPitch(pin, hz) };
    }
    this.board.driveTone(tone);

    for (const [pin, stick] of this.sticks) {
      stick.chip.idle(now);
      if (stick.chip.version === stick.shown) continue;
      stick.shown = stick.chip.version;
      this.board.drivePixels(pin, stick.chip.colors);
    }

    if (this.lcd.version !== this.lcdShown) {
      this.lcdShown = this.lcd.version;
      const { col, row } = this.lcd.cursor();
      this.board.showLcd(this.lcd.rows(), col, row);
    }

    if (this.serialOut) {
      const text = this.serialOut.replace(/\r/g, '');
      this.serialOut = '';
      this.hooks.print?.(text);
    }
    if (this.serialIn.length && !this.usart.rxBusy) this.feedSerial();
  }

  // ── Pins coming in ───────────────────────────────────────────────────

  /** The circuit or the controls changed: read the input pins again, and find the LCD's and IR's pins. */
  private boardChanged() {
    const e = this.board.electrics();
    const wired = e.wired;
    const lcd = wired.lcd;
    const lcdPins = lcd && Object.keys(lcd).length === 6 ? (lcd as LcdPins) : null;
    if (JSON.stringify(lcdPins) !== JSON.stringify(this.lcdPins)) {
      this.lcdPins = lcdPins;
      // The screen is happy with whatever pins it is wired to: the program has to use those.
      if (lcdPins) this.board.lcd.setup(lcdPins);
    }
    if (wired.ir !== this.irPin) {
      this.irPin = wired.ir;
      if (wired.ir !== null) this.board.ir.setup(wired.ir);
    }
    const sticks = new Set(wired.pixels);
    for (const pin of this.sticks.keys()) if (!sticks.has(pin)) this.sticks.delete(pin);
    for (const pin of sticks) if (!this.sticks.has(pin)) this.sticks.set(pin, { chip: new Ws2812(MAX_PIXELS), shown: 0 });
    if (JSON.stringify(wired.sonars) !== JSON.stringify(this.sonars)) {
      this.sonars = wired.sonars;
      this.echoHigh = new Map(wired.sonars.map((s) => [s.echo, false]));
    }
    this.readInputs();
  }

  /**
   * A distance sensor's answer to a ping: a moment after Trig drops it raises Echo, and holds
   * it up for as long as sound takes to reach whatever is in front of it and come back.
   * The program times that with pulseIn().
   */
  private ping(sonar: { trig: number; echo: number }) {
    const { echo } = sonar;
    const cm = this.board.electrics().readDistance(sonar.trig, echo);
    // No answer without power, and one ping at a time.
    if (cm <= 0 || this.echoHigh.get(echo) !== false || this.pinging.has(echo)) return;
    const [port, bit] = PIN_PORT[echo];
    const cycles = (us: number) => Math.round((us * CLOCK_HZ) / 1e6);
    const set = (high: boolean) => {
      // The circuit changed while the sound was on its way: this sensor is gone.
      if (this.stopped || !this.echoHigh.has(echo)) return false;
      this.echoHigh.set(echo, high);
      this.ports[port].setPin(bit, high);
      return true;
    };
    this.pinging.add(echo);
    this.cpu.addClockEvent(() => {
      this.pinging.delete(echo);
      // Half a centimetre further than the slider says, so a whole number isn't on the edge between two readings.
      if (set(true)) this.cpu.addClockEvent(() => set(false), cycles((cm + 0.5) * SONAR_US_PER_CM));
    }, cycles(SONAR_BURST_US));
  }

  private readInputs() {
    const e = this.board.electrics();
    for (let pin = 0; pin < PIN_COUNT; pin++) {
      const [port, bit] = PIN_PORT[pin];
      const state = this.ports[port].pinState(bit);
      if (state !== PinState.Input && state !== PinState.InputPullUp) continue;
      const high = pin === this.irPin ? this.irHigh : (this.echoHigh.get(pin) ?? e.readDigital(pin, state === PinState.InputPullUp));
      this.ports[port].setPin(bit, high);
    }
  }

  /** A remote button: the receiver's pin goes low and high in the NEC pattern for its code. */
  private sendIr(code: number) {
    if (this.irPin === null) return;
    const pin = this.irPin;
    const [port, bit] = PIN_PORT[pin];
    const steps = necSteps(code);
    let i = 0;
    const next = () => {
      if (this.stopped || this.irPin !== pin) return;
      if (i >= steps.length) {
        this.irHigh = true;
        this.ports[port].setPin(bit, true);
        return;
      }
      const step = steps[i++];
      this.irHigh = step.high;
      this.ports[port].setPin(bit, step.high);
      this.cpu.addClockEvent(next, Math.round((step.us * CLOCK_HZ) / 1e6));
    };
    next();
  }

  private queueSerial(text: string) {
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      for (const ch of line.trim() + '\n') this.serialIn.push(ch.charCodeAt(0) & 0xff);
    }
    this.feedSerial();
  }

  private feedSerial() {
    if (!this.serialIn.length || this.usart.rxBusy) return;
    if (this.usart.writeByte(this.serialIn[0])) this.serialIn.shift();
  }
}
