/**
 * Runs blocks directly, one at a time, on the virtual Arduino.
 * It walks the Blockly blocks instead of generating code, so it can light up
 * the block that is running and stop at any moment.
 */
import type * as BlocklyTypes from 'blockly/core';
import { noteMs, parseMelody } from '@/lib/melody';
import { motorPinsOf } from '@/blockly/generator';
import type { SimPins } from './pins';

type Block = BlocklyTypes.Block;
type Value = number | boolean | string;

export class Unsupported extends Error {}
class Stopped extends Error {}
class Break extends Error {}
class Continue extends Error {}

export type RunnerHooks = {
  /** Called with the block being run, or null when nothing is running. */
  highlight?: (blockId: string | null) => void;
  /** "send to computer" output. */
  print?: (text: string) => void;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** A melody makes up for notes that started late, but only up to this much. */
const MELODY_CATCH_UP_MS = 250;

/** Arduino's map(), which works in whole numbers. */
const arduinoMap = (x: number, inMin: number, inMax: number, outMin: number, outMax: number) =>
  inMax === inMin ? outMin : Math.trunc(((x - inMin) * (outMax - outMin)) / (inMax - inMin) + outMin);

const toNumber = (v: Value) => (typeof v === 'number' ? v : typeof v === 'boolean' ? Number(v) : Number(v) || 0);
const toText = (v: Value) => (typeof v === 'boolean' ? (v ? '1' : '0') : String(v));
const isTruthy = (v: Value) => (typeof v === 'string' ? v.length > 0 : Boolean(v));

/** Blocks that need a part the board might not have. */
const NEEDS: Record<string, { part: 'lcd' | 'ir' | 'sound' | 'pixels' | 'sonar'; what: string }> = {
  distance_read: { part: 'sonar', what: 'The distance sensor' },
  lcd_setup: { part: 'lcd', what: 'The LCD screen' },
  lcd_print: { part: 'lcd', what: 'The LCD screen' },
  lcd_set_cursor: { part: 'lcd', what: 'The LCD screen' },
  lcd_clear: { part: 'lcd', what: 'The LCD screen' },
  ir_setup: { part: 'ir', what: 'The IR remote' },
  ir_button: { part: 'ir', what: 'The IR remote' },
  ir_button_21: { part: 'ir', what: 'The IR remote' },
  ir_code_pressed: { part: 'ir', what: 'The IR remote' },
  ir_any: { part: 'ir', what: 'The IR remote' },
  ir_last_code: { part: 'ir', what: 'The IR remote' },
  pixels_setup: { part: 'pixels', what: 'The color LEDs' },
  pixels_set: { part: 'pixels', what: 'The color LEDs' },
  pixels_fill: { part: 'pixels', what: 'The color LEDs' },
  pixels_fill_range: { part: 'pixels', what: 'The color LEDs' },
  pixels_clear: { part: 'pixels', what: 'The color LEDs' },
  pixels_brightness: { part: 'pixels', what: 'The color LEDs' },
  tone_play: { part: 'sound', what: 'Sound' },
  tone_stop: { part: 'sound', what: 'Sound' },
  tone_melody: { part: 'sound', what: 'Sound' },
  tone_melody_each: { part: 'sound', what: 'Sound' },
};

export class BlockRunner {
  private stopped = false;
  private variables = new Map<string, number>();
  private started = Date.now();
  /** What the "melody note" block reads: the note a melody is on (1 is the first) and its pitch. */
  private melodyNote = 0;
  private melodyPitch = 0;

  constructor(
    private board: SimPins,
    private hooks: RunnerHooks = {},
  ) {}

  stop() {
    this.stopped = true;
  }
  get isStopped() {
    return this.stopped;
  }

  /** Runs a "when Arduino starts" + "forever" program until stopped. */
  async runProgram(workspace: BlocklyTypes.Workspace) {
    const tops = workspace.getTopBlocks(true);
    const setup = tops.filter((b) => b.type === 'arduino_setup' && b.isEnabled());
    const loop = tops.filter((b) => b.type === 'arduino_loop' && b.isEnabled());
    this.checkSupported([...setup, ...loop]);
    this.setUpPixels(workspace);
    await this.guard(async () => {
      for (const b of setup) await this.runStatements(b.getInputTargetBlock('DO'));
      if (loop.length === 0) return;
      for (;;) {
        for (const b of loop) await this.runStatements(b.getInputTargetBlock('DO'));
        await sleep(1); // keep the app responsive even for an empty loop
      }
    });
  }

  /** Runs the stack a clicked block belongs to. Returns a value for a lone reporter block. */
  async runClicked(block: Block): Promise<Value | undefined> {
    const root = block.getRootBlock();
    this.checkSupported([root]);
    this.setUpPixels(block.workspace);
    if (root.outputConnection) {
      let result: Value | undefined;
      await this.guard(async () => {
        result = await this.value(root);
      });
      return result;
    }
    await this.guard(async () => {
      if (root.type === 'arduino_setup') {
        await this.runStatements(root.getInputTargetBlock('DO'));
      } else if (root.type === 'arduino_loop') {
        for (;;) {
          await this.runStatements(root.getInputTargetBlock('DO'));
          await sleep(1);
        }
      } else {
        await this.runStatements(root);
      }
    });
    return undefined;
  }

  /** Like the uploaded program's declarations: how many color LEDs each pin has is known before anything runs. */
  private setUpPixels(workspace: BlocklyTypes.Workspace) {
    for (const b of workspace.getBlocksByType('pixels_setup', false)) {
      if (b.isEnabled()) this.board.pixels?.setup(this.board.pinNumber(b.getFieldValue('PIN')), Number(b.getFieldValue('COUNT')));
    }
  }

  private checkSupported(roots: Block[]) {
    for (const root of roots) {
      for (const b of root.getDescendants(false)) {
        const need = NEEDS[b.type];
        if (need && !this.board[need.part]) {
          throw new Unsupported(
            `${need.what} doesn't work on this board yet.`,
          );
        }
      }
    }
  }

  private async guard(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      if (!(e instanceof Stopped)) throw e;
    } finally {
      this.hooks.highlight?.(null);
    }
  }

  private async runStatements(first: Block | null) {
    for (let b = first; b; b = b.getNextBlock()) {
      if (this.stopped) throw new Stopped();
      if (!b.isEnabled()) continue;
      this.hooks.highlight?.(b.id);
      await this.statement(b);
    }
  }

  private wait(ms: number) {
    return this.waitUntil(Date.now() + Math.max(0, ms));
  }

  private async waitUntil(end: number) {
    while (Date.now() < end) {
      if (this.stopped) throw new Stopped();
      await sleep(Math.min(20, end - Date.now()));
    }
    if (this.stopped) throw new Stopped();
  }

  private varName(b: Block) {
    return b.getFieldValue('VAR') as string;
  }

  private async valueOf(b: Block, input: string, fallback: Value = 0): Promise<Value> {
    const target = b.getInputTargetBlock(input);
    return target ? this.value(target) : fallback;
  }
  private async num(b: Block, input: string, fallback = 0) {
    return toNumber(await this.valueOf(b, input, fallback));
  }

  private async statement(b: Block): Promise<void> {
    const board = this.board;
    const pin = () => board.pinNumber(b.getFieldValue('PIN'));
    switch (b.type) {
      case 'led_set':
      case 'pin_digital_write':
        return board.digitalWrite(pin(), b.getFieldValue('STATE') === 'HIGH');
      case 'led_brightness': {
        const pct = Math.min(100, Math.max(0, await this.num(b, 'VALUE')));
        return board.analogWrite(pin(), arduinoMap(pct, 0, 100, 0, 255));
      }
      case 'pin_analog_write':
        return board.analogWrite(pin(), Math.min(255, Math.max(0, await this.num(b, 'VALUE'))));
      case 'rgb_set': {
        const color = Math.trunc(await this.num(b, 'COLOR'));
        const p = (f: string) => board.pinNumber(b.getFieldValue(f));
        await board.analogWrite(p('R'), (color >> 16) & 255);
        await board.analogWrite(p('G'), (color >> 8) & 255);
        return board.analogWrite(p('B'), color & 255);
      }
      case 'servo_write':
        return board.servoWrite(pin(), Math.min(180, Math.max(0, await this.num(b, 'ANGLE', 90))));
      case 'motor_setup':
        return;
      case 'motor_spin':
      case 'motor_stop': {
        // Step for step what the uploaded program does (see the generator).
        const pins = motorPinsOf(b.workspace);
        const [en, in1, in2] = [pins.EN, pins.IN1, pins.IN2].map((p) => board.pinNumber(p));
        if (b.type === 'motor_stop') {
          await board.analogWrite(en, 0);
          await board.digitalWrite(in1, false);
          return board.digitalWrite(in2, false);
        }
        const forward = b.getFieldValue('DIR') !== 'BACKWARD';
        const pct = Math.min(100, Math.max(0, await this.num(b, 'VALUE', 100)));
        await board.digitalWrite(in1, forward);
        await board.digitalWrite(in2, !forward);
        return board.analogWrite(en, arduinoMap(pct, 0, 100, 0, 255));
      }
      case 'time_wait': {
        const amount = await this.num(b, 'AMOUNT', 1);
        return this.wait(b.getFieldValue('UNIT') === 'S' ? amount * 1000 : amount);
      }
      case 'lcd_setup': {
        const p = (f: string) => board.pinNumber(b.getFieldValue(f));
        board.lcd!.setup({ RS: p('RS'), EN: p('EN'), D4: p('D4'), D5: p('D5'), D6: p('D6'), D7: p('D7') });
        return;
      }
      case 'lcd_print':
        board.lcd!.print(toText(await this.valueOf(b, 'TEXT', '')));
        return;
      case 'lcd_set_cursor':
        board.lcd!.setCursor(Math.trunc(await this.num(b, 'COL')), Math.trunc(await this.num(b, 'ROW')));
        return;
      case 'lcd_clear':
        board.lcd!.clear();
        return;
      case 'ir_setup':
        board.ir!.setup(pin());
        return;
      case 'pixels_setup':
        board.pixels!.setup(pin(), Number(b.getFieldValue('COUNT')));
        return;
      case 'pixels_set': {
        // LEDs are numbered from 1 on the block, from 0 on the stick.
        const n = Math.trunc(await this.num(b, 'INDEX', 1)) - 1;
        board.pixels!.set(pin(), n, Math.trunc(await this.num(b, 'COLOR')));
        return;
      }
      case 'pixels_fill':
        board.pixels!.fill(pin(), Math.trunc(await this.num(b, 'COLOR')));
        return;
      case 'pixels_fill_range': {
        const from = Math.trunc(await this.num(b, 'FROM', 1));
        const to = Math.trunc(await this.num(b, 'TO', 8));
        board.pixels!.fillRange(pin(), from - 1, to - 1, Math.trunc(await this.num(b, 'COLOR')));
        return;
      }
      case 'pixels_clear':
        board.pixels!.fill(pin(), 0);
        return;
      case 'pixels_brightness': {
        const pct = Math.min(100, Math.max(0, await this.num(b, 'VALUE', 100)));
        board.pixels!.brightness(pin(), arduinoMap(pct, 0, 100, 0, 255));
        return;
      }
      case 'tone_play': {
        const hz = await this.num(b, 'FREQ', 440);
        const ms = Math.max(0, await this.num(b, 'DURATION', 500));
        board.sound!.play(pin(), hz, ms);
        // Like the uploaded program, wait so notes in a row play one after another.
        return this.wait(ms);
      }
      case 'tone_melody':
      case 'tone_melody_each': {
        // Step for step what the uploaded program does (see the generator).
        const { notes } = parseMelody(String(b.getFieldValue('NOTES') ?? ''));
        this.melodyNote = 0;
        // When the next note is due. A browser's timers run a little late, and on a busy page
        // a lot; counting from when each note should have started, not from when it did,
        // keeps the tune on the beat the way the board's own clock does.
        let due = Date.now();
        for (const note of notes) {
          // After a long stall (the window was hidden), carry on from now instead of racing to catch up.
          if (Date.now() - due > MELODY_CATCH_UP_MS) due = Date.now();
          this.melodyPitch = note.hz;
          // The tempo is read again for every note, so a knob can change it mid-tune.
          const ms = noteMs(note.beats, await this.num(b, 'TEMPO', 120));
          if (note.hz > 0) {
            this.melodyNote++;
            const before = Date.now();
            try {
              await this.runStatements(b.getInputTargetBlock('DO'));
            } catch (e) {
              // "break" ends the melody here; "continue" goes straight to the next note.
              if (e instanceof Break) return;
              if (e instanceof Continue) continue;
              throw e;
            }
            // What the blocks in the slot took (a wait in there, say) comes on top, as on the board.
            due += Date.now() - before;
            board.sound!.play(pin(), note.hz, Math.trunc((ms * 9) / 10));
          }
          due += ms;
          await this.waitUntil(due);
        }
        return;
      }
      case 'tone_stop':
        board.sound!.stop(pin());
        return;
      case 'serial_print':
        this.hooks.print?.(toText(await this.valueOf(b, 'TEXT', '')) + '\n');
        return;
      case 'controls_if':
      case 'controls_ifelse': {
        for (let n = 0; b.getInput('IF' + n); n++) {
          if (isTruthy(await this.valueOf(b, 'IF' + n, false))) {
            return this.runStatements(b.getInputTargetBlock('DO' + n));
          }
        }
        if (b.getInput('ELSE')) return this.runStatements(b.getInputTargetBlock('ELSE'));
        return;
      }
      case 'controls_repeat_ext': {
        const times = await this.num(b, 'TIMES');
        for (let i = 0; i < times; i++) {
          if (await this.loopBody(b)) break;
        }
        return;
      }
      case 'controls_whileUntil': {
        const until = b.getFieldValue('MODE') === 'UNTIL';
        while (isTruthy(await this.valueOf(b, 'BOOL', false)) !== until) {
          if (await this.loopBody(b)) break;
          await sleep(0);
        }
        return;
      }
      case 'controls_for': {
        const name = this.varName(b);
        const from = Math.trunc(await this.num(b, 'FROM'));
        const to = Math.trunc(await this.num(b, 'TO'));
        const by = Math.abs(Math.trunc(await this.num(b, 'BY', 1))) || 1;
        const step = from <= to ? by : -by;
        for (let i = from; from <= to ? i <= to : i >= to; i += step) {
          this.variables.set(name, i);
          if (await this.loopBody(b)) break;
          i = this.variables.get(name) ?? i;
        }
        return;
      }
      case 'controls_flow_statements':
        throw b.getFieldValue('FLOW') === 'BREAK' ? new Break() : new Continue();
      case 'variables_set':
        this.variables.set(this.varName(b), Math.trunc(await this.num(b, 'VALUE')));
        return;
      case 'math_change': {
        const name = this.varName(b);
        this.variables.set(name, Math.trunc((this.variables.get(name) ?? 0) + (await this.num(b, 'DELTA'))));
        return;
      }
      default:
        throw new Unsupported(`The "${b.type}" block can't run on the virtual Arduino yet. Pick a real Arduino at the top to use it.`);
    }
  }

  /** Runs a loop's body once. Returns true when the loop should stop (break). */
  private async loopBody(b: Block): Promise<boolean> {
    try {
      await this.runStatements(b.getInputTargetBlock('DO'));
    } catch (e) {
      if (e instanceof Break) return true;
      if (!(e instanceof Continue)) throw e;
    }
    if (this.stopped) throw new Stopped();
    return false;
  }

  private async value(b: Block): Promise<Value> {
    const board = this.board;
    const pin = () => board.pinNumber(b.getFieldValue('PIN'));
    switch (b.type) {
      case 'math_number':
        return Number(b.getFieldValue('NUM'));
      case 'text':
        return String(b.getFieldValue('TEXT'));
      case 'logic_boolean':
        return b.getFieldValue('BOOL') === 'TRUE';
      case 'variables_get':
        return this.variables.get(this.varName(b)) ?? 0;
      case 'melody_note':
        return b.getFieldValue('WHAT') === 'PITCH' ? this.melodyPitch : this.melodyNote;
      case 'pin_digital_read':
        return board.digitalRead(pin());
      case 'button_pressed': {
        const pullup = b.getFieldValue('WIRING') === 'PULLUP';
        const high = await board.digitalRead(pin(), pullup);
        return pullup ? !high : high;
      }
      case 'tilt_tilted': {
        // Standing up, the switch joins its legs, like a held button; tilted, it lets go.
        const pullup = b.getFieldValue('WIRING') === 'PULLUP';
        const high = await board.digitalRead(pin(), pullup);
        return pullup ? high : !high;
      }
      case 'distance_read':
        return board.sonar!.read(board.pinNumber(b.getFieldValue('TRIG')), board.pinNumber(b.getFieldValue('ECHO')));
      case 'pin_analog_read':
        return board.analogRead(pin());
      case 'sensor_read': {
        const raw = await board.analogRead(pin());
        if (b.getFieldValue('KIND') !== 'TMP36') return raw;
        return Math.trunc(((raw * 5) / 1024 - 0.5) * 100);
      }
      case 'time_millis':
        return Date.now() - this.started;
      case 'pixels_color':
        return Number(b.getFieldValue('COLOR'));
      case 'pixels_rgb': {
        const ch = async (input: string) => Math.min(255, Math.max(0, Math.trunc(await this.num(b, input))));
        return ((await ch('R')) << 16) | ((await ch('G')) << 8) | (await ch('B'));
      }
      case 'ir_button':
      case 'ir_button_21':
        return board.ir!.pressed(Number(b.getFieldValue('CODE')));
      case 'ir_code_pressed':
        return board.ir!.pressed(await this.num(b, 'CODE'));
      case 'ir_any':
        return board.ir!.anyPressed();
      case 'ir_last_code':
        return board.ir!.lastCode();
      case 'serial_received':
        return board.serialIn?.received() ?? false;
      case 'serial_message':
        return board.serialIn?.message() ?? '';
      case 'logic_compare': {
        const a = await this.valueOf(b, 'A');
        const c = await this.valueOf(b, 'B');
        const [x, y] = typeof a === 'string' || typeof c === 'string' ? [toText(a), toText(c)] : [toNumber(a), toNumber(c)];
        switch (b.getFieldValue('OP')) {
          case 'EQ': return x === y;
          case 'NEQ': return x !== y;
          case 'LT': return x < y;
          case 'LTE': return x <= y;
          case 'GT': return x > y;
          default: return x >= y;
        }
      }
      case 'logic_operation': {
        const and = b.getFieldValue('OP') === 'AND';
        const a = isTruthy(await this.valueOf(b, 'A', and));
        if (and ? !a : a) return a;
        return isTruthy(await this.valueOf(b, 'B', and));
      }
      case 'logic_negate':
        return !isTruthy(await this.valueOf(b, 'BOOL', true));
      case 'math_arithmetic': {
        const a = await this.num(b, 'A');
        const c = await this.num(b, 'B');
        switch (b.getFieldValue('OP')) {
          case 'ADD': return a + c;
          case 'MINUS': return a - c;
          case 'MULTIPLY': return a * c;
          // Like the uploaded program: whole numbers divide to a whole number.
          case 'DIVIDE':
            if (c === 0) return 0;
            return Number.isInteger(a) && Number.isInteger(c) ? Math.trunc(a / c) : a / c;
          default: return Math.trunc(a ** c);
        }
      }
      case 'math_modulo': {
        const d = await this.num(b, 'DIVISOR', 1);
        return d === 0 ? 0 : Math.trunc(await this.num(b, 'DIVIDEND')) % Math.trunc(d);
      }
      case 'math_random_int': {
        const lo = Math.trunc(await this.num(b, 'FROM'));
        const hi = Math.trunc(await this.num(b, 'TO'));
        return lo + Math.floor(Math.random() * (hi - lo + 1));
      }
      case 'math_map':
        return arduinoMap(
          await this.num(b, 'VALUE'),
          await this.num(b, 'FROM_LOW'),
          await this.num(b, 'FROM_HIGH'),
          await this.num(b, 'TO_LOW'),
          await this.num(b, 'TO_HIGH'),
        );
      case 'text_join': {
        let out = '';
        for (let i = 0; b.getInput('ADD' + i); i++) out += toText(await this.valueOf(b, 'ADD' + i, ''));
        return out;
      }
      default:
        throw new Unsupported(`The "${b.type}" block can't run on the virtual Arduino yet. Pick a real Arduino at the top to use it.`);
    }
  }
}
