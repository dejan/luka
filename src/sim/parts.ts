/**
 * Works out which kit parts a program uses, so the simulator can put them on
 * the breadboard and wire them up without the user building the circuit.
 */
import type * as BlocklyTypes from 'blockly/core';
import { DEFAULT_IR_PIN, DEFAULT_LCD_PINS } from '@/blockly/generator';
import { MINI_REMOTE_BUTTONS, KIT_REMOTE_BUTTONS } from '@/blockly/blocks';
import { analogPinOffset, type Circuit, type PixelShape } from './circuit';

export type LedColor = 'red' | 'yellow' | 'green' | 'blue' | 'white';
export type SensorKind = 'POT' | 'LIGHT' | 'TMP36';
export type LcdPins = { RS: number; EN: number; D4: number; D5: number; D6: number; D7: number };

export type Part =
  | { kind: 'led'; pin: number; color: LedColor }
  | { kind: 'button'; pin: number; pullup: boolean }
  | { kind: 'sensor'; pin: number; sensor: SensorKind; label: string }
  | { kind: 'servo'; pin: number }
  | { kind: 'buzzer'; pin: number }
  | { kind: 'lcd'; pins: LcdPins }
  | { kind: 'ir'; pin: number; remote: 'mini' | 'kit' }
  | { kind: 'pixels'; pin: number; shape?: PixelShape };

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
  const pinOf = (b: BlocklyTypes.Block, field = 'PIN') => {
    const v = String(b.getFieldValue(field));
    return /^A\d+$/i.test(v) ? offset + Number(v.slice(1)) : Number(v);
  };

  const leds = new Set<number>();
  const buttons = new Map<number, boolean>();
  const sensors = new Map<number, SensorKind>();
  const servos = new Set<number>();
  const buzzers = new Set<number>();
  const pixels = new Set<number>();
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
      case 'button_pressed':
        buttons.set(pinOf(b), b.getFieldValue('WIRING') === 'PULLUP');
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
      case 'pixels_clear':
      case 'pixels_brightness':
        pixels.add(pinOf(b));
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
  // Highest pin first, so a traffic light on 4, 3, 2 comes out red, yellow, green.
  [...leds]
    .sort((a, b) => b - a)
    .forEach((pin, i) => parts.push({ kind: 'led', pin, color: LED_COLORS[i % LED_COLORS.length] }));
  for (const [pin, pullup] of [...buttons].sort((a, b) => a[0] - b[0])) parts.push({ kind: 'button', pin, pullup });
  for (const [pin, sensor] of [...sensors].sort((a, b) => a[0] - b[0])) {
    parts.push({ kind: 'sensor', pin, sensor, label: `A${pin - offset}` });
  }
  for (const pin of [...servos].sort((a, b) => a - b)) parts.push({ kind: 'servo', pin });
  for (const pin of [...buzzers].sort((a, b) => a - b)) parts.push({ kind: 'buzzer', pin });
  if (lcd || usesLcd) {
    const d = DEFAULT_LCD_PINS;
    parts.push({ kind: 'lcd', pins: lcd ?? { RS: +d.RS, EN: +d.EN, D4: +d.D4, D5: +d.D5, D6: +d.D6, D7: +d.D7 } });
  }
  for (const pin of [...pixels].sort((a, b) => a - b)) parts.push({ kind: 'pixels', pin });
  if (usesIr || irPin !== null) parts.push({ kind: 'ir', pin: irPin ?? Number(DEFAULT_IR_PIN), remote });
  return parts;
}

/** The parts with some LEDs in colours of their own, by pin (an example's baubles and star). */
export function withLedColors(parts: Part[], colors?: Record<number, LedColor>): Part[] {
  if (!colors) return parts;
  return parts.map((p) => (p.kind === 'led' && colors[p.pin] ? { ...p, color: colors[p.pin] } : p));
}

/**
 * The program only says "color LEDs on pin 6", not whether they're on a stick or a ring.
 * Keep the shape of the ones already on the desk, in order, so building the circuit
 * again doesn't swap your ring for a stick.
 */
export function withPixelShapes(parts: Part[], circuit: Circuit): Part[] {
  const shapes = circuit.parts.filter((p) => p.kind === 'pixels').map((p) => p.shape);
  let i = 0;
  return parts.map((p) => {
    if (p.kind !== 'pixels') return p;
    const shape = shapes[i++];
    return shape === 'ring' ? { ...p, shape } : p;
  });
}

/** A stable key, to tell when the parts really change. */
export const partsKey = (parts: Part[]) => JSON.stringify(parts);
