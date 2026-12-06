import { describe, expect, test } from 'bun:test';
import { Blockly, examples } from '@/blockly';
import { LiveRunner } from '@/live/interpreter';
import { SimBoard } from './board';
import { partsFromWorkspace } from './parts';

function exampleWorkspace(id: string) {
  const ws = new Blockly.Workspace();
  Blockly.serialization.workspaces.load(examples.find((e) => e.id === id)!.workspace, ws);
  return ws;
}

/** Runs a program on the simulator for a while, then stops it. */
async function runFor(board: SimBoard, ws: Blockly.Workspace, ms: number, during?: () => void | Promise<void>) {
  const runner = new LiveRunner(board);
  const run = runner.runProgram(ws);
  await during?.();
  await Bun.sleep(ms);
  runner.stop();
  await run;
}

describe('simulator parts', () => {
  test('every example gets parts', () => {
    const kinds = (id: string) => partsFromWorkspace(exampleWorkspace(id)).map((p) => p.kind);
    expect(kinds('blink')).toEqual(['led']);
    expect(kinds('button')).toEqual(['led', 'button']);
    expect(kinds('servo-knob')).toEqual(['sensor', 'servo']);
    expect(kinds('lcd-counter')).toEqual(['lcd']);
    expect(kinds('remote-led')).toContain('ir');
  });

  test('traffic light LEDs are red, yellow, green', () => {
    const leds = partsFromWorkspace(exampleWorkspace('traffic'));
    expect(leds).toEqual([
      { kind: 'led', pin: 4, color: 'red' },
      { kind: 'led', pin: 3, color: 'yellow' },
      { kind: 'led', pin: 2, color: 'green' },
    ]);
  });

  test('analog pins are numbered like the board', () => {
    const [knob] = partsFromWorkspace(exampleWorkspace('servo-knob'));
    expect(knob).toEqual({ kind: 'sensor', pin: 14, sensor: 'POT', label: 'A0' });
  });
});

describe('simulator board', () => {
  test('blink turns pin 13 on', async () => {
    const board = new SimBoard();
    await runFor(board, exampleWorkspace('blink'), 50);
    expect(board.snapshot().levels[13]).toBe(255);
  });

  test('fade sets PWM brightness', async () => {
    const board = new SimBoard();
    await runFor(board, exampleWorkspace('fade'), 200);
    const level = board.snapshot().levels[9];
    expect(level).toBeGreaterThan(0);
    expect(level).toBeLessThan(255);
    expect(board.snapshot().modes[9]).toBe('pwm');
  });

  test('the knob moves the servo', async () => {
    const board = new SimBoard();
    board.setAnalog(14, 1023);
    await runFor(board, exampleWorkspace('servo-knob'), 60);
    expect(board.snapshot().servos.get(9)).toBe(180);
  });

  test('holding the button lights the LED', async () => {
    const board = new SimBoard();
    await runFor(board, exampleWorkspace('button'), 40);
    expect(board.snapshot().levels[13]).toBe(0);
    board.setPressed(2, true);
    await runFor(board, exampleWorkspace('button'), 40);
    expect(board.snapshot().levels[13]).toBe(255);
  });

  test('a button wired to GND reads LOW when pressed', async () => {
    const board = new SimBoard();
    board.setPressed(7, true);
    expect(await board.digitalRead(7, true)).toBe(false);
    board.setPressed(7, false);
    expect(await board.digitalRead(7, true)).toBe(true);
  });

  test('the LCD counter writes on the screen', async () => {
    const board = new SimBoard();
    await runFor(board, exampleWorkspace('lcd-counter'), 50);
    const [top, bottom] = board.snapshot().lcd.rows;
    expect(top.trim()).toBe('Hello, maker!');
    expect(bottom.trim()).toBe('0');
  });

  test('LCD text stops at the edge of the screen', () => {
    const board = new SimBoard();
    board.lcd.setCursor(12, 1);
    board.lcd.print('overflow');
    expect(board.snapshot().lcd.rows[1]).toBe('            over');
  });

  test('remote buttons are seen once per press', async () => {
    const board = new SimBoard();
    board.pressRemote(24);
    expect(board.ir.pressed(82)).toBe(false);
    expect(board.ir.pressed(24)).toBe(true);
    expect(board.ir.pressed(24)).toBe(false);
    board.pressRemote(70);
    expect(board.ir.anyPressed()).toBe(true);
    expect(board.ir.lastCode()).toBe(70);
  });

  test('the remote example turns the LED on with ▲', async () => {
    const board = new SimBoard();
    await runFor(board, exampleWorkspace('remote-led'), 40, () => board.pressRemote(24));
    expect(board.snapshot().levels[13]).toBe(255);
  });

  test('sound plays and stops by itself', async () => {
    const board = new SimBoard();
    board.sound.play(8, 440, 30);
    expect(board.snapshot().tone?.hz).toBe(440);
    await Bun.sleep(50);
    expect(board.snapshot().tone).toBeNull();
  });

  test('reset turns outputs off and clears the screen', async () => {
    const board = new SimBoard();
    await board.digitalWrite(13, true);
    board.lcd.print('hi');
    board.reset();
    expect(board.snapshot().levels[13]).toBe(0);
    expect(board.snapshot().lcd.rows[0].trim()).toBe('');
  });
});
