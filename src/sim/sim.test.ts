import { describe, expect, test } from 'bun:test';
import { Blockly, examples } from '@/blockly';
import { BlockRunner } from './interpreter';
import { autoCircuit } from './autowire';
import { SimBoard } from './board';
import { type Circuit, type CircuitPart, holeRef, legHoles } from './circuit';
import { partsFromWorkspace, SENSOR_DEFAULTS } from './parts';
import { layoutSchematic, netlist } from './schematic';

function exampleWorkspace(id: string) {
  const ws = new Blockly.Workspace();
  Blockly.serialization.workspaces.load(examples.find((e) => e.id === id)!.workspace, ws);
  return ws;
}

/** A simulator with the example's circuit built by "Wire it for me". */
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
    board.setUsedPins(partsFromWorkspace(exampleWorkspace(id)).flatMap((p) => ('pin' in p ? [p.pin] : [])));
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
    const ws = exampleWorkspace('serial-led');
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

describe('schematic', () => {
  test('a traffic light LED hangs off its pin, through a resistor, to ground', () => {
    const { circuit } = wiredBoard('traffic');
    const nets = netlist(circuit);
    const leds = circuit.parts.filter((p) => p.kind === 'led');
    expect(leds.length).toBe(3);
    for (const led of leds) {
      const plus = nets.find((n) => n.terms.some((t) => t.part === led.id && t.term === '+'))!;
      expect(plus.kind).toBe('signal');
      expect(plus.pins.length).toBe(1);
    }
    // Every LED's other leg reaches ground through its own resistor.
    const ground = nets.find((n) => n.kind === 'GND')!;
    expect(ground.terms.filter((t) => t.part.startsWith('resistor')).length + ground.terms.filter((t) => t.part.startsWith('led')).length).toBe(3);
    expect(nets.filter((n) => n.kind === 'signal').map((n) => n.name)).toContain('pin 2');
  });

  test("a button's four legs are two terminals, and it shares pin 2 with its pull-down resistor", () => {
    const { circuit } = wiredBoard('button');
    const nets = netlist(circuit);
    const button = find(circuit, 'button');
    const onButton = nets.filter((n) => n.terms.some((t) => t.part === button.id));
    expect(onButton.flatMap((n) => n.terms.filter((t) => t.part === button.id).map((t) => t.term)).sort()).toEqual(['1', '2']);
    const pin = onButton.find((n) => n.kind === 'signal')!;
    expect(pin.name).toBe('pin 2');
    expect(pin.terms.length).toBe(2);
    expect(onButton.some((n) => n.kind === '5V')).toBe(true);
  });

  test.each(examples.map((e) => e.id))('%s draws: every part once, no wire named instead of drawn', (id) => {
    const { circuit } = wiredBoard(id);
    const s = layoutSchematic(circuit);
    expect(s.syms.filter((sym) => sym.type !== 'uno').length).toBe(circuit.parts.length);
    expect(s.flags.filter((f) => f.text).length).toBe(0);
    expect(Number.isFinite(s.width) && Number.isFinite(s.height)).toBe(true);
    for (const seg of s.segs) expect(seg.d).not.toMatch(/NaN|undefined/);
  });

  test('a part that is not wired up is drawn with open legs', () => {
    const s = layoutSchematic({ parts: [{ id: 'led-1', kind: 'led', color: 'blue', at: { c: 10, r: 4 } }], wires: [] });
    expect(s.syms.some((sym) => sym.type === 'two')).toBe(true);
    expect(s.flags.filter((f) => !f.text).length).toBe(2);
    expect(s.power.length).toBe(0);
  });
});
