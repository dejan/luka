import { describe, expect, test } from 'bun:test';
import { Blockly, examples } from '@/blockly';
import { Firmata } from './firmata';
import { LiveRunner, LiveUnsupported } from './interpreter';

/** A pretend Arduino running StandardFirmata. */
function fakeBoard(fqbn = 'arduino:avr:uno') {
  const sent: number[][] = [];
  const state = { analog: [512, 0, 0, 0, 0, 0], port0: 0 };
  const firmata: Firmata = new Firmata(
    {
      async write(bytes) {
        sent.push(bytes);
        const [cmd] = bytes;
        if (cmd === 0xf9) queueMicrotask(() => firmata.receive([0xf9, 2, 5]));
        if ((cmd & 0xf0) === 0xc0) {
          const ch = cmd & 0x0f;
          const v = state.analog[ch];
          queueMicrotask(() => firmata.receive([0xe0 | ch, v & 0x7f, v >> 7]));
        }
        if ((cmd & 0xf0) === 0xd0 && (cmd & 0x0f) === 0) {
          queueMicrotask(() => firmata.receive([0x90, state.port0 & 0x7f, state.port0 >> 7]));
        }
      },
    },
    fqbn,
  );
  return { firmata, sent, state };
}

function workspaceFrom(json: object) {
  const ws = new Blockly.Workspace();
  Blockly.serialization.workspaces.load(json, ws);
  return ws;
}

describe('firmata', () => {
  test('handshake reads the firmware version', async () => {
    const { firmata } = fakeBoard();
    await firmata.ready(500);
    expect(firmata.version).toBe('2.5');
  });

  test('parses split messages', () => {
    const { firmata } = fakeBoard();
    firmata.receive([0xf0, 0x79, 2, 5, 0x41]); // partial sysex
    firmata.receive([0, 0xf7, 0xe1, 0x7f]);
    firmata.receive([0x07]);
    expect((firmata as any).analog.get(1)).toBe(1023);
  });

  test('digital write sets the mode once', async () => {
    const { firmata, sent } = fakeBoard();
    await firmata.digitalWrite(13, true);
    await firmata.digitalWrite(13, false);
    expect(sent).toEqual([
      [0xf4, 13, 1],
      [0xf5, 13, 1],
      [0xf5, 13, 0],
    ]);
  });

  test('servo and analog pins', async () => {
    const { firmata, sent } = fakeBoard();
    await firmata.servoWrite(9, 200);
    expect(sent).toEqual([
      [0xf4, 9, 4],
      [0xe9, 180 & 0x7f, 1],
    ]);
    expect(await firmata.analogRead(firmata.pinNumber('A0'))).toBe(512);
    expect(fakeBoard('arduino:avr:mega:cpu=atmega2560').firmata.pinNumber('A2')).toBe(56);
  });

  test('button read uses the digital port report', async () => {
    const { firmata, state } = fakeBoard();
    state.port0 = 0b100; // pin 2 high
    expect(await firmata.digitalRead(2)).toBe(true);
    expect(await firmata.digitalRead(3)).toBe(false);
  });
});

describe('live runner', () => {
  test('runs the servo example until stopped', async () => {
    const { firmata, sent } = fakeBoard();
    const ws = workspaceFrom(examples.find((e) => e.id === 'servo-knob')!.workspace);
    const runner = new LiveRunner(firmata);
    const run = runner.runProgram(ws);
    await Bun.sleep(80);
    runner.stop();
    await run;
    // knob 512 → map to 0..180 → 90
    expect(sent).toContainEqual([0xe9, 90, 0]);
  });

  test('clicking a reporter returns its value', async () => {
    const { firmata } = fakeBoard();
    const ws = new Blockly.Workspace();
    const block = Blockly.serialization.blocks.append(
      { type: 'sensor_read', fields: { KIND: 'POT', PIN: 'A0' } },
      ws,
    );
    expect(await new LiveRunner(firmata).runClicked(block)).toBe(512);
  });

  test('prints and does integer maths like the Arduino', async () => {
    const { firmata } = fakeBoard();
    const ws = new Blockly.Workspace();
    const print = Blockly.serialization.blocks.append(
      {
        type: 'serial_print',
        inputs: {
          TEXT: {
            block: {
              type: 'math_arithmetic',
              fields: { OP: 'DIVIDE' },
              inputs: {
                A: { block: { type: 'math_number', fields: { NUM: 7 } } },
                B: { block: { type: 'math_number', fields: { NUM: 2 } } },
              },
            },
          },
        },
      },
      ws,
    );
    let out = '';
    await new LiveRunner(firmata, { print: (t) => (out += t) }).runClicked(print);
    expect(out).toBe('3\n');
  });

  test('LCD blocks explain they need Upload mode', async () => {
    const { firmata } = fakeBoard();
    const ws = workspaceFrom(examples.find((e) => e.id === 'lcd-counter')!.workspace);
    expect(new LiveRunner(firmata).runProgram(ws)).rejects.toBeInstanceOf(LiveUnsupported);
  });
});
