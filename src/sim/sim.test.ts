import { describe, expect, test } from 'bun:test';
import { Blockly, examples } from '@/blockly';
import { knobServoWorkspace, serialChatWorkspace } from '@/blockly/examples';
import { BlockRunner } from './interpreter';
import { autoCircuit, autoCircuitReport, chainAnother } from './autowire';
import { SimBoard } from './board';
import { type Circuit, type CircuitPart, holeRef, legHoles, padRef } from './circuit';
import { type Part, partPins, partsFromWorkspace, SENSOR_DEFAULTS, withPixelChains } from './parts';
import { padPositions } from './draw';

function loadWorkspace(json: object) {
  const ws = new Blockly.Workspace();
  Blockly.serialization.workspaces.load(json, ws);
  return ws;
}

/** Blink: the LED on pin 13 on and off every second. No longer an example, but a handy program to test with. */
const blinkWorkspace = {
  blocks: {
    languageVersion: 0,
    blocks: [
      {
        type: 'arduino_loop',
        x: 0,
        y: 0,
        inputs: {
          DO: {
            block: {
              type: 'led_set',
              fields: { PIN: '13', STATE: 'HIGH' },
              next: {
                block: {
                  type: 'time_wait',
                  fields: { UNIT: 'S' },
                  inputs: { AMOUNT: { shadow: { type: 'math_number', fields: { NUM: 1 } } } },
                  next: {
                    block: {
                      type: 'led_set',
                      fields: { PIN: '13', STATE: 'LOW' },
                      next: {
                        block: {
                          type: 'time_wait',
                          fields: { UNIT: 'S' },
                          inputs: { AMOUNT: { shadow: { type: 'math_number', fields: { NUM: 1 } } } },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    ],
  },
};

/** An example's blocks, or a program the tests keep (Blink, Knob turns servo). */
const extraWorkspaces: Record<string, object> = { blink: blinkWorkspace, 'servo-knob': knobServoWorkspace };
const exampleWorkspace = (id: string) => loadWorkspace(extraWorkspaces[id] ?? examples.find((e) => e.id === id)!.workspace);

/** A simulator with the example's circuit built by "Assemble it for me". */
function wiredBoard(id: string) {
  const board = new SimBoard();
  const parts = partsFromWorkspace(exampleWorkspace(id));
  const circuit = autoCircuit(parts);
  board.setCircuit(circuit);
  return { board, circuit };
}

const find = (c: Circuit, kind: CircuitPart['kind']) => c.parts.find((p) => p.kind === kind)!;

/** Runs a program on the simulator for a while, then stops it. */
async function runFor(board: SimBoard, ws: Blockly.Workspace, ms: number, during?: () => void | Promise<void>) {
  const runner = new BlockRunner(board);
  const run = runner.runProgram(ws);
  await during?.();
  await Bun.sleep(ms);
  runner.stop();
  await run;
}

describe('parts from blocks', () => {
  test('every example gets parts', () => {
    const kinds = (id: string) => partsFromWorkspace(exampleWorkspace(id)).map((p) => p.kind);
    expect(kinds('blink')).toEqual(['led']);
    expect(kinds('hello-world')).toEqual(['lcd']);
    expect(kinds('button')).toEqual(['led', 'button']);
    expect(kinds('servo-knob')).toEqual(['sensor', 'servo']);
    expect(kinds('lcd-counter')).toEqual(['lcd']);
    expect(kinds('remote-led')).toContain('ir');
  });

  test('traffic light LEDs are red, yellow, green', () => {
    expect(partsFromWorkspace(exampleWorkspace('traffic'))).toEqual([
      { kind: 'led', pin: 4, color: 'red' },
      { kind: 'led', pin: 3, color: 'yellow' },
      { kind: 'led', pin: 2, color: 'green' },
    ]);
  });
});

describe('wire it for me', () => {
  test.each(examples.map((e) => e.id))('%s has no wiring problems', (id) => {
    const { board } = wiredBoard(id);
    board.setUsedPins(partsFromWorkspace(exampleWorkspace(id)).flatMap(partPins));
    expect(board.electrics().issues).toEqual([]);
  });

  test('no two legs or wires share a hole', () => {
    for (const ex of examples) {
      const { circuit } = wiredBoard(ex.id);
      const holes = [
        ...circuit.parts.flatMap((p) => legHoles(p).map((l) => holeRef(l.hole))),
        ...circuit.wires.flatMap((w) => [w.a, w.b]).filter((r) => r.startsWith('bb:')),
      ];
      expect(new Set(holes).size).toBe(holes.length);
    }
  });
});

describe('simulating the wiring', () => {
  test('blink lights the LED', async () => {
    const { board, circuit } = wiredBoard('blink');
    await runFor(board, exampleWorkspace('blink'), 50);
    expect(board.electrics().led.get(find(circuit, 'led').id)).toBe(1);
  });

  test('an LED turned the wrong way round stays dark and says why', async () => {
    const { board, circuit } = wiredBoard('blink');
    const led = find(circuit, 'led');
    // move it one hole left: now − sits in the pin's row and + in an empty one... flip by swapping legs instead
    const flipped: Circuit = {
      ...circuit,
      parts: circuit.parts.map((p) => (p === led ? { ...p, at: { c: led.at!.c + 1, r: led.at!.r }, turned: false } : p)),
    };
    // + now in the resistor's row, − in an empty row: not lit, with a hint
    board.setCircuit(flipped);
    await board.digitalWrite(13, true);
    expect(board.electrics().led.get(led.id)).toBe(0);
    expect(board.electrics().issues.some((i) => i.partId === led.id)).toBe(true);
  });

  test('without the resistor the LED still lights but warns', async () => {
    const { board, circuit } = wiredBoard('blink');
    const led = find(circuit, 'led');
    const resistor = find(circuit, 'resistor');
    // replace the resistor with a plain wire
    board.setCircuit({
      parts: circuit.parts.filter((p) => p !== resistor),
      wires: [...circuit.wires, { id: 'w', a: holeRef(resistor.at!), b: holeRef(resistor.to!), color: 0 }],
    });
    await board.digitalWrite(13, true);
    expect(board.electrics().led.get(led.id)).toBe(1);
    expect(board.electrics().issues.map((i) => i.text).join()).toContain('no resistor');
  });

  test('fade dims the LED with PWM', async () => {
    const { board, circuit } = wiredBoard('fade');
    await runFor(board, exampleWorkspace('fade'), 200);
    const level = board.electrics().led.get(find(circuit, 'led').id)!;
    expect(level).toBeGreaterThan(0);
    expect(level).toBeLessThan(1);
  });

  test('the knob moves the servo', async () => {
    const { board, circuit } = wiredBoard('servo-knob');
    board.setValue(find(circuit, 'pot').id, 1023);
    await runFor(board, exampleWorkspace('servo-knob'), 60);
    expect(board.electrics().servo.get(find(circuit, 'servo').id)).toBe(180);
  });

  test('holding the button lights the LED, through the pull-down resistor', async () => {
    const { board, circuit } = wiredBoard('button');
    const led = find(circuit, 'led').id;
    await runFor(board, exampleWorkspace('button'), 40);
    expect(board.electrics().led.get(led)).toBe(0);
    board.setPressed(find(circuit, 'button').id, true);
    await runFor(board, exampleWorkspace('button'), 40);
    expect(board.electrics().led.get(led)).toBe(1);
  });

  test('a pin with nothing on it reads noise, and the hint says so', async () => {
    const board = new SimBoard();
    board.setUsedPins([14]);
    const v = await board.analogRead(14);
    expect(v).toBeGreaterThan(200);
    expect(board.electrics().issues[0].text).toContain('A0');
  });

  test('the LCD counter shows on a wired screen', async () => {
    const { board, circuit } = wiredBoard('lcd-counter');
    await runFor(board, exampleWorkspace('lcd-counter'), 50);
    const [top, bottom] = board.snapshot().lcd.rows;
    expect(top.trim()).toBe('Hello, maker!');
    expect(bottom.trim()).toBe('0');
    expect(board.electrics().lcd.get(find(circuit, 'lcd').id)).toEqual({ power: true, backlight: true, text: 'ok', faint: false });
  });

  test('an LCD on the wrong pins shows blocks', async () => {
    const { board, circuit } = wiredBoard('lcd-counter');
    board.setCircuit({ ...circuit, wires: circuit.wires.filter((w) => !w.a.endsWith(':RS')) });
    expect(board.electrics().lcd.get(find(circuit, 'lcd').id)?.text).toBe('garbage');
  });

  test('LCD text stops at the edge of the screen', () => {
    const board = new SimBoard();
    board.lcd.setCursor(12, 1);
    board.lcd.print('overflow');
    expect(board.snapshot().lcd.rows[1]).toBe('            over');
  });

  test('the remote only works when the receiver is wired up', async () => {
    const unwired = new SimBoard();
    expect(unwired.pressRemote(24)).toBe(false);
    const { board } = wiredBoard('remote-led');
    expect(board.pressRemote(24)).toBe(true);
    expect(board.ir.pressed(82)).toBe(false);
    expect(board.ir.pressed(24)).toBe(true);
    expect(board.ir.pressed(24)).toBe(false);
  });

  test('the remote example turns the LED on with ▲', async () => {
    const { board, circuit } = wiredBoard('remote-led');
    await runFor(board, exampleWorkspace('remote-led'), 40, () => void board.pressRemote(24));
    expect(board.electrics().led.get(find(circuit, 'led').id)).toBe(1);
  });

  test('a wired sensor reads its slider; TMP36 default is 22 °C', async () => {
    const board = new SimBoard();
    board.setCircuit(autoCircuit([{ kind: 'sensor', pin: 15, sensor: 'TMP36', label: 'A1' }]));
    const tmp = board.snapshot().circuit.parts.find((p) => p.kind === 'tmp36')!;
    board.setValue(tmp.id, SENSOR_DEFAULTS.TMP36);
    const raw = await board.analogRead(15);
    expect(Math.round(((raw * 5) / 1024 - 0.5) * 100)).toBe(22);
  });

  test('a light sensor needs its 10k resistor', async () => {
    const board = new SimBoard();
    const circuit = autoCircuit([{ kind: 'sensor', pin: 14, sensor: 'LIGHT', label: 'A0' }]);
    board.setCircuit(circuit);
    const ldr = find(circuit, 'ldr');
    board.setValue(ldr.id, 700);
    expect(await board.analogRead(14)).toBe(700);
    board.setCircuit({ ...circuit, parts: circuit.parts.filter((p) => p.kind !== 'resistor') });
    expect(board.electrics().issues.map((i) => i.text).join()).toContain('10k');
  });

  test('a short circuit is called out', () => {
    const board = new SimBoard();
    board.setCircuit({ parts: [], wires: [{ id: 'w', a: 'uno:5V', b: 'uno:GND1', color: 0 }] });
    expect(board.electrics().issues[0].text).toContain('Short circuit');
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

describe('messages from the computer', () => {
  test('typing "on" and "off" switches the LED and gets an answer', async () => {
    const board = new SimBoard();
    const ws = loadWorkspace(serialChatWorkspace);
    const printed: string[] = [];
    const runner = new BlockRunner(board, { print: (t) => printed.push(t) });
    const run = runner.runProgram(ws);
    await Bun.sleep(30);
    board.sendSerial('on\n');
    await Bun.sleep(50);
    expect(board.snapshot().levels[13]).toBe(255);
    board.sendSerial('off');
    await Bun.sleep(50);
    expect(board.snapshot().levels[13]).toBe(0);
    runner.stop();
    await run;
    expect(printed).toEqual(['Type on or off\n', 'You said: on\n', 'You said: off\n']);
  });
});

describe('play melody on the virtual Arduino', () => {
  type Played = { pin: number; hz: number; ms: number; at: number };
  /** A board that only notes what it was asked to do, and when. */
  function recorder(busyMs = 0) {
    const played: Played[] = [];
    const writes: [number, boolean][] = [];
    const start = Date.now();
    const pins = {
      pinNumber: (p: string | number) => Number(p),
      digitalWrite: async (pin: number, high: boolean) => void writes.push([pin, high]),
      analogWrite: async () => {},
      servoWrite: async () => {},
      digitalRead: async () => false,
      analogRead: async () => 0,
      sound: {
        play: (pin: number, hz: number, ms: number) => {
          played.push({ pin, hz, ms, at: Date.now() - start });
          // A page that is busy drawing holds the program up for a moment at every note.
          for (const until = Date.now() + busyMs; Date.now() < until; );
        },
        stop: () => {},
      },
    };
    return { pins, played, writes };
  }
  const num = (n: number) => ({ block: { type: 'math_number', fields: { NUM: n } } });
  async function run(block: object, printed: string[] = [], busyMs = 0) {
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load({ blocks: { languageVersion: 0, blocks: [{ type: 'arduino_setup', inputs: { DO: { block } } }] } }, ws);
    const rec = recorder(busyMs);
    const began = Date.now();
    await new BlockRunner(rec.pins, { print: (t) => printed.push(t.trim()) }).runProgram(ws);
    ws.dispose();
    return { ...rec, took: Date.now() - began, printed };
  }

  test('each note sounds in turn for its length, and a rest is silent', async () => {
    // 1200 beats a minute: a beat is 50 ms.
    const { played, took } = await run({ type: 'tone_melody', fields: { NOTES: 'E E2 R G-/2 C+', PIN: '8' }, inputs: { TEMPO: num(1200) } });
    expect(played.map((p) => [p.pin, p.hz, p.ms])).toEqual([
      [8, 330, 45],
      [8, 330, 90],
      [8, 196, 22],
      [8, 523, 45],
    ]);
    // 50 + 100 + 50 (rest) + 25 + 50 ms.
    expect(took).toBeGreaterThanOrEqual(270);
    expect(took).toBeLessThan(450);
    // The note after the rest starts a rest later.
    expect(played[2].at - played[1].at).toBeGreaterThanOrEqual(145);
  });

  test('a long tune stays on the beat: being held up at each note does not add up', async () => {
    // 40 notes of 20 ms, each held up for 5 ms. The wait after a note is cut short by what was lost.
    const { played } = await run({ type: 'tone_melody', fields: { NOTES: Array(40).fill('C').join(' '), PIN: '8' }, inputs: { TEMPO: num(3000) } }, [], 5);
    expect(played.length).toBe(40);
    const last = played[39].at - played[0].at;
    expect(last).toBeGreaterThanOrEqual(775);
    expect(last).toBeLessThan(800);
  });

  test('"on each note" runs as each note starts and can read which note it is', async () => {
    const printed: string[] = [];
    const { played, writes } = await run(
      {
        type: 'tone_melody_each',
        fields: { NOTES: 'C R D E', PIN: '8' },
        inputs: {
          TEMPO: num(3000),
          DO: {
            block: {
              type: 'serial_print',
              inputs: { TEXT: { block: { type: 'melody_note', fields: { WHAT: 'NUMBER' } } } },
              next: {
                block: {
                  type: 'serial_print',
                  inputs: { TEXT: { block: { type: 'melody_note', fields: { WHAT: 'PITCH' } } } },
                  next: { block: { type: 'led_set', fields: { PIN: '13', STATE: 'HIGH' } } },
                },
              },
            },
          },
        },
      },
      printed,
    );
    // Not for the rest: three notes, numbered 1 to 3.
    expect(printed).toEqual(['1', '262', '2', '294', '3', '330']);
    expect(writes).toEqual([[13, true], [13, true], [13, true]]);
    expect(played.map((p) => p.hz)).toEqual([262, 294, 330]);
  });

  test('"break" in "on each note" stops the melody', async () => {
    const { played } = await run({
      type: 'tone_melody_each',
      fields: { NOTES: 'C D E F G', PIN: '8' },
      inputs: {
        TEMPO: num(3000),
        DO: {
          block: {
            type: 'controls_if',
            inputs: {
              IF0: { block: { type: 'logic_compare', fields: { OP: 'GTE' }, inputs: { A: { block: { type: 'melody_note', fields: { WHAT: 'NUMBER' } } }, B: num(3) } } },
              DO0: { block: { type: 'controls_flow_statements', fields: { FLOW: 'BREAK' } } },
            },
          },
        },
      },
    });
    expect(played.map((p) => p.hz)).toEqual([262, 294]);
  });

  test('a melody block asks for a buzzer on its pin', () => {
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load(
      { blocks: { languageVersion: 0, blocks: [{ type: 'arduino_loop', inputs: { DO: { block: { type: 'tone_melody', fields: { NOTES: 'C', PIN: '6' } } } } }] } },
      ws,
    );
    expect(partsFromWorkspace(ws)).toEqual([{ kind: 'buzzer', pin: 6 }]);
    ws.dispose();
  });

  test('nothing to play, and no tempo block, are both fine', async () => {
    expect((await run({ type: 'tone_melody', fields: { NOTES: 'la la la', PIN: '8' }, inputs: { TEMPO: num(120) } })).played).toEqual([]);
    // Without a tempo it is 120: one beat is 500 ms. Stop it early rather than wait.
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load(
      { blocks: { languageVersion: 0, blocks: [{ type: 'arduino_setup', inputs: { DO: { block: { type: 'tone_melody', fields: { NOTES: 'A A', PIN: '8' } } } } }] } },
      ws,
    );
    const rec = recorder();
    const runner = new BlockRunner(rec.pins);
    const done = runner.runProgram(ws);
    await new Promise((r) => setTimeout(r, 60));
    runner.stop();
    await done;
    expect(rec.played).toEqual([{ pin: 8, hz: 440, ms: 450, at: rec.played[0].at }]);
    ws.dispose();
  });
});

describe('wire it for me, with many parts', () => {
  const inBounds = (c: Circuit) => {
    for (const p of c.parts) for (const l of legHoles(p)) expect(l.hole.c).toBeLessThan(46);
    for (const w of c.wires) for (const end of [w.a, w.b]) if (end.startsWith('bb:')) expect(Number(end.split(':')[1])).toBeLessThan(46);
  };
  const leds = (n: number): Part[] => Array.from({ length: n }, (_, i) => ({ kind: 'led', pin: 2 + i, color: 'red' }));
  const knobs = (n: number): Part[] => Array.from({ length: n }, (_, i) => ({ kind: 'sensor', pin: 14 + i, sensor: 'POT', label: `A${i}` }));

  test('packs the two halves side by side when one row runs out', () => {
    const parts = [...leds(8), ...knobs(4)];
    const { circuit, leftOut } = autoCircuitReport(parts);
    expect(leftOut).toEqual([]);
    inBounds(circuit);
    const board = new SimBoard();
    board.setCircuit(circuit);
    expect(board.electrics().issues).toEqual([]);
  });

  test('leaves out what cannot fit, and says so', () => {
    const { circuit, leftOut } = autoCircuitReport(leds(12));
    expect(leftOut.length).toBe(4);
    expect(circuit.parts.filter((p) => p.kind === 'led').length).toBe(8);
    inBounds(circuit);
  });
});

describe('auto wiring: power', () => {
  test('LEDs and a buzzer only need GND, so the 5V pin gets no wire', () => {
    const circuit = autoCircuit([
      { kind: 'led', pin: 13, color: 'red' },
      { kind: 'buzzer', pin: 8 },
    ]);
    expect(circuit.wires.some((w) => w.a === 'uno:GND1' || w.b === 'uno:GND1')).toBe(true);
    expect(circuit.wires.some((w) => w.a === 'uno:5V' || w.b === 'uno:5V')).toBe(false);
  });

  test('a knob takes 5V, so the 5V pin is wired', () => {
    const circuit = autoCircuit([{ kind: 'sensor', pin: 14, sensor: 'POT', label: 'A0' }]);
    expect(circuit.wires.some((w) => w.a === 'uno:5V' || w.b === 'uno:5V')).toBe(true);
  });
});

describe('LED stick', () => {
  test('the example is wired to pin 6 and lights the LEDs one by one', async () => {
    expect(partsFromWorkspace(exampleWorkspace('led-stick'))).toEqual([{ kind: 'pixels', pin: 6 }]);
    const { board, circuit } = wiredBoard('led-stick');
    const stick = find(circuit, 'pixels');
    expect(board.electrics().pixels.get(stick.id)).toEqual(Array(8).fill(0));
    await runFor(board, exampleWorkspace('led-stick'), 200);
    const lit = board.electrics().pixels.get(stick.id)!;
    // About a LED a 150 ms: the first is set, the last not yet.
    expect(lit[7]).toBe(0);
    expect(lit[0]).not.toBe(0);
  });

  test('the blocks set one LED, all of them, the brightness, and turn them off', async () => {
    const board = new SimBoard();
    board.setCircuit(autoCircuit([{ kind: 'pixels', pin: 6 }]));
    const stick = find(board.snapshot().circuit, 'pixels');
    const shown = () => board.electrics().pixels.get(stick.id)!;
    const color = (c: string) => ({ shadow: { type: 'pixels_color', fields: { COLOR: c } } });
    const num = (v: number) => ({ shadow: { type: 'math_number', fields: { NUM: v } } });
    const run = (...blocks: object[]) => {
      const ws = loadWorkspace({ blocks: { languageVersion: 0, blocks: [{ type: 'arduino_setup', x: 0, y: 0, inputs: { DO: chainOf(blocks) } }] } });
      return runFor(board, ws, 10);
    };
    await run({ type: 'pixels_set', fields: { PIN: '6' }, inputs: { INDEX: num(2), COLOR: color('0x00FF00') } });
    expect(shown()).toEqual([0, 0x00ff00, 0, 0, 0, 0, 0, 0]);
    await run({ type: 'pixels_set', fields: { PIN: '6' }, inputs: { INDEX: num(9), COLOR: color('0xFF0000') } });
    expect(shown()).toEqual([0, 0x00ff00, 0, 0, 0, 0, 0, 0]);
    await run(
      {
        type: 'pixels_fill',
        fields: { PIN: '6' },
        inputs: { COLOR: { block: { type: 'pixels_rgb', inputs: { R: num(300), G: num(128), B: num(0) } } } },
      },
      { type: 'pixels_brightness', fields: { PIN: '6' }, inputs: { VALUE: num(50) } },
    );
    expect(shown()).toEqual(Array(8).fill(0x7f4000));
    await run({ type: 'pixels_clear', fields: { PIN: '6' } });
    expect(shown()).toEqual(Array(8).fill(0));
  });

  test('says what is missing when it has no power or data', () => {
    const board = new SimBoard();
    const circuit = autoCircuit([{ kind: 'pixels', pin: 6 }]);
    board.setCircuit({ ...circuit, wires: circuit.wires.filter((w) => !w.a.endsWith(':DIN') && !w.a.endsWith(':5V')) });
    const stick = find(circuit, 'pixels');
    expect(board.electrics().pixels.get(stick.id)).toBeNull();
    const texts = board.electrics().issues.map((i) => i.text);
    expect(texts).toContain("The LED stick's DIN pad needs a wire to a pin, or to the DOUT of the color LEDs before it.");
    expect(texts.some((t) => t.includes('5V to 5V'))).toBe(true);
  });
});

describe('LED ring', () => {
  test('building the circuit again keeps a ring a ring', () => {
    const ringCircuit = autoCircuit([{ kind: 'pixels', pin: 6, chain: [{ shape: 'ring' }] }]);
    const ring = find(ringCircuit, 'pixels');
    expect(ring.shape).toBe('ring');
    const parts = withPixelChains(partsFromWorkspace(exampleWorkspace('led-stick')), ringCircuit);
    expect(parts).toEqual([{ kind: 'pixels', pin: 6, chain: [{ shape: 'ring' }] }]);
    expect(withPixelChains(parts, { parts: [], wires: [] })).toEqual(parts);
    expect(withPixelChains([{ kind: 'pixels', pin: 6 }], { parts: [], wires: [] })).toEqual([{ kind: 'pixels', pin: 6 }]);
  });

  test('lights up and is called a ring in the hints', async () => {
    const board = new SimBoard();
    const circuit = autoCircuit([{ kind: 'pixels', pin: 6, chain: [{ shape: 'ring' }] }]);
    board.setCircuit(circuit);
    expect(board.electrics().issues).toEqual([]);
    board.pixels.fill(6, 0x00ff00);
    expect(board.electrics().pixels.get(find(circuit, 'pixels').id)).toEqual(Array(8).fill(0x00ff00));
    board.setCircuit({ ...circuit, wires: circuit.wires.filter((w) => !w.a.endsWith(':DIN')) });
    expect(board.electrics().issues.map((i) => i.text)).toContain("The LED ring's DIN pad needs a wire to a pin, or to the DOUT of the color LEDs before it.");
  });

  test('its plug has three pads and DOUT, apart from each other', () => {
    const pads = Object.values(padPositions(find(autoCircuit([{ kind: 'pixels', pin: 6, chain: [{ shape: 'ring' }] }]), 'pixels')));
    expect(pads).toHaveLength(4);
    expect(new Set(pads.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)).size).toBe(4);
  });
});

describe('LED strip chained after a ring', () => {
  const chained = () => autoCircuit([{ kind: 'pixels', pin: 6, count: 38, chain: [{ shape: 'ring' }, { shape: 'strip', count: 30 }] }]);
  const ringAndStrip = (circuit: Circuit) => {
    const both = circuit.parts.filter((p) => p.kind === 'pixels');
    return { ring: both.find((p) => p.shape === 'ring')!, strip: both.find((p) => p.shape === 'strip')! };
  };

  test('the strip shows the LEDs after the ring', () => {
    const board = new SimBoard();
    const circuit = chained();
    board.setCircuit(circuit);
    expect(board.electrics().issues).toEqual([]);
    const { ring, strip } = ringAndStrip(circuit);
    expect(strip.count).toBe(30);
    board.pixels.setup(6, 38);
    board.pixels.set(6, 0, 0xff0000);
    board.pixels.set(6, 7, 0x00ff00);
    board.pixels.set(6, 8, 0x0000ff);
    board.pixels.set(6, 37, 0xffffff);
    const e = board.electrics();
    expect(e.pixels.get(ring.id)![0]).toBe(0xff0000);
    expect(e.pixels.get(ring.id)![7]).toBe(0x00ff00);
    expect(e.pixels.get(strip.id)![0]).toBe(0x0000ff);
    expect(e.pixels.get(strip.id)).toHaveLength(30);
    expect(e.pixels.get(strip.id)![29]).toBe(0xffffff);
    expect(e.wired.pixels).toEqual([6]);
    expect(e.wired.chains).toEqual([{ pin: 6, ids: [ring.id, strip.id] }]);
  });

  test('a strip with nothing on its DIN says so', () => {
    const board = new SimBoard();
    const circuit = chained();
    const { strip } = ringAndStrip(circuit);
    board.setCircuit({ ...circuit, wires: circuit.wires.filter((w) => w.a !== padRef(strip.id, 'DIN')) });
    expect(board.electrics().issues.map((i) => i.text)).toContain(
      "The LED strip's DIN pad needs a wire to a pin, or to the DOUT of the color LEDs before it.",
    );
  });

  test('building the circuit again keeps the chain', () => {
    const circuit = chained();
    const found: Part[] = [{ kind: 'pixels', pin: 6, count: 38 }];
    expect(withPixelChains(found, circuit)).toEqual([{ kind: 'pixels', pin: 6, count: 38, chain: [{ shape: 'ring' }, { shape: 'strip', count: 30 }] }]);
  });

  test('a ring alone gets a strip for the LEDs the program has more of', () => {
    const circuit = autoCircuit([{ kind: 'pixels', pin: 6, chain: [{ shape: 'ring' }] }]);
    expect(withPixelChains([{ kind: 'pixels', pin: 6, count: 38 }], circuit)).toEqual([
      { kind: 'pixels', pin: 6, count: 38, chain: [{ shape: 'ring' }, { shape: 'strip', count: 30 }] },
    ]);
    expect(withPixelChains([{ kind: 'pixels', pin: 6 }], circuit)).toEqual([{ kind: 'pixels', pin: 6, chain: [{ shape: 'ring' }] }]);
  });

  test('a lone strip takes the count from the program', () => {
    const circuit = autoCircuit([{ kind: 'pixels', pin: 6, count: 30 }]);
    expect(find(circuit, 'pixels').shape).toBe('strip');
    expect(withPixelChains([{ kind: 'pixels', pin: 6, count: 60 }], circuit)).toEqual([
      { kind: 'pixels', pin: 6, count: 60, chain: [{ shape: 'strip', count: 60 }] },
    ]);
  });

  test('the program reads its LED count from the setup block', () => {
    const ws = new Blockly.Workspace();
    const setup = { type: 'pixels_setup', fields: { PIN: '6', COUNT: 38 } };
    Blockly.serialization.workspaces.load({ blocks: { languageVersion: 0, blocks: [{ type: 'arduino_setup', inputs: { DO: chainOf([setup, { type: 'pixels_clear', fields: { PIN: '6' } }]) } }] } }, ws);
    expect(partsFromWorkspace(ws)).toEqual([{ kind: 'pixels', pin: 6, count: 38 }]);
  });
});

describe('two LED rings on one pin', () => {
  const oneRing = () => autoCircuit([{ kind: 'pixels', pin: 6, chain: [{ shape: 'ring' }] }]);
  const rings = (c: Circuit) => c.parts.filter((p) => p.kind === 'pixels');
  const twoRings = () => {
    const c = oneRing();
    return chainAnother(c, find(c, 'pixels').id)!;
  };

  test('"Chain a ring" puts a second ring beside the first and wires it on', () => {
    const before = oneRing();
    const first = find(before, 'pixels');
    const { circuit, added } = chainAnother(before, first.id)!;
    const second = circuit.parts.find((p) => p.id === added)!;
    expect(second.shape).toBe('ring');
    expect(second.pos!.x).toBeLessThan(first.pos!.x);
    const board = new SimBoard();
    board.setCircuit(circuit);
    expect(board.electrics().wired.chains).toEqual([{ pin: 6, ids: [first.id, second.id] }]);
    // a third goes after the second, not beside the first
    const third = chainAnother(circuit, first.id)!;
    board.setCircuit(third.circuit);
    expect(board.electrics().wired.chains).toEqual([{ pin: 6, ids: [first.id, second.id, third.added] }]);
  });

  test('each ring can be colored on its own, and the second shows LEDs 9 to 16', async () => {
    const { circuit, added } = twoRings();
    const first = rings(circuit).find((p) => p.id !== added)!;
    const board = new SimBoard();
    board.setCircuit(circuit);
    const color = (c: string) => ({ shadow: { type: 'pixels_color', fields: { COLOR: c } } });
    const num = (v: number) => ({ shadow: { type: 'math_number', fields: { NUM: v } } });
    const ws = loadWorkspace({
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'arduino_setup',
            x: 0,
            y: 0,
            inputs: {
              DO: chainOf([
                { type: 'pixels_setup', fields: { PIN: '6', COUNT: 16 } },
                { type: 'pixels_fill_range', fields: { PIN: '6' }, inputs: { FROM: num(1), TO: num(8), COLOR: color('0xFF0000') } },
                { type: 'pixels_fill_range', fields: { PIN: '6' }, inputs: { FROM: num(9), TO: num(20), COLOR: color('0x8000FF') } },
              ]),
            },
          },
        ],
      },
    });
    expect(partsFromWorkspace(ws)).toEqual([{ kind: 'pixels', pin: 6, count: 16 }]);
    await runFor(board, ws, 10);
    const e = board.electrics();
    expect(e.pixels.get(first.id)).toEqual(Array(8).fill(0xff0000));
    expect(e.pixels.get(added)).toEqual(Array(8).fill(0x8000ff));
    expect(e.issues.map((i) => i.text).filter((t) => t.includes('chained'))).toEqual([]);
  });

  test('a program that drives only 8 LEDs says how to reach the second ring', () => {
    const { circuit, added } = twoRings();
    const board = new SimBoard();
    board.setCircuit(circuit);
    board.pixels.fill(6, 0x0000ff);
    const issue = board.electrics().issues.find((i) => i.text.includes('chained'))!;
    expect(issue.partId).toBe(added);
    expect(issue.text).toStartWith('The program drives 8 color LEDs on pin 6, but 16 are chained there');
  });

  test('"Assemble it for me" keeps two rings, and makes 16 LEDs on a ring into two rings', () => {
    const { circuit } = twoRings();
    const two: { shape: 'ring' }[] = [{ shape: 'ring' }, { shape: 'ring' }];
    expect(withPixelChains([{ kind: 'pixels', pin: 6, count: 16 }], circuit)).toEqual([{ kind: 'pixels', pin: 6, count: 16, chain: two }]);
    expect(withPixelChains([{ kind: 'pixels', pin: 6, count: 16 }], oneRing())).toEqual([{ kind: 'pixels', pin: 6, count: 16, chain: two }]);
    expect(rings(autoCircuit([{ kind: 'pixels', pin: 6, count: 16, chain: two }])).length).toBe(2);
  });
});

describe('clever fan: tilt switch, distance sensor, motor and RGB LED', () => {
  const fan = () => {
    const { board, circuit } = wiredBoard('clever-fan');
    const ids = { rgb: find(circuit, 'rgb').id, tilt: find(circuit, 'tilt').id, sonar: find(circuit, 'ultrasonic').id, motor: find(circuit, 'motor').id };
    return { board, circuit, ...ids };
  };
  const hints = (board: SimBoard) => board.electrics().issues.map((i) => i.text).join('\n');

  test('the example asks for the four parts on their pins', () => {
    const parts = partsFromWorkspace(exampleWorkspace('clever-fan'));
    expect(parts).toContainEqual({ kind: 'rgb', pins: { R: 9, G: 10, B: 11 } });
    expect(parts).toContainEqual({ kind: 'tilt', pin: 2, pullup: false });
    expect(parts).toContainEqual({ kind: 'ultrasonic', trig: 7, echo: 12 });
    expect(parts).toContainEqual({ kind: 'motor', pins: { EN: 5, IN1: 3, IN2: 4 } });
    // none of their pins is also taken for a plain LED or button
    expect(parts.filter((p) => p.kind === 'led' || p.kind === 'button')).toEqual([]);
  });

  test('nothing near: the fan is off and the light is blue', async () => {
    const { board, rgb, motor } = fan();
    await runFor(board, exampleWorkspace('clever-fan'), 60);
    expect(board.electrics().motor.get(motor)).toBe(0);
    expect(board.electrics().rgb.get(rgb)).toBe(0x0000ff);
  });

  test('a hand in front of the sensor starts the fan and turns the light green', async () => {
    const { board, rgb, motor, sonar } = fan();
    board.setValue(sonar, 10);
    await runFor(board, exampleWorkspace('clever-fan'), 60);
    expect(board.electrics().motor.get(motor)).toBe(1);
    expect(board.electrics().rgb.get(rgb)).toBe(0x00ff00);
  });

  test('knocked over, it stops and turns red, however near the hand is', async () => {
    const { board, rgb, motor, sonar, tilt } = fan();
    board.setValue(sonar, 10);
    board.setPressed(tilt, true);
    await runFor(board, exampleWorkspace('clever-fan'), 60);
    expect(board.electrics().motor.get(motor)).toBe(0);
    expect(board.electrics().rgb.get(rgb)).toBe(0xff0000);
  });

  test('the distance stays between 2 cm and 4 m', async () => {
    const { board, sonar } = fan();
    board.setValue(sonar, 9999);
    expect(board.sonar.read(7, 12)).toBe(400);
    board.setValue(sonar, -5);
    expect(board.sonar.read(7, 12)).toBe(2);
  });

  test('a sensor without power, or on other pins, hears no echo', () => {
    const { board, circuit, sonar } = fan();
    board.setValue(sonar, 50);
    expect(board.sonar.read(7, 12)).toBe(50);
    expect(hints(board)).toBe('');
    // a program with Trig and Echo the other way round from the wires
    board.reset();
    expect(board.sonar.read(12, 7)).toBe(0);
    expect(hints(board)).toContain("The distance sensor's Trig is on pin 7 and Echo on pin 12, but the program uses pin 12 for Trig and pin 7 for Echo.");
    board.reset();
    board.setCircuit({ ...circuit, wires: circuit.wires.filter((w) => w.a !== padRef(sonar, 'VCC')) });
    expect(board.sonar.read(7, 12)).toBe(0);
    expect(hints(board)).toContain('distance sensor');
  });

  test('a sensor with no wire on Echo says so', () => {
    const { board, circuit, sonar } = fan();
    board.setCircuit({ ...circuit, wires: circuit.wires.filter((w) => w.a !== padRef(sonar, 'Echo')) });
    expect(hints(board)).toContain("The distance sensor's Echo pad needs a wire to a pin.");
  });

  test('the motor turns backward, at the speed asked for', async () => {
    const { board, motor } = fan();
    const ws = loadWorkspace(program([{ type: 'motor_spin', fields: { DIR: 'BACKWARD' }, inputs: { VALUE: { shadow: { type: 'math_number', fields: { NUM: 50 } } } } }]));
    await runFor(board, ws, 40);
    expect(board.electrics().motor.get(motor)!).toBeCloseTo(-0.5, 1);
  });

  test('a motor without power, or with EN loose, stands still and says why', async () => {
    const { board, circuit, motor } = fan();
    const ws = loadWorkspace(program([{ type: 'motor_spin', fields: { DIR: 'FORWARD' }, inputs: { VALUE: { shadow: { type: 'math_number', fields: { NUM: 100 } } } } }]));
    board.setCircuit({ ...circuit, wires: circuit.wires.filter((w) => w.a !== padRef(motor, '5V')) });
    await runFor(board, ws, 40);
    expect(board.electrics().motor.get(motor)).toBeNull();
    expect(hints(board)).toContain('motor');
    board.reset();
    board.setCircuit({ ...circuit, wires: circuit.wires.filter((w) => w.a !== padRef(motor, 'EN')) });
    await runFor(board, ws, 40);
    expect(board.electrics().motor.get(motor)).toBe(0);
    expect(hints(board)).toContain("The motor's EN pad sets its speed: it needs a wire to a pin with a ~.");
  });

  test('"motor pins" moves the motor to other pins', async () => {
    const blocks = [
      { type: 'motor_setup', fields: { EN: '6', IN1: '8', IN2: '13' } },
      { type: 'motor_spin', fields: { DIR: 'FORWARD' }, inputs: { VALUE: { shadow: { type: 'math_number', fields: { NUM: 100 } } } } },
    ];
    const ws = loadWorkspace(program(blocks));
    const parts = partsFromWorkspace(ws);
    expect(parts).toEqual([{ kind: 'motor', pins: { EN: 6, IN1: 8, IN2: 13 } }]);
    const board = new SimBoard();
    const circuit = autoCircuit(parts);
    board.setCircuit(circuit);
    await runFor(board, ws, 40);
    expect(board.electrics().motor.get(find(circuit, 'motor').id)).toBe(1);
    expect(hints(board)).toBe('');
  });

  test('the RGB LED mixes its three colors, and dims with PWM', async () => {
    const { board, rgb } = fan();
    await board.analogWrite(9, 255);
    await board.analogWrite(10, 128);
    await board.analogWrite(11, 0);
    expect(board.electrics().rgb.get(rgb)).toBe(0xff8000);
  });

  test('an RGB LED without its resistors, or with its long leg loose, says so', () => {
    const { board, circuit } = fan();
    const bare = { ...circuit, parts: circuit.parts.filter((p) => !(p.kind === 'resistor' && p.ohms === 220)) };
    board.setCircuit(bare);
    expect(hints(board)).toContain('RGB LED');
    // take away the wire from the long leg's row to the GND rail
    const common = holeRef({ c: legHoles(find(circuit, 'rgb')).find((l) => l.name === '−')!.hole.c, r: 2 });
    board.setCircuit({ ...circuit, wires: circuit.wires.filter((w) => w.a !== common) });
    expect(hints(board)).toContain("The RGB LED's longest leg (−) needs to go to GND.");
  });

  test('a tilt switch on INPUT_PULLUP needs no resistor', async () => {
    const tilted = { type: 'tilt_tilted', fields: { PIN: '4', WIRING: 'PULLUP' } };
    const ws = loadWorkspace(
      program([
        {
          type: 'controls_if',
          extraState: { hasElse: true },
          inputs: {
            IF0: { block: tilted },
            DO0: { block: { type: 'led_set', fields: { PIN: '13', STATE: 'HIGH' } } },
            ELSE: { block: { type: 'led_set', fields: { PIN: '13', STATE: 'LOW' } } },
          },
        },
      ]),
    );
    const parts = partsFromWorkspace(ws);
    expect(parts).toContainEqual({ kind: 'tilt', pin: 4, pullup: true });
    const circuit = autoCircuit(parts);
    expect(circuit.parts.some((p) => p.kind === 'resistor' && p.ohms === 10000)).toBe(false);
    const board = new SimBoard();
    board.setCircuit(circuit);
    await runFor(board, ws, 40);
    expect(board.snapshot().levels[13] ?? 0).toBe(0);
    board.setPressed(find(circuit, 'tilt').id, true);
    await runFor(board, ws, 40);
    expect(board.snapshot().levels[13]).toBe(255);
    expect(hints(board)).toBe('');
  });
});

/** A program that runs these blocks forever. */
function program(blocks: object[]) {
  return { blocks: { languageVersion: 0, blocks: [{ type: 'arduino_loop', x: 0, y: 0, inputs: { DO: chainOf(blocks) } }] } };
}

/** Blocks joined one after another, for a statement input. */
function chainOf(blocks: object[]): { block: object } {
  const [first, ...rest] = blocks;
  return { block: rest.length ? { ...first, next: chainOf(rest) } : first };
}
