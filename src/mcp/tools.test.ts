import { describe, expect, test } from 'bun:test';
import { Blockly, examples } from '@/blockly';
import { SimBoard } from '@/sim/board';
import { autoCircuit } from '@/sim/autowire';
import type { Circuit } from '@/sim/circuit';
import { partsFromWorkspace } from '@/sim/parts';
import { createSerialLog } from './bridge';
import { blockCatalog } from './catalog';
import { type AppControl, callTool, handleRequest, listTools, normalizeWorkspace } from './tools';

function fakeApp() {
  const ws = new Blockly.Workspace();
  Blockly.serialization.workspaces.load(examples[0].workspace, ws);
  const simBoard = new SimBoard();
  let circuit: Circuit = { parts: [], wires: [] };
  const sent: string[] = [];
  const log = createSerialLog();
  const state = { name: 'Test', virtual: true, uploads: 0, code: null as string | null, compilerSays: '' };
  const app: AppControl = {
    project: () => ({
      name: state.name,
      board: 'arduino:avr:uno',
      boardName: 'Arduino Uno',
      virtual: state.virtual,
      port: null,
      running: false,
      language: state.code === null ? 'blocks' : 'cpp',
    }),
    code: () => state.code,
    setCode: (code) => {
      state.code = code;
    },
    openAsCpp: () => {
      state.code = '// from blocks';
      state.name += ' C++';
      return state.name;
    },
    check: async () => ({ success: !state.compilerSays, output: state.compilerSays }),
    workspace: () => ws,
    loadBlocks: (json, name, c) => {
      ws.clear();
      Blockly.serialization.workspaces.load(json, ws);
      if (name) state.name = name;
      if (c) app.setCircuit(c);
    },
    ports: async () => [],
    selectDevice: (c) => {
      state.virtual = c.virtual;
    },
    upload: async () => {
      state.uploads++;
      return { ok: true, message: 'ran' };
    },
    stopVirtual: () => {},
    circuit: () => circuit,
    setCircuit: (c) => {
      circuit = c;
      simBoard.setCircuit(c);
    },
    wireForMe: () => {
      app.setCircuit(autoCircuit(partsFromWorkspace(ws)));
      return circuit;
    },
    simBoard,
    serial: { read: log.read, listen: async () => {}, send: async (t) => void sent.push(t) },
  };
  return { app, ws, state, sent, log, simBoard };
}

const json = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

describe('mcp tools', () => {
  test('lists tools with schemas', () => {
    const { tools } = listTools();
    expect(tools.length).toBeGreaterThan(10);
    for (const t of tools) expect(t.inputSchema.type).toBe('object');
    expect(tools.map((t) => t.name)).toContain('set_blocks');
  });

  test('block catalog covers the custom and standard blocks', () => {
    const cat = blockCatalog();
    const led = cat.find((b) => b.type === 'led_set')!;
    expect(led.shape).toBe('statement');
    expect(led.fields.PIN.options?.some(([, v]) => v === '13')).toBe(true);
    expect(cat.find((b) => b.type === 'arduino_loop')!.shape).toBe('hat');
    expect(cat.find((b) => b.type === 'math_number')!.shape).toBe('value');
    expect(cat.find((b) => b.type === 'variables_set')).toBeTruthy();
    expect(cat.find((b) => b.type === 'time_wait')!.inputs.AMOUNT.kind).toBe('value');
  });

  test('set_blocks loads a program written by hand and returns its code', async () => {
    const { app } = fakeApp();
    const r = await callTool(
      'set_blocks',
      {
        name: 'Blink 7',
        workspace: [
          { type: 'arduino_setup' },
          {
            type: 'arduino_loop',
            inputs: {
              DO: {
                block: {
                  type: 'led_set',
                  fields: { PIN: '7', STATE: 'HIGH' },
                  next: {
                    block: {
                      type: 'variables_set',
                      fields: { VAR: { name: 'count' } },
                      inputs: { VALUE: { shadow: { type: 'math_number', fields: { NUM: 3 } } } },
                    },
                  },
                },
              },
            },
          },
        ],
      },
      app,
    );
    expect(r.isError).toBeUndefined();
    const body = json(r);
    expect(body.code).toContain('digitalWrite(7, HIGH);');
    expect(body.code).toContain('count = 3');
    expect(app.project().name).toBe('Blink 7');
  });

  test('play melody: in the catalog, written by hand, with a warning for text that is not notes', async () => {
    const cat = blockCatalog();
    const melody = cat.find((b) => b.type === 'tone_melody')!;
    expect(melody.category).toBe('Sound');
    expect(melody.fields.NOTES.kind).toBe('text');
    expect(melody.inputs.TEMPO.kind).toBe('value');
    expect(cat.find((b) => b.type === 'tone_melody_each')!.inputs.DO.kind).toBe('statement');
    expect(cat.find((b) => b.type === 'melody_note')!.fields.WHAT.options?.map(([, v]) => v)).toEqual(['NUMBER', 'PITCH']);
    expect(json(await callTool('list_blocks', {}, fakeApp().app)).format).toContain('"C5" is a C for five beats');

    const { app } = fakeApp();
    const tune = (notes: string) => [
      {
        type: 'arduino_setup',
        inputs: {
          DO: {
            block: {
              type: 'tone_melody_each',
              fields: { NOTES: notes, PIN: '8' },
              inputs: {
                TEMPO: { shadow: { type: 'math_number', fields: { NUM: 140 } } },
                DO: { block: { type: 'led_set', fields: { PIN: '13', STATE: 'HIGH' } } },
              },
            },
          },
        },
      },
    ];
    const good = json(await callTool('set_blocks', { workspace: tune('E E E2 R G+ C#/2') }, app));
    expect(good.warnings).toEqual([]);
    expect(good.code).toContain('PROGMEM = {330, 330, 330, 0, 784, 277};');
    expect(good.code).toContain('PROGMEM = {100, 100, 200, 100, 100, 50};');
    expect(good.code).toContain('tone(8, melodyPitch, melodyMs * 9 / 10);');
    expect(good.code).toContain('digitalWrite(13, HIGH);');
    const wired = json(await callTool('wire_for_me', {}, app));
    expect(wired.parts.some((p: { kind: string }) => p.kind === 'buzzer')).toBe(true);

    const bad = json(await callTool('set_blocks', { workspace: tune('E E H2 do') }, app));
    expect(bad.warnings.length).toBe(1);
    expect(bad.warnings[0]).toContain('"H2", "do"');
  });

  test('set_blocks reports bad blocks without touching the program', async () => {
    const { app, ws } = fakeApp();
    const before = JSON.stringify(Blockly.serialization.workspaces.save(ws));
    const r = await callTool('set_blocks', { workspace: [{ type: 'no_such_block' }] }, app);
    expect(r.isError).toBe(true);
    expect(JSON.stringify(Blockly.serialization.workspaces.save(ws))).toBe(before);
  });

  test('normalizeWorkspace lays out blocks without positions', () => {
    const ws = normalizeWorkspace([{ type: 'arduino_setup' }, { type: 'arduino_loop' }]) as { blocks: { blocks: { y: number }[] } };
    expect(ws.blocks.blocks[1].y).toBeGreaterThan(ws.blocks.blocks[0].y);
  });

  test('examples, wiring and the virtual board', async () => {
    const { app, simBoard } = fakeApp();
    expect((await callTool('load_example', { id: 'button' }, app)).isError).toBeUndefined();
    const wired = json(await callTool('wire_for_me', {}, app));
    expect(wired.parts.some((p: { kind: string }) => p.kind === 'button')).toBe(true);
    expect(wired.parts.some((p: { kind: string }) => p.kind === 'led')).toBe(true);
    const r = await callTool('press_button', { down: true }, app);
    expect(r.isError).toBeUndefined();
    expect([...simBoard.snapshot().pressed].length).toBe(1);
    const state = json(await callTool('get_board_state', {}, app));
    expect(state.parts.find((p: { kind: string }) => p.kind === 'button').pressed).toBe(true);
  });

  test('the clever fan: tip the tilt switch, set the distance, read the motor and the RGB LED', async () => {
    const { app, simBoard } = fakeApp();
    expect((await callTool('load_example', { id: 'clever-fan' }, app)).isError).toBeUndefined();
    const wired = json(await callTool('wire_for_me', {}, app));
    const kinds = wired.parts.map((p: { kind: string }) => p.kind);
    for (const kind of ['rgb', 'tilt', 'ultrasonic', 'motor']) expect(kinds).toContain(kind);
    type Row = { kind: string; tilted?: boolean; cm?: number; speed?: number | null; color?: string };
    const partState = async (kind: string): Promise<Row> => json(await callTool('get_board_state', {}, app)).parts.find((p: Row) => p.kind === kind);

    expect(json(await callTool('tilt_switch', { tilted: true }, app)).tilted).toBe(true);
    expect((await partState('tilt')).tilted).toBe(true);
    await callTool('tilt_switch', { tilted: false }, app);
    expect((await partState('tilt')).tilted).toBe(false);

    expect((await callTool('set_sensor', { cm: 12 }, app)).isError).toBeUndefined();
    expect((await partState('ultrasonic')).cm).toBe(12);
    expect(simBoard.sonar.read(7, 12)).toBe(12);
    // out of range is held at the sensor's limits
    await callTool('set_sensor', { cm: 5000 }, app);
    expect((await partState('ultrasonic')).cm).toBe(400);

    // what the program would do with a hand in front: spin forward, light green
    for (const [pin, level] of [[3, 255], [4, 0], [5, 255], [9, 0], [10, 255], [11, 0]]) await simBoard.analogWrite(pin, level);
    expect((await partState('motor')).speed).toBe(1);
    expect((await partState('rgb')).color).toBe('#00ff00');
    expect(json(await callTool('get_board_state', {}, app)).problems ?? []).toEqual([]);
  });

  test('get_project gives the project its own name on either device', async () => {
    const { app, state } = fakeApp();
    state.name = 'Traffic light';
    const onVirtual = json(await callTool('get_project', { include_blocks: false }, app));
    expect(onVirtual.name).toBe('Traffic light');
    expect(onVirtual.device).toBe('virtual');
    expect(onVirtual.boardName).toBe('Virtual Arduino Uno');
    state.virtual = false;
    const onUsb = json(await callTool('get_project', { include_blocks: false }, app));
    expect(onUsb.name).toBe('Traffic light');
    expect(onUsb.device).toBe('usb');
    expect(onUsb.boardName).toBe('Arduino Uno');
    // The same after the virtual Arduino is picked through the tool, which is how the mix-up was found.
    expect(json(await callTool('select_device', { device: 'virtual' }, app))).toEqual({ ok: true, device: 'virtual' });
    expect(json(await callTool('get_project', { include_blocks: false }, app)).name).toBe('Traffic light');
    const devices = json(await callTool('list_devices', {}, app));
    expect(devices.virtual).toEqual({ device: 'virtual', boardName: 'Virtual Arduino Uno' });
    expect(devices.current.boardName).toBe('Virtual Arduino Uno');
  });

  test('a wrong example id is a tool error', async () => {
    const { app } = fakeApp();
    const r = await callTool('load_example', { id: 'nope' }, app);
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain('traffic');
  });

  test('press_button needs the virtual Arduino', async () => {
    const { app, state } = fakeApp();
    state.virtual = false;
    expect((await callTool('press_button', {}, app)).isError).toBe(true);
  });

  test('serial: read returns only new text', async () => {
    const { app, log, sent } = fakeApp();
    log.add('hello\n');
    expect(json(await callTool('read_serial', {}, app)).text).toBe('hello\n');
    log.add('again\n');
    expect(json(await callTool('read_serial', {}, app)).text).toBe('again\n');
    expect(json(await callTool('read_serial', { all: true }, app)).text).toBe('hello\nagain\n');
    await callTool('send_serial', { text: 'hi' }, app);
    expect(sent).toEqual(['hi']);
  });

  test('handleRequest routes tools/list and tools/call', async () => {
    const { app, state } = fakeApp();
    expect(((await handleRequest('tools/list', {}, app)) as { tools: unknown[] }).tools.length).toBeGreaterThan(0);
    await handleRequest('tools/call', { name: 'upload', arguments: {} }, app);
    expect(state.uploads).toBe(1);
  });
});

describe('C++ projects', () => {
  test('set_code is refused for a blocks project, and set_blocks for a C++ one', async () => {
    const { app, state } = fakeApp();
    expect((await callTool('set_code', { code: 'void setup(){}' }, app)).isError).toBe(true);
    state.code = 'void setup(){}\nvoid loop(){}';
    expect((await callTool('set_blocks', { workspace: [] }, app)).isError).toBe(true);
    expect(json(await callTool('get_project', {}, app))).toMatchObject({ language: 'cpp', code: state.code });
    expect(json(await callTool('get_project', {}, app)).blocks).toBeUndefined();
  });

  test('set_code reports compile errors by line', async () => {
    const { app, state } = fakeApp();
    await callTool('open_as_cpp', {}, app);
    state.compilerSays = "/tmp/sim/sim.ino:3:3: error: 'x' was not declared in this scope";
    const result = json(await callTool('set_code', { code: 'void setup(){}\nvoid loop(){\n  x = 1;\n}' }, app));
    expect(state.code).toContain('x = 1;');
    expect(result).toMatchObject({ ok: false, errors: [{ line: 3, column: 3, severity: 'error', message: "'x' was not declared in this scope" }] });
    state.compilerSays = '';
    expect(json(await callTool('compile', {}, app))).toMatchObject({ ok: true, errors: [] });
  });

  test('open_as_cpp makes a C++ project from the blocks', async () => {
    const { app, state } = fakeApp();
    expect(json(await callTool('open_as_cpp', {}, app))).toMatchObject({ ok: true, name: 'Test C++' });
    expect(state.code).not.toBeNull();
    expect((await callTool('open_as_cpp', {}, app)).isError).toBe(true);
  });
});
