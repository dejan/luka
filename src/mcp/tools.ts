/**
 * The MCP tools an AI agent (such as Claude) uses to drive the app. The Rust
 * side (src-tauri/src/mcp.rs) runs the server and passes `tools/list` and
 * `tools/call` here; `AppControl` is the app's side, filled in by App.tsx.
 */
import { arduinoGenerator, Blockly, examples } from '@/blockly';
import { BOARDS, type CompileResult, type Port } from '@/lib/backend';
import { parseDiagnostics } from '@/lib/cpp';
import type { Language } from '@/lib/project';
import { melodyWarning } from '@/lib/melody';
import type { SimBoard } from '@/sim/board';
import { type Circuit, type CircuitPart, describeEnd, DISTANCE, PADS, PART_NAMES, partName, parseCircuit, pixelCount, ROW_NAMES, UNO_PINS } from '@/sim/circuit';
import { type LedColor, type Part, REMOTES } from '@/sim/parts';
import { BLOCK_FORMAT_NOTES, blockCatalog } from './catalog';

export type UploadOutcome = { ok: boolean; message: string; log?: string[] };

export type AppControl = {
  project(): {
    name: string;
    /** The board's fqbn. */
    board: string;
    boardName: string;
    virtual: boolean;
    port: string | null;
    running: boolean;
    /** Written with blocks, or as C++ by hand. */
    language: Language;
  };
  /** A C++ project's sketch; null for a blocks project. */
  code(): string | null;
  /** Replaces a C++ project's sketch. */
  setCode(code: string): void;
  /** The open blocks project's code as a new C++ project. Returns the new project's name. */
  openAsCpp(): string;
  /** Compiles the open project's sketch without uploading it. */
  check(): Promise<CompileResult>;
  workspace(): Blockly.Workspace | null;
  /** Replaces the open project's blocks (and its name, when given). With asNew, they become a new project next to it. */
  loadBlocks(workspace: object, name?: string, circuit?: Circuit, asNew?: boolean): void;
  ports(): Promise<Port[]>;
  selectDevice(choice: { virtual: boolean; board?: string; port?: string }): void;
  upload(): Promise<UploadOutcome>;
  stopVirtual(): void;
  circuit(): Circuit;
  setCircuit(circuit: Circuit): void;
  /** Builds the circuit the program needs on the breadboard and returns it. */
  /** Builds the circuit for the program; `ledColors` picks the colour of LEDs by pin. */
  wireForMe(ledColors?: Record<number, LedColor>): Circuit;
  /** The parts the last wireForMe had no room for on the breadboard. */
  leftOut?(): Part[];
  simBoard: SimBoard;
  serial: SerialAccess;
};

export type SerialAccess = {
  /** Text since the last read (or everything kept, with all). */
  read(all: boolean): string;
  /** Sends a line to the board: the virtual one, or the USB board (connecting first). */
  send(text: string): Promise<void>;
  /** Starts listening to a USB board, if a port is chosen and nothing is listening. */
  listen(): Promise<void>;
};

type Json = Record<string, unknown>;
type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };
type Tool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Json;
  annotations?: Json;
  run: (args: Json, app: AppControl) => Promise<unknown> | unknown;
};

const obj = (properties: Json = {}, required: string[] = []) => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
});
const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };

class ToolError extends Error {}
const fail = (message: string): never => {
  throw new ToolError(message);
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const clampMs = (v: unknown, fallback: number, max: number) =>
  Math.max(0, Math.min(max, typeof v === 'number' && Number.isFinite(v) ? v : fallback));

function codeOf(ws: Blockly.Workspace | null) {
  return ws ? arduinoGenerator.generateSketch(ws) : '';
}

/** The sketch that is uploaded: a C++ project's own text, or what the blocks make. */
const sketchOf = (app: AppControl) => app.code() ?? codeOf(app.workspace());
const isCpp = (app: AppControl) => app.project().language === 'cpp';

/** What the compiler said, cut down to what an agent needs to fix the sketch. */
function checkResult(result: CompileResult) {
  const problems = parseDiagnostics(result.output);
  return {
    ok: result.success,
    errors: problems.filter((d) => d.severity === 'error'),
    warnings: problems.filter((d) => d.severity === 'warning'),
    // The compiler's own words, when it failed for a reason that has no line in the sketch.
    ...(result.success || problems.some((d) => d.severity === 'error') ? {} : { output: result.output.split('\n').slice(-30) }),
  };
}

/** Accepts a whole Blockly workspace, {blocks: [...]}, or just the list of top-level blocks. */
export function normalizeWorkspace(input: unknown): Json {
  let ws: Json;
  if (Array.isArray(input)) ws = { blocks: { languageVersion: 0, blocks: input } };
  else if (input && typeof input === 'object') {
    ws = { ...(input as Json) };
    if (Array.isArray(ws.blocks)) ws.blocks = { languageVersion: 0, blocks: ws.blocks };
  } else return fail('workspace must be Blockly JSON: {"blocks": {"languageVersion": 0, "blocks": [...]}}');
  const blocks = (ws.blocks as Json | undefined)?.blocks;
  if (!Array.isArray(blocks)) fail('workspace.blocks.blocks must be a list of top-level blocks');
  // Lay out top-level blocks that have no position, one under the other.
  let y = 40;
  ws.blocks = {
    languageVersion: 0,
    blocks: (blocks as Json[]).map((b) => {
      const placed = typeof b.x === 'number' && typeof b.y === 'number' ? b : { ...b, x: 40, y };
      y = (placed.y as number) + 80 + 48 * countStatements(b);
      return placed;
    }),
  };
  return ws;
}

function countStatements(block: unknown): number {
  if (!block || typeof block !== 'object') return 0;
  const b = block as Json;
  let n = 1;
  for (const input of Object.values((b.inputs as Json) ?? {})) n += countStatements((input as Json)?.block);
  n += countStatements((b.next as Json)?.block);
  return n;
}

/** Loads the blocks off-screen first, so a mistake is reported instead of half-loading. */
function checkWorkspace(ws: Json): { code: string; warnings: string[] } {
  const scratch = new Blockly.Workspace();
  try {
    try {
      Blockly.serialization.workspaces.load(ws, scratch);
    } catch (e) {
      fail(`These blocks could not be loaded: ${e instanceof Error ? e.message : String(e)}. Call list_blocks for the block types and the format.`);
    }
    const warnings: string[] = [];
    const tops = scratch.getTopBlocks(false);
    const count = (type: string) => tops.filter((b) => b.type === type).length;
    if (count('arduino_setup') > 1 || count('arduino_loop') > 1)
      fail('Use at most one "arduino_setup" and one "arduino_loop" block.');
    if (count('arduino_setup') + count('arduino_loop') === 0)
      warnings.push('There is no "arduino_setup" or "arduino_loop" block, so the program does nothing.');
    const loose = tops.filter((b) => b.type !== 'arduino_setup' && b.type !== 'arduino_loop');
    if (loose.length)
      warnings.push(`${loose.length} block stack(s) are outside "when Arduino starts" and "forever", so they don't run: ${loose.map((b) => b.type).join(', ')}.`);
    for (const b of scratch.getAllBlocks(false)) {
      if (b.type !== 'tone_melody' && b.type !== 'tone_melody_each') continue;
      const problem = melodyWarning(String(b.getFieldValue('NOTES') ?? ''));
      if (problem) warnings.push(`"play melody": ${problem} The note format is in list_blocks.`);
    }
    return { code: arduinoGenerator.generateSketch(scratch), warnings };
  } finally {
    scratch.dispose();
  }
}

/**
 * Where Upload sends the program. The device's name is `boardName` for both kinds, never
 * `name`: get_project spreads this next to the project's own name.
 */
function deviceInfo(app: AppControl) {
  const p = app.project();
  return p.virtual
    ? { device: 'virtual', boardName: 'Virtual Arduino Uno', running: p.running }
    : { device: 'usb', board: p.board, boardName: p.boardName, port: p.port };
}

function partInfo(part: CircuitPart) {
  return {
    id: part.id,
    kind: part.kind,
    name: partName(part),
    ...(part.at ? { at: part.at } : {}),
    ...(part.to ? { to: part.to } : {}),
    ...(part.turned ? { turned: true } : {}),
    ...(part.color ? { color: part.color } : {}),
    ...(part.ohms ? { ohms: part.ohms } : {}),
    ...(part.pos ? { pos: part.pos } : {}),
    ...(part.shape ? { shape: part.shape } : {}),
    ...(part.shape === 'strip' ? { count: pixelCount(part) } : {}),
  };
}

function circuitInfo(app: AppControl) {
  const circuit = app.circuit();
  return {
    parts: circuit.parts.map(partInfo),
    wires: circuit.wires.map((w) => ({ ...w, from: describeEnd(w.a, circuit), to: describeEnd(w.b, circuit) })),
    issues: app.simBoard.electrics().issues,
  };
}

const CIRCUIT_NOTES = `Circuit JSON: {"parts": [...], "wires": [...]}.
Breadboard: 46 columns (c 0–45) and 14 rows (r): ${ROW_NAMES.map((n, i) => `${i}=${n}`).join(', ')}.
Rows 0/13 are the + (5V) rails, 1/12 the − (GND) rails (every 6th rail hole, c % 6 == 5, is missing).
Rows a–e (2–6) of one column are joined, so are f–j (7–11); the gap between e and f is not.
Parts: {"id", "kind", "at": {"c","r"}, ...}. Legs go along the columns from "at" (down the rows if "turned"):
led: + (anode) at c, − at c+1 (color red|yellow|green|blue|white). ldr: c, c+2. buzzer: + c, − c+3.
rgb (RGB LED, common cathode): R at c, − (to GND) c+1, G c+2, B c+3; each color leg needs its own 220 Ω resistor to a PWM pin. tilt (tilt switch): c, c+2; its legs are joined while it stands upright, wire it like a button.
pot (knob): 1 c, wiper c+1, 3 c+2. tmp36: + c, out c+1, − c+2. ir: S c, + c+1, − c+2.
button: straddles the gap: 1a at (c, 6), 1b (c, 7), 2a (c+2, 6), 2b (c+2, 7); place it with "at": {"c": n, "r": 6}.
resistor: "at" and "to" holes, "ohms" (220 for LEDs).
servo, lcd and pixels (WS2812 color LEDs: an 8-LED stick, a ring with "shape": "ring", or a strip with "shape": "strip" and "count": 1–300 LEDs, default 30) sit on the desk: "pos": {"x","z"} in cm (try servo {x: 20, z: 2}, lcd {x: 10, z: -5}, pixels {x: 19, z: 9}); wire to their pads.
ultrasonic (HC-SR04 distance sensor) and motor (a DC motor on its driver board) sit on the desk too (try ultrasonic {x: 11, z: 7.3}, motor {x: 16, z: 7.3}). ultrasonic: VCC to 5V, GND to GND, Trig and Echo to the pins of the distance_read block. motor: 5V and GND for power, EN to a PWM pin (speed), IN1 and IN2 to any pins (direction); the motor blocks use EN 5, IN1 3, IN2 4 unless a motor_setup block says otherwise.
Color LEDs chain: wire one's DOUT pad to the next one's DIN; the next shows the LEDs after the first's. Blocks: pixels_setup gives the pin's total LED count (e.g. two rings = 16, ring + 30-LED strip = 38); pixels_fill_range (FROM, TO, counted from 1) colors one ring of a chain, e.g. 9–16 for the second.
Pads: ${Object.entries(PADS).map(([k, v]) => `${k}: ${v!.join(' ')}`).join('; ')}.
Wires: {"id", "a", "b", "color"} with ends "bb:<c>:<r>", "uno:<pin>" or "pad:<part id>:<pad>". "color" is optional (an RGB number, e.g. 16347926 for orange).
Uno pins: ${Object.keys(UNO_PINS).join(' ')}.
Easiest: call wire_for_me, which builds the circuit the blocks need, then adjust.`;

function findPart(app: AppControl, id: unknown, kinds: CircuitPart['kind'][]): CircuitPart {
  const parts = app.circuit().parts.filter((p) => kinds.includes(p.kind));
  if (typeof id === 'string') {
    const p = parts.find((x) => x.id === id);
    if (p) return p;
    fail(`No ${kinds.map((k) => PART_NAMES[k]).join(' or ')} with id "${id}". Ones there are: ${parts.map((x) => x.id).join(', ') || 'none'}.`);
  }
  if (parts.length === 1) return parts[0];
  return fail(
    parts.length === 0
      ? `There is no ${kinds.map((k) => PART_NAMES[k]).join(' or ')} on the breadboard. Use wire_for_me or set_circuit first.`
      : `There are several; say which with part_id: ${parts.map((x) => x.id).join(', ')}.`,
  );
}

function requireVirtual(app: AppControl) {
  if (!app.project().virtual) fail('This works on the virtual Arduino. Pick it with select_device {"device": "virtual"}.');
}

function boardState(app: AppControl) {
  const snap = app.simBoard.snapshot();
  const e = snap.electrics;
  const circuit = snap.circuit;
  const pins: Json = {};
  snap.modes.forEach((mode, pin) => {
    if (mode === 'unset') return;
    const name = pin >= app.simBoard.analogOffset ? `A${pin - app.simBoard.analogOffset}` : String(pin);
    pins[name] = { mode, level: snap.levels[pin] };
  });
  const parts = circuit.parts.map((p) => {
    const s: Json = { id: p.id, kind: p.kind };
    if (e.led.has(p.id)) s.brightness = e.led.get(p.id);
    if (p.kind === 'led') s.lit = (e.led.get(p.id) ?? 0) > 0;
    if (p.kind === 'buzzer') s.buzzing = e.buzzing.has(p.id);
    if (e.servo.has(p.id)) s.angle = e.servo.get(p.id);
    if (p.kind === 'button') s.pressed = snap.pressed.has(p.id);
    if (p.kind === 'tilt') s.tilted = snap.pressed.has(p.id);
    if (e.rgb.has(p.id)) s.color = `#${e.rgb.get(p.id)!.toString(16).padStart(6, '0')}`;
    // −1 is full speed backward, 1 full speed forward, null no power.
    if (e.motor.has(p.id)) s.speed = e.motor.get(p.id);
    if (p.kind === 'ultrasonic') s.cm = snap.values.get(p.id) ?? DISTANCE.start;
    if (snap.values.has(p.id)) s.value = snap.values.get(p.id);
    if (e.lcd.has(p.id)) s.screen = e.lcd.get(p.id);
    if (e.pixels.has(p.id)) {
      const colors = e.pixels.get(p.id);
      s.colors = colors ? colors.map((c) => `#${c.toString(16).padStart(6, '0')}`) : null;
    }
    return s;
  });
  return {
    running: app.project().running,
    pins,
    builtinLed13: snap.levels[13] > 0,
    parts,
    lcd: snap.lcd.rows,
    tone: snap.tone ? { pin: snap.tone.pin, hz: snap.tone.hz } : null,
    irReceiverReady: e.irOk,
    issues: e.issues,
  };
}

export const TOOLS: Tool[] = [
  {
    name: 'get_project',
    title: 'Get the project',
    description:
      'The open project: its name, its language ("blocks" or "cpp"), the device it uploads to, its program (the blocks as Blockly JSON and the Arduino C++ made from them, or a C++ project\'s own sketch), and the virtual Arduino circuit.',
    inputSchema: obj({
      include_blocks: { type: 'boolean', description: 'Include the Blockly JSON (default true).' },
    }),
    annotations: readOnly,
    run: (args, app) => {
      const p = app.project();
      const ws = app.workspace();
      return {
        name: p.name,
        language: p.language,
        ...deviceInfo(app),
        code: sketchOf(app),
        ...(args.include_blocks === false || !ws || isCpp(app) ? {} : { blocks: Blockly.serialization.workspaces.save(ws) }),
        circuit: { parts: app.circuit().parts.length, wires: app.circuit().wires.length },
      };
    },
  },
  {
    name: 'get_code',
    title: 'Get the Arduino code',
    description: 'The Arduino C++ sketch exactly as it is uploaded: made from the blocks, or a C++ project\'s own text.',
    inputSchema: obj(),
    annotations: readOnly,
    run: (_args, app) => sketchOf(app),
  },
  {
    name: 'set_code',
    title: 'Replace the C++ code',
    description:
      'Replaces a C++ project\'s whole sketch and shows it in the editor. Only for C++ projects (get_project says "language": "cpp"); start one with open_as_cpp. Any Arduino C++ works, with the bundled libraries Servo, LiquidCrystal and IRremote. On the virtual Arduino the sketch is compiled and run on an emulated ATmega328P a moment later. Returns what the compiler says unless check is false.',
    inputSchema: obj(
      {
        code: { type: 'string', description: 'The whole sketch, with setup() and loop().' },
        check: { type: 'boolean', description: 'Compile it and return the errors (default true).' },
      },
      ['code'],
    ),
    annotations: { destructiveHint: true, idempotentHint: true, openWorldHint: false },
    run: async (args, app) => {
      if (!isCpp(app)) fail('This is a blocks project, so its code comes from its blocks: use set_blocks, or open_as_cpp to carry on in C++ (a new project; the blocks one is kept).');
      if (typeof args.code !== 'string') fail('code must be the sketch as text.');
      app.setCode(args.code as string);
      if (args.check === false) return { ok: true };
      return checkResult(await app.check());
    },
  },
  {
    name: 'compile',
    title: 'Check the program',
    description:
      'Compiles the open project\'s sketch without uploading it and returns the compiler\'s errors and warnings, each with its line and column in the sketch. For a C++ project the errors are also underlined in the editor.',
    inputSchema: obj(),
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async (_args, app) => checkResult(await app.check()),
  },
  {
    name: 'open_as_cpp',
    title: 'Open the blocks as C++',
    description:
      'Copies the code the open blocks project makes, and its circuit, into a new C++ project and opens it, to carry on by hand. One way: the blocks project is kept as it is, and C++ cannot be turned back into blocks.',
    inputSchema: obj(),
    annotations: { destructiveHint: false, openWorldHint: false },
    run: (_args, app) => {
      if (isCpp(app)) fail('This project is already C++.');
      return { ok: true, name: app.openAsCpp() };
    },
  },
  {
    name: 'list_blocks',
    title: 'List the blocks',
    description:
      'Every block type the app has, by sidebar category: what it says, its shape, fields (with dropdown values), inputs, and a JSON example. Read this before set_blocks.',
    inputSchema: obj({ category: { type: 'string', description: 'Only this category, e.g. "Lights".' } }),
    annotations: readOnly,
    run: (args) => {
      const all = blockCatalog();
      const blocks = typeof args.category === 'string'
        ? all.filter((b) => b.category.toLowerCase() === String(args.category).toLowerCase())
        : all;
      return { format: BLOCK_FORMAT_NOTES, categories: [...new Set(all.map((b) => b.category))], blocks };
    },
  },
  {
    name: 'set_blocks',
    title: 'Replace the blocks',
    description:
      'Replaces the whole program with these blocks (Blockly JSON, see list_blocks) and shows them in the app. Returns the Arduino C++ they make. The old blocks are replaced, so read them first with get_project if you mean to change them.',
    inputSchema: obj(
      {
        workspace: {
          type: 'object',
          description: 'Blockly JSON: {"blocks": {"languageVersion": 0, "blocks": [...]}}. A bare list of top-level blocks also works.',
        },
        name: { type: 'string', description: 'A new project name.' },
      },
      ['workspace'],
    ),
    annotations: { destructiveHint: true, idempotentHint: true, openWorldHint: false },
    run: (args, app) => {
      if (isCpp(app)) fail('This is a C++ project, which has no blocks: use set_code.');
      const ws = normalizeWorkspace(args.workspace);
      const { warnings } = checkWorkspace(ws);
      app.loadBlocks(ws, typeof args.name === 'string' && args.name.trim() ? args.name.trim() : undefined, app.circuit());
      return { ok: true, warnings, code: codeOf(app.workspace()) };
    },
  },
  {
    name: 'list_examples',
    title: 'List the examples',
    description: 'The example projects that come with the app.',
    inputSchema: obj(),
    annotations: readOnly,
    run: () => examples.map(({ id, name, description }) => ({ id, name, description })),
  },
  {
    name: 'load_example',
    title: 'Open an example',
    description: 'Opens an example (see list_examples) as a new project, with its circuit already built on the virtual Arduino. The project that was open is kept, saved, in the project list.',
    inputSchema: obj({ id: { type: 'string' } }, ['id']),
    annotations: { destructiveHint: true, openWorldHint: false },
    run: (args, app) => {
      const ex = examples.find((e) => e.id === args.id) ?? fail(`No example "${args.id}". Try: ${examples.map((e) => e.id).join(', ')}.`);
      app.loadBlocks(ex.workspace, ex.name, { parts: [], wires: [] }, true);
      // Examples come wired, so they run on the virtual Arduino as they are.
      app.wireForMe(ex.ledColors);
      return { ok: true, name: ex.name, code: codeOf(app.workspace()) };
    },
  },
  {
    name: 'list_devices',
    title: 'List devices',
    description:
      'Where a program can go: the virtual Arduino, and the USB boards plugged in (looked for again now). Also the boards that can be picked and the one in use.',
    inputSchema: obj(),
    annotations: readOnly,
    run: async (_args, app) => ({
      current: deviceInfo(app),
      virtual: { device: 'virtual', boardName: 'Virtual Arduino Uno' },
      usbPorts: await app.ports(),
      boards: BOARDS,
    }),
  },
  {
    name: 'select_device',
    title: 'Pick the device',
    description:
      'Picks where Upload sends the program: "virtual" (the simulator next to the blocks) or "usb" (a real board). For usb, board is an fqbn from list_devices or "auto" to follow what is plugged in, and port a USB port address.',
    inputSchema: obj(
      {
        device: { type: 'string', enum: ['virtual', 'usb'] },
        board: { type: 'string', description: 'usb only: an fqbn such as arduino:avr:uno, or "auto".' },
        port: { type: 'string', description: 'usb only: the port address, e.g. /dev/cu.usbmodem14101 or COM3.' },
      },
      ['device'],
    ),
    annotations: { idempotentHint: true, destructiveHint: false, openWorldHint: false },
    run: async (args, app) => {
      if (args.device === 'virtual') {
        app.selectDevice({ virtual: true });
        return { ok: true, device: 'virtual' };
      }
      if (args.device !== 'usb') fail('device is "virtual" or "usb".');
      const board = typeof args.board === 'string' ? args.board : undefined;
      if (board && board !== 'auto' && !BOARDS.some((b) => b.fqbn === board))
        fail(`Unknown board "${board}". Use one of: ${BOARDS.map((b) => b.fqbn).join(', ')}, or "auto".`);
      const port = typeof args.port === 'string' ? args.port : undefined;
      if (port && !(await app.ports()).some((p) => p.address === port)) fail(`Nothing is plugged in at "${port}". See list_devices.`);
      app.selectDevice({ virtual: false, board, port });
      await sleep(0);
      return { ok: true, ...deviceInfo(app) };
    },
  },
  {
    name: 'upload',
    title: 'Upload',
    description:
      'Presses Upload. On the virtual Arduino the program starts running right away (a C++ project is compiled first, and runs on an emulated chip). On a USB board it is compiled and uploaded (this can take a minute); with no board plugged in it is only checked. Returns what happened and, if it failed, the compiler output.',
    inputSchema: obj(),
    annotations: { destructiveHint: false, openWorldHint: true },
    run: async (_args, app) => {
      const result = await app.upload();
      const tail = result.log?.slice(-40);
      return { ...result, log: result.ok ? undefined : tail };
    },
  },
  {
    name: 'stop',
    title: 'Stop the virtual Arduino',
    description: 'Stops the program on the virtual Arduino and resets it.',
    inputSchema: obj(),
    annotations: { idempotentHint: true, destructiveHint: false, openWorldHint: false },
    run: (_args, app) => {
      app.stopVirtual();
      return { ok: true };
    },
  },
  {
    name: 'read_serial',
    title: 'Read serial messages',
    description:
      'What the board sent with "send to computer" (Serial.print), from the virtual Arduino or the USB board. By default only what came since the last read. On a USB board this starts listening at 9600 baud if nothing is.',
    inputSchema: obj({
      wait_ms: { type: 'number', description: 'Wait this long first, to collect more (max 10000).' },
      all: { type: 'boolean', description: 'Everything kept, not just what is new.' },
    }),
    annotations: readOnly,
    run: async (args, app) => {
      await app.serial.listen();
      const wait = clampMs(args.wait_ms, 0, 10_000);
      if (wait) await sleep(wait);
      return { text: app.serial.read(args.all === true) };
    },
  },
  {
    name: 'send_serial',
    title: 'Send a serial message',
    description: 'Sends a line to the board, as typed in the message box. The program reads it with the "message from computer" blocks.',
    inputSchema: obj({ text: { type: 'string' } }, ['text']),
    annotations: { destructiveHint: false, openWorldHint: true },
    run: async (args, app) => {
      if (typeof args.text !== 'string' || !args.text) fail('text is required.');
      await app.serial.send(String(args.text));
      return { ok: true };
    },
  },
  {
    name: 'get_circuit',
    title: 'Get the circuit',
    description: 'The virtual Arduino\'s breadboard circuit: parts, wires (with plain names for each end), and wiring problems the app spotted. Also explains the circuit format.',
    inputSchema: obj(),
    annotations: readOnly,
    run: (_args, app) => ({ ...circuitInfo(app), format: CIRCUIT_NOTES }),
  },
  {
    name: 'set_circuit',
    title: 'Replace the circuit',
    description: 'Replaces the virtual Arduino\'s breadboard circuit (format in get_circuit). Returns the wiring problems the app spots.',
    inputSchema: obj(
      {
        circuit: {
          type: 'object',
          properties: { parts: { type: 'array', items: { type: 'object' } }, wires: { type: 'array', items: { type: 'object' } } },
          required: ['parts', 'wires'],
        },
      },
      ['circuit'],
    ),
    annotations: { destructiveHint: true, idempotentHint: true, openWorldHint: false },
    run: async (args, app) => {
      const circuit = parseCircuit(args.circuit) ?? fail('circuit needs "parts" and "wires" lists.');
      const kinds = new Set(Object.keys(PART_NAMES));
      const bad = circuit.parts.filter((p) => !kinds.has(p.kind));
      if (bad.length) fail(`Unknown part kind: ${bad.map((p) => p.kind).join(', ')}. Kinds: ${[...kinds].join(', ')}.`);
      const ids = circuit.parts.map((p) => p.id).concat(circuit.wires.map((w) => w.id));
      if (new Set(ids).size !== ids.length) fail('Every part and wire needs its own id.');
      circuit.wires = circuit.wires.map((w, i) => ({ ...w, id: w.id ?? `wire-${i}`, color: typeof w.color === 'number' ? w.color : 0xf97316 }));
      app.setCircuit(circuit);
      await sleep(0);
      return { ok: true, issues: app.simBoard.electrics().issues };
    },
  },
  {
    name: 'wire_for_me',
    title: 'Assemble it for me',
    description: 'Builds the breadboard circuit the program needs on the virtual Arduino (like the "Assemble it for me" button), replacing the circuit there. For a C++ project the parts are read off its calls (pinMode, analogRead, tone, Servo attach, LiquidCrystal, IrReceiver.begin, pulseIn).',
    inputSchema: obj(),
    annotations: { destructiveHint: true, idempotentHint: true, openWorldHint: false },
    run: async (_args, app) => {
      app.wireForMe();
      await sleep(0);
      const leftOut = app.leftOut?.() ?? [];
      return {
        ...circuitInfo(app),
        ...(leftOut.length
          ? { left_out: leftOut, note: `The breadboard is full: ${leftOut.length} part(s) the program uses were left out. Use fewer parts, or place them yourself with set_circuit.` }
          : {}),
      };
    },
  },
  {
    name: 'get_board_state',
    title: 'Look at the virtual Arduino',
    description:
      'What the virtual Arduino is doing now: pins in use, which LEDs are lit, RGB LED, LED stick and ring colors, servo angles, motor speeds (−1 to 1), the LCD text, the sound playing, buttons held, tilt switches tipped, knob, sensor and distance values, and wiring problems.',
    inputSchema: obj(),
    annotations: readOnly,
    run: (_args, app) => boardState(app),
  },
  {
    name: 'press_button',
    title: 'Press a button',
    description: 'Presses a push button on the virtual Arduino\'s breadboard, holds it for hold_ms, and lets go. Use down to keep it held (true) or let go (false) instead.',
    inputSchema: obj({
      part_id: { type: 'string', description: 'The button\'s id (from get_circuit). Not needed with only one button.' },
      hold_ms: { type: 'number', description: 'How long to hold it (default 300, max 10000).' },
      down: { type: 'boolean', description: 'Hold it down (true) or let go (false), and return straight away.' },
    }),
    annotations: { destructiveHint: false, openWorldHint: false },
    run: async (args, app) => {
      requireVirtual(app);
      const part = findPart(app, args.part_id, ['button']);
      if (typeof args.down === 'boolean') {
        app.simBoard.setPressed(part.id, args.down);
        return { ok: true, pressed: args.down };
      }
      app.simBoard.setPressed(part.id, true);
      await sleep(clampMs(args.hold_ms, 300, 10_000));
      app.simBoard.setPressed(part.id, false);
      return { ok: true };
    },
  },
  {
    name: 'tilt_switch',
    title: 'Tip a tilt switch',
    description: 'Tips a tilt switch on the virtual Arduino\'s breadboard over (tilted: true) or stands it back up (false). It stays that way.',
    inputSchema: obj(
      {
        part_id: { type: 'string', description: 'The tilt switch\'s id (from get_circuit). Not needed with only one.' },
        tilted: { type: 'boolean' },
      },
      ['tilted'],
    ),
    annotations: { idempotentHint: true, destructiveHint: false, openWorldHint: false },
    run: (args, app) => {
      requireVirtual(app);
      const part = findPart(app, args.part_id, ['tilt']);
      app.simBoard.setPressed(part.id, args.tilted === true);
      return { ok: true, id: part.id, tilted: args.tilted === true };
    },
  },
  {
    name: 'set_sensor',
    title: 'Turn a knob or set a sensor',
    description:
      'Sets a knob (pot), light sensor (ldr), temperature sensor (tmp36) or distance sensor (ultrasonic) on the virtual Arduino. value is 0–1023 as analogRead sees it; for tmp36 you can give celsius instead. For the distance sensor give cm (2–400): how far away the thing in front of it is.',
    inputSchema: obj({
      part_id: { type: 'string', description: 'The part\'s id (from get_circuit). Not needed with only one.' },
      value: { type: 'number', description: '0–1023.' },
      celsius: { type: 'number', description: 'tmp36 only: the temperature.' },
      cm: { type: 'number', description: 'ultrasonic only: the distance, 2–400.' },
    }),
    annotations: { idempotentHint: true, destructiveHint: false, openWorldHint: false },
    run: (args, app) => {
      const part = findPart(app, args.part_id, typeof args.cm === 'number' ? ['ultrasonic'] : ['pot', 'ldr', 'tmp36']);
      let raw: number;
      if (typeof args.cm === 'number') raw = args.cm;
      else if (typeof args.celsius === 'number') {
        if (part.kind !== 'tmp36') fail('celsius is only for the temperature sensor.');
        raw = Math.round(((args.celsius / 100 + 0.5) * 1024) / 5);
      } else if (typeof args.value === 'number') raw = args.value;
      else return fail('Give value (0–1023), celsius or cm.');
      app.simBoard.setValue(part.id, raw);
      return { ok: true, id: part.id, value: app.simBoard.getValue(part.id) };
    },
  },
  {
    name: 'press_remote',
    title: 'Press a remote button',
    description:
      'Presses a button on the IR remote pointed at the virtual Arduino\'s IR receiver. button is a label like "OK", "1", "▲ up" (17-button mini remote) or "VOL+" (21-button kit remote), or give the code number.',
    inputSchema: obj({
      button: { type: 'string' },
      code: { type: 'number' },
    }),
    annotations: { destructiveHint: false, openWorldHint: false },
    run: (args, app) => {
      requireVirtual(app);
      let code = typeof args.code === 'number' ? args.code : undefined;
      if (code === undefined) {
        const label = String(args.button ?? '').trim().toLowerCase();
        const all = [...REMOTES.mini, ...REMOTES.kit];
        const hit = all.find((b) => b.label.toLowerCase() === label) ?? all.find((b) => b.label.toLowerCase().includes(label) && label);
        code = hit?.code ?? fail(`No remote button "${args.button}". Buttons: ${[...new Set(all.map((b) => b.label))].join(', ')}.`);
      }
      if (!app.simBoard.pressRemote(code)) fail('No IR receiver is wired up on the pin the program listens to. Check get_circuit for issues.');
      return { ok: true, code };
    },
  },
];

const byName = new Map(TOOLS.map((t) => [t.name, t]));

export function listTools() {
  return {
    tools: TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({
      name,
      title,
      description,
      inputSchema,
      ...(annotations ? { annotations } : {}),
    })),
  };
}

export async function callTool(name: string, args: Json | undefined, app: AppControl): Promise<ToolResult> {
  const tool = byName.get(name);
  if (!tool) return { content: [{ type: 'text', text: `Unknown tool: ${name}` }], isError: true };
  try {
    const value = await tool.run(args ?? {}, app);
    const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
    return { content: [{ type: 'text', text: text || '(empty)' }] };
  } catch (e) {
    return { content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }], isError: true };
  }
}

/** One MCP request passed on by the Rust side. */
export async function handleRequest(method: string, params: Json | undefined, app: AppControl): Promise<unknown> {
  if (method === 'tools/list') return listTools();
  if (method === 'tools/call') return callTool(String(params?.name ?? ''), params?.arguments as Json | undefined, app);
  throw new Error(`Unsupported method ${method}`);
}
