/**
 * Works out which kit parts a program uses, so the simulator can put them on
 * the breadboard and wire them up without the user building the circuit.
 */
import type * as BlocklyTypes from 'blockly/core';
import { DEFAULT_IR_PIN, DEFAULT_LCD_PINS, motorPinsOf } from '@/blockly/generator';
import { MINI_REMOTE_BUTTONS, KIT_REMOTE_BUTTONS } from '@/blockly/blocks';
import { analogPinOffset, type Circuit, type CircuitPart, MAX_PIXELS, PIXEL_COUNT, pixelCount, type PixelShape } from './circuit';
import { type ChipState, type Controls, evaluate } from './electrics';

export type LedColor = 'red' | 'yellow' | 'green' | 'blue' | 'white';
export type SensorKind = 'POT' | 'LIGHT' | 'TMP36';
export type LcdPins = { RS: number; EN: number; D4: number; D5: number; D6: number; D7: number };
export type MotorPins = { EN: number; IN1: number; IN2: number };

export type Part =
  | { kind: 'led'; pin: number; color: LedColor }
  | { kind: 'rgb'; pins: { R: number; G: number; B: number } }
  | { kind: 'button'; pin: number; pullup: boolean }
  | { kind: 'tilt'; pin: number; pullup: boolean }
  | { kind: 'ultrasonic'; trig: number; echo: number }
  | { kind: 'motor'; pins: MotorPins }
  | { kind: 'sensor'; pin: number; sensor: SensorKind; label: string }
  | { kind: 'servo'; pin: number }
  | { kind: 'buzzer'; pin: number }
  | { kind: 'lcd'; pins: LcdPins }
  | { kind: 'ir'; pin: number; remote: 'mini' | 'kit' }
  | { kind: 'pixels'; pin: number; count?: number; chain?: PixelLink[] };

/** One stick, ring or strip in a chain of color LEDs; strips say how many LEDs they have. */
export type PixelLink = { shape?: PixelShape; count?: number };

export type RemoteButton = { label: string; code: number };
export const REMOTES: Record<'mini' | 'kit', RemoteButton[]> = {
  mini: MINI_REMOTE_BUTTONS.map(([label, code]) => ({ label, code: Number(code) })),
  kit: KIT_REMOTE_BUTTONS.map(([label, code]) => ({ label, code: Number(code) })),
};

const LED_COLORS: LedColor[] = ['red', 'yellow', 'green', 'blue', 'white'];

/** Starting values for the sensor sliders: knob in the middle, a lit room, 22 °C. */
export const SENSOR_DEFAULTS: Record<SensorKind, number> = { POT: 512, LIGHT: 600, TMP36: 147 };

export function partsFromWorkspace(ws: BlocklyTypes.Workspace, fqbn = 'arduino:avr:uno'): Part[] {
  const offset = analogPinOffset(fqbn);
  const toPin = (v: string) => (/^A\d+$/i.test(v) ? offset + Number(v.slice(1)) : Number(v));
  const pinOf = (b: BlocklyTypes.Block, field = 'PIN') => toPin(String(b.getFieldValue(field)));

  const leds = new Set<number>();
  const buttons = new Map<number, boolean>();
  const tilts = new Map<number, boolean>();
  const rgbs = new Map<string, { R: number; G: number; B: number }>();
  const sonars = new Map<string, { trig: number; echo: number }>();
  let usesMotor = false;
  const sensors = new Map<number, SensorKind>();
  const servos = new Set<number>();
  const buzzers = new Set<number>();
  const pixels = new Set<number>();
  const pixelCounts = new Map<number, number>();
  let lcd: LcdPins | null = null;
  let usesLcd = false;
  let irPin: number | null = null;
  let usesIr = false;
  let remote: 'mini' | 'kit' = 'mini';

  for (const b of ws.getAllBlocks(false)) {
    if (!b.isEnabled()) continue;
    switch (b.type) {
      case 'led_set':
      case 'led_brightness':
      case 'pin_digital_write':
      case 'pin_analog_write':
        leds.add(pinOf(b));
        break;
      case 'rgb_set': {
        const pins = { R: pinOf(b, 'R'), G: pinOf(b, 'G'), B: pinOf(b, 'B') };
        rgbs.set(`${pins.R},${pins.G},${pins.B}`, pins);
        break;
      }
      case 'button_pressed':
        buttons.set(pinOf(b), b.getFieldValue('WIRING') === 'PULLUP');
        break;
      case 'tilt_tilted':
        tilts.set(pinOf(b), b.getFieldValue('WIRING') === 'PULLUP');
        break;
      case 'distance_read': {
        const pins = { trig: pinOf(b, 'TRIG'), echo: pinOf(b, 'ECHO') };
        sonars.set(`${pins.trig},${pins.echo}`, pins);
        break;
      }
      case 'motor_setup':
      case 'motor_spin':
      case 'motor_stop':
        usesMotor = true;
        break;
      case 'pin_digital_read':
        if (!buttons.has(pinOf(b))) buttons.set(pinOf(b), false);
        break;
      case 'sensor_read':
        sensors.set(pinOf(b), b.getFieldValue('KIND') as SensorKind);
        break;
      case 'pin_analog_read':
        if (!sensors.has(pinOf(b))) sensors.set(pinOf(b), 'POT');
        break;
      case 'servo_write':
        servos.add(pinOf(b));
        break;
      case 'tone_play':
      case 'tone_stop':
      case 'tone_melody':
      case 'tone_melody_each':
        buzzers.add(pinOf(b));
        break;
      case 'pixels_set':
      case 'pixels_fill':
      case 'pixels_fill_range':
      case 'pixels_clear':
      case 'pixels_brightness':
        pixels.add(pinOf(b));
        break;
      case 'pixels_setup':
        pixels.add(pinOf(b));
        pixelCounts.set(pinOf(b), Number(b.getFieldValue('COUNT')) || PIXEL_COUNT);
        break;
      case 'lcd_setup':
        lcd = { RS: pinOf(b, 'RS'), EN: pinOf(b, 'EN'), D4: pinOf(b, 'D4'), D5: pinOf(b, 'D5'), D6: pinOf(b, 'D6'), D7: pinOf(b, 'D7') };
        break;
      case 'lcd_print':
      case 'lcd_set_cursor':
      case 'lcd_clear':
        usesLcd = true;
        break;
      case 'ir_setup':
        irPin = pinOf(b);
        break;
      case 'ir_button_21':
        remote = 'kit';
        usesIr = true;
        break;
      case 'ir_button':
      case 'ir_code_pressed':
      case 'ir_any':
      case 'ir_last_code':
        usesIr = true;
        break;
    }
  }

  const parts: Part[] = [];
  const motorPins = motorPinsOf(ws);
  const motor: MotorPins | null = usesMotor ? { EN: toPin(motorPins.EN), IN1: toPin(motorPins.IN1), IN2: toPin(motorPins.IN2) } : null;
  // A pin that belongs to an RGB LED, a tilt switch, a distance sensor or the motor driver is not also a plain LED or button.
  const taken = new Set<number>([
    ...[...rgbs.values()].flatMap((p) => [p.R, p.G, p.B]),
    ...tilts.keys(),
    ...[...sonars.values()].flatMap((p) => [p.trig, p.echo]),
    ...(motor ? Object.values(motor) : []),
  ]);
  // Highest pin first, so a traffic light on 4, 3, 2 comes out red, yellow, green.
  [...leds]
    .filter((pin) => !taken.has(pin))
    .sort((a, b) => b - a)
    .forEach((pin, i) => parts.push({ kind: 'led', pin, color: LED_COLORS[i % LED_COLORS.length] }));
  for (const pins of rgbs.values()) parts.push({ kind: 'rgb', pins });
  for (const [pin, pullup] of [...buttons].sort((a, b) => a[0] - b[0])) if (!taken.has(pin)) parts.push({ kind: 'button', pin, pullup });
  for (const [pin, pullup] of [...tilts].sort((a, b) => a[0] - b[0])) parts.push({ kind: 'tilt', pin, pullup });
  for (const [pin, sensor] of [...sensors].sort((a, b) => a[0] - b[0])) {
    parts.push({ kind: 'sensor', pin, sensor, label: `A${pin - offset}` });
  }
  for (const pin of [...servos].sort((a, b) => a - b)) parts.push({ kind: 'servo', pin });
  for (const pin of [...buzzers].sort((a, b) => a - b)) parts.push({ kind: 'buzzer', pin });
  for (const pins of sonars.values()) parts.push({ kind: 'ultrasonic', ...pins });
  if (motor) parts.push({ kind: 'motor', pins: motor });
  if (lcd || usesLcd) {
    const d = DEFAULT_LCD_PINS;
    parts.push({ kind: 'lcd', pins: lcd ?? { RS: +d.RS, EN: +d.EN, D4: +d.D4, D5: +d.D5, D6: +d.D6, D7: +d.D7 } });
  }
  for (const pin of [...pixels].sort((a, b) => a - b)) {
    const count = pixelCounts.get(pin);
    parts.push(count && count !== PIXEL_COUNT ? { kind: 'pixels', pin, count } : { kind: 'pixels', pin });
  }
  if (usesIr || irPin !== null) parts.push({ kind: 'ir', pin: irPin ?? Number(DEFAULT_IR_PIN), remote });
  return parts;
}

/** The parts with some LEDs in colours of their own, by pin (an example's baubles and star). */
export function withLedColors(parts: Part[], colors?: Record<number, LedColor>): Part[] {
  if (!colors) return parts;
  return parts.map((p) => (p.kind === 'led' && colors[p.pin] ? { ...p, color: colors[p.pin] } : p));
}

/**
 * The program only says "color LEDs on pin 6", not whether they're a stick, a ring, a strip
 * or a ring chained to a strip. Keep the ones already on the desk, so building the circuit
 * again doesn't swap your ring for a stick: each pin gets the chain wired to it, and a pin
 * with none gets the next color LEDs that aren't wired to anything yet.
 */
export function withPixelChains(parts: Part[], circuit: Circuit): Part[] {
  const onDesk = circuit.parts.filter((p) => p.kind === 'pixels');
  if (!onDesk.length) return parts;
  const { chains } = evaluate(circuit, IDLE_CHIP, NO_CONTROLS).wired;
  const byId = new Map(onDesk.map((p) => [p.id, p]));
  const chained = new Set(chains.flatMap((c) => c.ids));
  const loose = onDesk.filter((p) => !chained.has(p.id));
  return parts.map((p) => {
    if (p.kind !== 'pixels') return p;
    const ids = chains.find((c) => c.pin === p.pin)?.ids ?? (loose.length ? [loose.shift()!.id] : null);
    if (!ids) return p;
    const chain = ids.map((id) => linkOf(byId.get(id)!));
    if (p.count) fitChain(chain, p.count);
    return { ...p, chain };
  });
}

/**
 * Makes a chain as long as the program says: the strip at its end is cut to fit,
 * or, if it ends in a stick or ring, more of the same are added when the LEDs it is
 * short of fill whole ones (16 on a ring is two rings), and a strip for them otherwise.
 */
function fitChain(chain: PixelLink[], count: number) {
  const total = chain.reduce((sum, link) => sum + pixelCount(link), 0);
  const last = chain[chain.length - 1];
  const short = Math.min(count, MAX_PIXELS) - total;
  if (last.shape === 'strip') {
    const fits = count - (total - pixelCount(last));
    if (fits >= 1) chain[chain.length - 1] = { shape: 'strip', count: Math.min(fits, MAX_PIXELS) };
  } else if (short > 0 && short % PIXEL_COUNT === 0 && short <= MAX_SAME * PIXEL_COUNT) {
    for (let i = 0; i < short / PIXEL_COUNT; i++) chain.push({ ...last });
  } else if (short > 0) chain.push({ shape: 'strip', count: short });
}
/** The most rings or sticks "Assemble it for me" lines up in a row; past that, it adds a strip. */
const MAX_SAME = 4;

const linkOf = (p: CircuitPart): PixelLink =>
  p.shape === 'strip' ? { shape: 'strip', count: pixelCount(p) } : p.shape ? { shape: p.shape } : {};

/** The links of a part's chain: what's on the desk, or else a stick for 8 LEDs and a strip for any other count. */
export function pixelChain(p: Extract<Part, { kind: 'pixels' }>): PixelLink[] {
  if (p.chain?.length) return p.chain;
  return p.count && p.count !== PIXEL_COUNT ? [{ shape: 'strip', count: p.count }] : [{}];
}

/** A chip that does nothing, with as many pins as a Mega, to see what is wired where. */
const IDLE_CHIP: ChipState = {
  modes: Array(70).fill('unset'),
  levels: Array(70).fill(0),
  servos: new Map<number, number>(),
  tone: null,
  irPin: -1,
  lcdPins: { RS: -1, EN: -1, D4: -1, D5: -1, D6: -1, D7: -1 },
  analogOffset: 14,
};
const NO_CONTROLS: Controls = { pressed: new Set<string>(), values: new Map<string, number>() };

/** The pins a part is wired to, for the hint about pins with nothing plugged in. The LCD has hints of its own. */
export function partPins(p: Part): number[] {
  if (p.kind === 'rgb') return [p.pins.R, p.pins.G, p.pins.B];
  if (p.kind === 'ultrasonic') return [p.trig, p.echo];
  if (p.kind === 'motor') return [p.pins.EN, p.pins.IN1, p.pins.IN2];
  return 'pin' in p ? [p.pin] : [];
}

/** A stable key, to tell when the parts really change. */
export const partsKey = (parts: Part[]) => JSON.stringify(parts);
