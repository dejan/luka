import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { autoCircuit } from '../autowire';
import { SimBoard } from '../board';
import type { Part } from '../parts';
import { Hd44780 } from './lcd';
import { necSteps } from './nec';
import { AvrRunner } from './runner';

/** The fixtures are the .ino next to them, compiled for the Uno (see fixtures/README.md). */
const hex = (name: string) => readFileSync(path.join(import.meta.dir, 'fixtures', name, `${name}.hex`), 'utf8');

function boot(name: string, parts: Part[]) {
  const board = new SimBoard();
  board.setCircuit(autoCircuit(parts));
  const printed: string[] = [];
  const runner = new AvrRunner(board, hex(name), { print: (t) => printed.push(t) });
  return { board, runner, serial: () => printed.join('') };
}

/** Runs the program in 10 ms steps, the way the window does. */
function run(runner: AvrRunner, ms: number) {
  for (let t = 0; t < ms; t += 10) runner.runFor(10);
}

describe('HD44780', () => {
  /** What LiquidCrystal sends, in 4-bit mode. */
  function send(lcd: Hd44780, rs: boolean, byte: number) {
    lcd.strobe(rs, byte >> 4);
    lcd.strobe(rs, byte & 0xf);
  }
  function begin() {
    const lcd = new Hd44780();
    for (const n of [3, 3, 3, 2]) lcd.strobe(false, n);
    send(lcd, false, 0x28); // 4-bit, 2 lines
    send(lcd, false, 0x0c); // display on
    send(lcd, false, 0x01); // clear
    send(lcd, false, 0x06); // left to right
    return lcd;
  }
  const print = (lcd: Hd44780, text: string) => [...text].forEach((c) => send(lcd, true, c.charCodeAt(0)));

  test('prints, moves the cursor and clears', () => {
    const lcd = begin();
    print(lcd, 'Hi');
    send(lcd, false, 0x80 | 0x40 | 3); // setCursor(3, 1)
    print(lcd, 'there');
    expect(lcd.rows()).toEqual(['Hi              ', '   there        ']);
    expect(lcd.cursor()).toEqual({ col: 8, row: 1 });
    send(lcd, false, 0x01);
    expect(lcd.rows()).toEqual([' '.repeat(16), ' '.repeat(16)]);
  });

  test('scrolls and turns the display off', () => {
    const lcd = begin();
    print(lcd, 'abc');
    send(lcd, false, 0x18); // scrollDisplayLeft
    expect(lcd.rows()[0].startsWith('bc ')).toBe(true);
    send(lcd, false, 0x08); // noDisplay
    expect(lcd.rows()[0].trim()).toBe('');
  });
});

test('NEC pulses carry the address, the command and their inverses', () => {
  const steps = necSteps(0x45);
  expect(steps.length).toBe(2 + 64 + 1);
  const bits: number[] = [];
  for (let i = 3; i < 67; i += 2) bits.push(steps[i].us > 1000 ? 1 : 0);
  const byte = (n: number) => bits.slice(n * 8, n * 8 + 8).reduce((v, b, i) => v | (b << i), 0);
  expect([byte(0), byte(1), byte(2), byte(3)]).toEqual([0x00, 0xff, 0x45, 0xba]);
});

describe('C++ on the emulated chip', () => {
  test('blinks pin 13 and talks over serial', () => {
    const { board, runner, serial } = boot('blink', []);
    run(runner, 50);
    expect(board.snapshot().levels[13]).toBe(255);
    run(runner, 100);
    expect(board.snapshot().levels[13]).toBe(0);
    expect(serial()).toContain('Hello from C++\n');
    board.sendSerial('ping');
    run(runner, 300);
    expect(serial()).toContain('You said: ping');
  });

  test('analogWrite, a button, a knob and a buzzer', () => {
    const { board, runner, serial } = boot('lights', [
      { kind: 'led', pin: 6, color: 'red' },
      { kind: 'led', pin: 13, color: 'green' },
      { kind: 'button', pin: 2, pullup: true },
      { kind: 'sensor', pin: 14, sensor: 'POT', label: 'A0' },
      { kind: 'buzzer', pin: 8 },
    ]);
    const parts = board.snapshot().circuit.parts;
    const button = parts.find((p) => p.kind === 'button')!;
    const knob = parts.find((p) => p.kind === 'pot')!;
    board.setValue(knob.id, 700);
    run(runner, 100);
    const snap = board.snapshot();
    expect(snap.modes[6]).toBe('pwm');
    expect(snap.levels[6]).toBe(64);
    expect(snap.levels[13]).toBe(0);
    expect(snap.tone?.pin).toBe(8);
    expect(Math.abs(snap.tone!.hz - 440)).toBeLessThan(3);
    expect(snap.electrics.buzzing.size).toBe(1);
    expect(serial()).toContain('700\n');
    board.setPressed(button.id, true);
    run(runner, 50);
    expect(board.snapshot().levels[13]).toBe(255);
  });

  test('a high note keeps one pitch while its interrupt runs a little late now and then', () => {
    const { board, runner } = boot('wobble', [{ kind: 'buzzer', pin: 8 }]);
    const pitches: number[] = [];
    board.subscribe(() => {
      const tone = board.snapshot().tone;
      if (tone && tone.hz !== pitches.at(-1)) pitches.push(tone.hz);
    });
    run(runner, 2000);
    // Each new pitch would start the sound again, with a click.
    expect(pitches.length).toBe(1);
    expect(Math.abs(pitches[0] - 2101)).toBeLessThan(5);
  });

  test('the LCD reads its letters off the pins', () => {
    const { board, runner } = boot('lcd', [{ kind: 'lcd', pins: { RS: 12, EN: 11, D4: 5, D5: 4, D6: 3, D7: 2 } }]);
    run(runner, 300);
    const lcd = board.snapshot().lcd;
    expect(lcd.rows[0]).toBe('Hello, C++!     ');
    expect(lcd.rows[1]).toMatch(/^Count: \d+/);
    const lcdPart = board.snapshot().circuit.parts.find((p) => p.kind === 'lcd')!;
    expect(board.electrics().lcd.get(lcdPart.id)?.text).toBe('ok');
  });

  test('a servo goes to the angle its pulses ask for', () => {
    const { board, runner } = boot('servo', [{ kind: 'servo', pin: 9 }]);
    const servo = board.snapshot().circuit.parts.find((p) => p.kind === 'servo')!;
    run(runner, 300);
    expect(Math.abs(board.electrics().servo.get(servo.id)! - 45)).toBeLessThanOrEqual(1);
    run(runner, 1000);
    expect(Math.abs(board.electrics().servo.get(servo.id)! - 135)).toBeLessThanOrEqual(1);
  });

  test('pulseIn times a distance sensor\'s echo', () => {
    const { board, runner, serial } = boot('distance', [{ kind: 'ultrasonic', trig: 7, echo: 12 }]);
    const sensor = board.snapshot().circuit.parts.find((p) => p.kind === 'ultrasonic')!;
    const last = () => Number(serial().trim().split('\n').pop());
    for (const cm of [5, 30, 150, 400]) {
      board.setValue(sensor.id, cm);
      run(runner, 300);
      expect(Math.abs(last() - cm)).toBeLessThanOrEqual(1);
    }
    // With its power wire pulled out, no echo comes back, and the program reads 0.
    const circuit = board.snapshot().circuit;
    board.setCircuit({ ...circuit, wires: circuit.wires.filter((w) => !w.a.endsWith(':VCC') && !w.b.endsWith(':VCC')) });
    run(runner, 300);
    expect(last()).toBe(0);
  });

  test('IRremote decodes the remote', () => {
    const { board, runner, serial } = boot('ir', [{ kind: 'ir', pin: 11, remote: 'mini' }]);
    run(runner, 100);
    expect(board.pressRemote(69)).toBe(true);
    run(runner, 200);
    expect(serial()).toContain('code 69');
  });
});
