/**
 * A small Firmata client: just enough of the protocol to drive an Arduino
 * running StandardFirmata from the computer (Live mode).
 * https://github.com/firmata/protocol
 */

export type Transport = {
  write(bytes: number[]): Promise<void>;
};

const REPORT_VERSION = 0xf9;
const SYSTEM_RESET = 0xff;
const DIGITAL_MESSAGE = 0x90;
const ANALOG_MESSAGE = 0xe0;
const REPORT_ANALOG = 0xc0;
const REPORT_DIGITAL = 0xd0;
const SET_PIN_MODE = 0xf4;
const SET_DIGITAL_PIN_VALUE = 0xf5;
const START_SYSEX = 0xf0;
const END_SYSEX = 0xf7;
const EXTENDED_ANALOG = 0x6f;
const SAMPLING_INTERVAL = 0x7a;

export const PinMode = {
  INPUT: 0,
  OUTPUT: 1,
  ANALOG: 2,
  PWM: 3,
  SERVO: 4,
  PULLUP: 0x0b,
} as const;
type PinModeValue = (typeof PinMode)[keyof typeof PinMode];

/** Where A0 is in the digital pin numbering, per board. */
export function analogPinOffset(fqbn: string) {
  if (fqbn.includes(':mega')) return 54;
  if (fqbn.includes(':leonardo')) return 18;
  return 14;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Firmata {
  version: string | null = null;
  private buffer: number[] = [];
  private modes = new Map<number, PinModeValue>();
  private ports = new Map<number, number>(); // digital port → 8 pin bits
  private reportingPorts = new Set<number>();
  private analog = new Map<number, number>(); // channel → 0..1023
  private reportingAnalog = new Set<number>();
  private versionWaiters: (() => void)[] = [];

  constructor(
    private transport: Transport,
    private fqbn = 'arduino:avr:uno',
  ) {}

  /** Feed bytes received from the board. */
  receive(bytes: ArrayLike<number>) {
    for (let i = 0; i < bytes.length; i++) this.buffer.push(bytes[i]);
    this.parse();
  }

  private parse() {
    const b = this.buffer;
    while (b.length > 0) {
      const cmd = b[0];
      if (cmd === START_SYSEX) {
        const end = b.indexOf(END_SYSEX);
        if (end < 0) return; // wait for the rest
        b.splice(0, end + 1);
        continue;
      }
      if (cmd < 0x80) {
        b.shift(); // stray data byte
        continue;
      }
      const type = cmd < 0xf0 ? cmd & 0xf0 : cmd;
      if (type === REPORT_VERSION || type === DIGITAL_MESSAGE || type === ANALOG_MESSAGE) {
        if (b.length < 3) return;
        const [, lsb, msb] = b.splice(0, 3);
        if (type === REPORT_VERSION) {
          this.version = `${lsb}.${msb}`;
          this.versionWaiters.splice(0).forEach((w) => w());
        } else if (type === DIGITAL_MESSAGE) {
          this.ports.set(cmd & 0x0f, lsb | (msb << 7));
        } else {
          this.analog.set(cmd & 0x0f, lsb | (msb << 7));
        }
        continue;
      }
      b.shift(); // something we don't use
    }
  }

  /** Resolves once the board has said hello, or rejects after `timeoutMs`. */
  async ready(timeoutMs = 4000) {
    if (!this.version) {
      const answered = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('No answer from the board')), timeoutMs);
        this.versionWaiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
      // Ask, in case the board was already running and won't announce itself.
      await this.transport.write([REPORT_VERSION]);
      await answered;
    }
    await this.transport.write([START_SYSEX, SAMPLING_INTERVAL, 19 & 0x7f, 0, END_SYSEX]);
  }

  async reset() {
    this.modes.clear();
    this.reportingPorts.clear();
    this.reportingAnalog.clear();
    await this.transport.write([SYSTEM_RESET]);
  }

  /** Converts "A0" or "13" to a digital pin number. */
  pinNumber(pin: string | number): number {
    if (typeof pin === 'number') return pin;
    if (/^A\d+$/i.test(pin)) return analogPinOffset(this.fqbn) + Number(pin.slice(1));
    return Number(pin);
  }

  async pinMode(pin: number, mode: PinModeValue) {
    if (this.modes.get(pin) === mode) return;
    this.modes.set(pin, mode);
    await this.transport.write([SET_PIN_MODE, pin, mode]);
  }

  async digitalWrite(pin: number, high: boolean) {
    await this.pinMode(pin, PinMode.OUTPUT);
    await this.transport.write([SET_DIGITAL_PIN_VALUE, pin, high ? 1 : 0]);
  }

  private async writeAnalog(pin: number, value: number) {
    const v = Math.max(0, Math.round(value));
    if (pin < 16) {
      await this.transport.write([ANALOG_MESSAGE | pin, v & 0x7f, (v >> 7) & 0x7f]);
    } else {
      await this.transport.write([START_SYSEX, EXTENDED_ANALOG, pin, v & 0x7f, (v >> 7) & 0x7f, END_SYSEX]);
    }
  }

  async analogWrite(pin: number, value: number) {
    await this.pinMode(pin, PinMode.PWM);
    await this.writeAnalog(pin, Math.min(255, value));
  }

  async servoWrite(pin: number, angle: number) {
    await this.pinMode(pin, PinMode.SERVO);
    await this.writeAnalog(pin, Math.min(180, angle));
  }

  async digitalRead(pin: number, pullup = false): Promise<boolean> {
    await this.pinMode(pin, pullup ? PinMode.PULLUP : PinMode.INPUT);
    const port = pin >> 3;
    if (!this.reportingPorts.has(port)) {
      this.reportingPorts.add(port);
      await this.transport.write([REPORT_DIGITAL | port, 1]);
      await this.waitFor(() => this.ports.has(port));
    }
    return (((this.ports.get(port) ?? 0) >> (pin & 7)) & 1) === 1;
  }

  async analogRead(pin: number): Promise<number> {
    const channel = pin - analogPinOffset(this.fqbn);
    if (channel < 0 || channel > 15) throw new Error(`Pin ${pin} is not an analog pin`);
    await this.pinMode(pin, PinMode.ANALOG);
    if (!this.reportingAnalog.has(channel)) {
      this.reportingAnalog.add(channel);
      await this.transport.write([REPORT_ANALOG | channel, 1]);
      await this.waitFor(() => this.analog.has(channel));
    }
    return this.analog.get(channel) ?? 0;
  }

  private async waitFor(check: () => boolean, timeoutMs = 500) {
    const start = Date.now();
    while (!check() && Date.now() - start < timeoutMs) await sleep(5);
  }
}
