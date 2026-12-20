import * as Blockly from 'blockly/core';
import { parseMelody } from '@/lib/melody';
import { MAX_PIXELS, PIXEL_COUNT } from '@/sim/circuit';

/** C++ operator precedence, lowest number binds tightest. */
export const Order = {
  ATOMIC: 0,
  POSTFIX: 2, // a() a[] a.b
  UNARY: 3, // ! - (cast)
  MULTIPLICATIVE: 5, // * / %
  ADDITIVE: 6, // + -
  RELATIONAL: 8, // < <= > >=
  EQUALITY: 9, // == !=
  LOGICAL_AND: 13,
  LOGICAL_OR: 14,
  CONDITIONAL: 15,
  ASSIGNMENT: 16,
  NONE: 99,
} as const;

const RESERVED =
  'setup,loop,if,else,for,switch,case,while,do,break,continue,return,goto,define,include,' +
  'HIGH,LOW,INPUT,OUTPUT,INPUT_PULLUP,true,false,int,long,float,double,char,bool,boolean,byte,' +
  'word,void,unsigned,signed,const,static,volatile,String,string,sizeof,new,delete,class,' +
  'struct,union,enum,public,private,protected,this,auto,register,typedef,namespace,using,' +
  'pinMode,digitalWrite,digitalRead,analogRead,analogWrite,delay,millis,micros,tone,noTone,' +
  'map,constrain,random,randomSeed,abs,min,max,pow,sqrt,Serial,Servo,LiquidCrystal,lcd,Adafruit_NeoPixel,' +
  'IrReceiver,irCode,irFresh,irAt,irPoll,irAnyPressed,irPressed,readTemperature,readDistance,setRgbLed,pulseIn,delayMicroseconds,' +
  'serialMessage,serialReceived,fillLeds,melodyNote,melodyPitch,melodyStep,melodyMs,pgm_read_word,PROGMEM';

export const DEFAULT_IR_PIN = '11';
export const DEFAULT_LCD_PINS = { RS: '12', EN: '11', D4: '5', D5: '4', D6: '3', D7: '2' };
/** How the starter kits wire a motor driver: EN (speed) on a pin with ~, IN1 and IN2 (direction) next to it. */
export const DEFAULT_MOTOR_PINS = { EN: '5', IN1: '3', IN2: '4' };

export class ArduinoGenerator extends Blockly.CodeGenerator {
  /** Keyed lines that go at the top of the sketch (#include, globals). */
  includes = new Map<string, string>();
  globals = new Map<string, string>();
  /** Keyed lines that go at the top of setup() (pinMode, begin calls). */
  setups = new Map<string, string>();

  constructor() {
    super('Arduino');
    this.INDENT = '  ';
    this.addReservedWords(RESERVED);
  }

  override init(workspace: Blockly.Workspace) {
    super.init(workspace);
    this.includes.clear();
    this.globals.clear();
    this.setups.clear();
    if (!this.nameDB_) this.nameDB_ = new Blockly.Names(this.RESERVED_WORDS_);
    else this.nameDB_.reset();
    this.nameDB_.setVariableMap(workspace.getVariableMap());
    this.nameDB_.populateVariables(workspace);

    for (const variable of workspace.getVariableMap().getAllVariables()) {
      const name = this.nameDB_.getName(variable.getId(), Blockly.Names.NameType.VARIABLE);
      this.globals.set(`var_${name}`, `long ${name} = 0;`);
    }
    this.isInitialized = true;
  }

  addInclude(header: string) {
    this.includes.set(header, `#include <${header}>`);
  }
  addGlobal(key: string, line: string) {
    if (!this.globals.has(key)) this.globals.set(key, line);
  }
  addSetup(key: string, line: string, override = false) {
    if (override || !this.setups.has(key)) this.setups.set(key, line);
  }
  /** Ensure pinMode is configured for a pin, once per pin. */
  setPinMode(pin: string, mode: 'OUTPUT' | 'INPUT' | 'INPUT_PULLUP') {
    this.addSetup(`pinMode_${pin}`, `pinMode(${pin}, ${mode});`);
  }

  override scrub_(block: Blockly.Block, code: string, thisOnly?: boolean): string {
    const next = block.nextConnection?.targetBlock();
    if (next && !thisOnly) return code + this.blockToCode(next);
    return code;
  }

  override scrubNakedValue(line: string): string {
    return `${line};\n`;
  }

  quote(text: string): string {
    const escaped = text
      .replace(/\\/g, '\\\\')
      .replace(/\n/g, '\\n')
      .replace(/"/g, '\\"');
    return `"${escaped}"`;
  }

  /** Builds a full Arduino sketch from the workspace. */
  generateSketch(workspace: Blockly.Workspace): string {
    this.init(workspace);
    const tops = workspace.getTopBlocks(true);
    const setupBodies: string[] = [];
    const loopBodies: string[] = [];
    for (const block of tops) {
      if (!block.isEnabled()) continue;
      if (block.type === 'arduino_setup') setupBodies.push(this.statementToCode(block, 'DO'));
      else if (block.type === 'arduino_loop') loopBodies.push(this.statementToCode(block, 'DO'));
    }

    const header = '// Read-only: change the blocks to change this code.\n';
    const includes = [...this.includes.values()].join('\n');
    const globals = [...this.globals.values()].join('\n');
    const setupLines = [...this.setups.values()].map((l) => this.INDENT + l + '\n').join('');

    const parts = [header];
    if (includes) parts.push(includes + '\n');
    if (globals) parts.push(globals + '\n');
    parts.push(`void setup() {\n${setupLines}${setupBodies.join('')}}\n`);
    parts.push(`void loop() {\n${loopBodies.join('')}}\n`);
    this.isInitialized = false;
    return parts.join('\n');
  }
}

export const arduinoGenerator = new ArduinoGenerator();
const g = arduinoGenerator;
type B = Blockly.Block;

const value = (block: B, name: string, order: number, fallback = '0') =>
  g.valueToCode(block, name, order) || fallback;

// ── Program ────────────────────────────────────────────────────────────
g.forBlock['arduino_setup'] = () => '';
g.forBlock['arduino_loop'] = () => '';

// ── Lights ─────────────────────────────────────────────────────────────
g.forBlock['led_set'] = (block: B) => {
  const pin = block.getFieldValue('PIN');
  g.setPinMode(pin, 'OUTPUT');
  return `digitalWrite(${pin}, ${block.getFieldValue('STATE')});\n`;
};
g.forBlock['led_brightness'] = (block: B) => {
  const pin = block.getFieldValue('PIN');
  g.setPinMode(pin, 'OUTPUT');
  const v = value(block, 'VALUE', Order.NONE);
  return `analogWrite(${pin}, map(constrain(${v}, 0, 100), 0, 100, 0, 255));\n`;
};

/** One number for a color (0xRRGGBB) onto an RGB LED's three pins. Only made when the color isn't known until the program runs. */
const SET_RGB_LED = `// Shows a color (0xRRGGBB) on an RGB LED: its red, green and blue parts go to the three pins.
void setRgbLed(int redPin, int greenPin, int bluePin, unsigned long color) {
  analogWrite(redPin, (color >> 16) & 255);
  analogWrite(greenPin, (color >> 8) & 255);
  analogWrite(bluePin, color & 255);
}`;
g.forBlock['rgb_set'] = (block: B) => {
  const pins = ['R', 'G', 'B'].map((f) => String(block.getFieldValue(f)));
  for (const pin of pins) g.setPinMode(pin, 'OUTPUT');
  const color = block.getInputTargetBlock('COLOR');
  // A color picked on the block is written out as its three numbers, so the code reads like a tutorial's.
  let levels: string[] | null = null;
  if (!color) levels = ['0', '0', '0'];
  else if (color.type === 'pixels_color') {
    const c = Number(color.getFieldValue('COLOR'));
    levels = [c >> 16, c >> 8, c].map((n) => String(n & 255));
  } else if (color.type === 'pixels_rgb') {
    levels = ['R', 'G', 'B'].map((input) => `constrain(${value(color, input, Order.NONE)}, 0, 255)`);
  }
  if (levels) return pins.map((pin, i) => `analogWrite(${pin}, ${levels[i]});\n`).join('');
  g.addGlobal('fn_setRgbLed', SET_RGB_LED);
  return `setRgbLed(${pins.join(', ')}, ${value(block, 'COLOR', Order.NONE)});\n`;
};

// ── Pins ───────────────────────────────────────────────────────────────
g.forBlock['pin_digital_write'] = (block: B) => {
  const pin = block.getFieldValue('PIN');
  g.setPinMode(pin, 'OUTPUT');
  return `digitalWrite(${pin}, ${block.getFieldValue('STATE')});\n`;
};
g.forBlock['pin_digital_read'] = (block: B) => {
  const pin = block.getFieldValue('PIN');
  g.setPinMode(pin, 'INPUT');
  return [`digitalRead(${pin}) == HIGH`, Order.EQUALITY];
};
g.forBlock['pin_analog_write'] = (block: B) => {
  const pin = block.getFieldValue('PIN');
  g.setPinMode(pin, 'OUTPUT');
  return `analogWrite(${pin}, constrain(${value(block, 'VALUE', Order.NONE)}, 0, 255));\n`;
};
g.forBlock['pin_analog_read'] = (block: B) => [
  `analogRead(${block.getFieldValue('PIN')})`,
  Order.POSTFIX,
];

// ── Inputs ─────────────────────────────────────────────────────────────
g.forBlock['button_pressed'] = (block: B) => {
  const pin = block.getFieldValue('PIN');
  const pullup = block.getFieldValue('WIRING') === 'PULLUP';
  g.setPinMode(pin, pullup ? 'INPUT_PULLUP' : 'INPUT');
  return [`digitalRead(${pin}) == ${pullup ? 'LOW' : 'HIGH'}`, Order.EQUALITY];
};
g.forBlock['sensor_read'] = (block: B) => {
  const pin = block.getFieldValue('PIN');
  if (block.getFieldValue('KIND') === 'TMP36') {
    g.addGlobal(
      'fn_readTemperature',
      'long readTemperature(int pin) {\n' +
        '  float volts = analogRead(pin) * 5.0 / 1024.0;\n' +
        '  return (long)((volts - 0.5) * 100.0);\n' +
        '}',
    );
    return [`readTemperature(${pin})`, Order.POSTFIX];
  }
  return [`analogRead(${pin})`, Order.POSTFIX];
};

g.forBlock['tilt_tilted'] = (block: B) => {
  const pin = block.getFieldValue('PIN');
  const pullup = block.getFieldValue('WIRING') === 'PULLUP';
  g.setPinMode(pin, pullup ? 'INPUT_PULLUP' : 'INPUT');
  // Standing up, the switch is closed, like a held button. Tilted, it is open.
  return [`digitalRead(${pin}) == ${pullup ? 'HIGH' : 'LOW'}`, Order.EQUALITY];
};
g.forBlock['distance_read'] = (block: B) => {
  const trig = block.getFieldValue('TRIG');
  const echo = block.getFieldValue('ECHO');
  g.setPinMode(trig, 'OUTPUT');
  g.setPinMode(echo, 'INPUT');
  g.addGlobal(
    'fn_readDistance',
    '// Sends a ping and times its echo. Gives centimetres, or 0 when nothing is in range.\n' +
      'long readDistance(int trigPin, int echoPin) {\n' +
      '  digitalWrite(trigPin, LOW);\n' +
      '  delayMicroseconds(2);\n' +
      '  digitalWrite(trigPin, HIGH);\n' +
      '  delayMicroseconds(10);\n' +
      '  digitalWrite(trigPin, LOW);\n' +
      '  // Sound takes about 58 microseconds to go one centimetre and come back.\n' +
      '  return pulseIn(echoPin, HIGH, 30000) / 58;\n' +
      '}',
  );
  return [`readDistance(${trig}, ${echo})`, Order.POSTFIX];
};

// ── Time ───────────────────────────────────────────────────────────────
g.forBlock['time_wait'] = (block: B) => {
  if (block.getFieldValue('UNIT') === 'S') {
    const v = value(block, 'AMOUNT', Order.MULTIPLICATIVE, '1');
    // Plain numbers are converted right here so the code reads delay(1000).
    if (/^\d+(\.\d+)?$/.test(v)) return `delay(${Math.round(Number(v) * 1000)});\n`;
    return `delay(${v} * 1000L);\n`;
  }
  return `delay(${value(block, 'AMOUNT', Order.NONE, '1000')});\n`;
};
g.forBlock['time_millis'] = () => ['(long)millis()', Order.UNARY];

// ── Motors ─────────────────────────────────────────────────────────────
g.forBlock['servo_write'] = (block: B) => {
  const pin = block.getFieldValue('PIN');
  g.addInclude('Servo.h');
  g.addGlobal(`servo_${pin}`, `Servo servo_${pin};`);
  g.addSetup(`servo_${pin}`, `servo_${pin}.attach(${pin});`);
  return `servo_${pin}.write(constrain(${value(block, 'ANGLE', Order.NONE, '90')}, 0, 180));\n`;
};

/** The pins the motor driver is on: a "motor driver pins" block anywhere in the program says, else the kit's. */
export function motorPinsOf(workspace: Blockly.Workspace) {
  const setup = workspace.getBlocksByType('motor_setup', false).find((b) => b.isEnabled());
  const pin = (f: keyof typeof DEFAULT_MOTOR_PINS) => String(setup?.getFieldValue(f) ?? DEFAULT_MOTOR_PINS[f]);
  return { EN: pin('EN'), IN1: pin('IN1'), IN2: pin('IN2') };
}
function useMotor(block: B) {
  const pins = motorPinsOf(block.workspace);
  for (const pin of Object.values(pins)) g.setPinMode(pin, 'OUTPUT');
  return pins;
}
g.forBlock['motor_setup'] = (block: B) => {
  useMotor(block);
  return '';
};
g.forBlock['motor_spin'] = (block: B) => {
  const { EN, IN1, IN2 } = useMotor(block);
  const forward = block.getFieldValue('DIR') !== 'BACKWARD';
  const v = value(block, 'VALUE', Order.NONE, '100');
  return (
    `digitalWrite(${IN1}, ${forward ? 'HIGH' : 'LOW'});\n` +
    `digitalWrite(${IN2}, ${forward ? 'LOW' : 'HIGH'});\n` +
    `analogWrite(${EN}, map(constrain(${v}, 0, 100), 0, 100, 0, 255));\n`
  );
};
g.forBlock['motor_stop'] = (block: B) => {
  const { EN, IN1, IN2 } = useMotor(block);
  return `analogWrite(${EN}, 0);\ndigitalWrite(${IN1}, LOW);\ndigitalWrite(${IN2}, LOW);\n`;
};

// ── Color LEDs (WS2812 stick or ring) ──────────────────────────────────
/** How many color LEDs are on a pin: a "LEDs in all" block for it says, else 8 (one stick or ring). */
export function pixelCountOn(workspace: Blockly.Workspace, pin: string) {
  const setup = workspace.getBlocksByType('pixels_setup', false).find((b) => b.isEnabled() && b.getFieldValue('PIN') === pin);
  const n = Math.round(Number(setup?.getFieldValue('COUNT') ?? PIXEL_COUNT));
  return Math.max(1, Math.min(MAX_PIXELS, n || PIXEL_COUNT));
}

/** The color LEDs on this block's pin, set up once. Returns their name. */
function usePixels(block: B) {
  const pin = block.getFieldValue('PIN');
  const name = `pixels_${pin}`;
  g.addInclude('Adafruit_NeoPixel.h');
  g.addGlobal(name, `Adafruit_NeoPixel ${name}(${pixelCountOn(block.workspace, pin)}, ${pin}, NEO_GRB + NEO_KHZ800);`);
  g.addSetup(name, `${name}.begin();`);
  return name;
}
const pixelColor = (block: B) => value(block, 'COLOR', Order.NONE, '0');
// Each block shows its change straight away, so there is no separate "show" block to forget.
g.forBlock['pixels_set'] = (block: B) => {
  const name = usePixels(block);
  // Kids count the LEDs from 1; the library counts from 0.
  const n = value(block, 'INDEX', Order.ADDITIVE, '1');
  const index = /^-?\d+$/.test(n) ? String(Number(n) - 1) : `${n} - 1`;
  return `${name}.setPixelColor(${index}, ${pixelColor(block)});\n${name}.show();\n`;
};
g.forBlock['pixels_setup'] = (block: B) => {
  usePixels(block);
  return '';
};
g.forBlock['pixels_fill'] = (block: B) => {
  const name = usePixels(block);
  return `${name}.fill(${pixelColor(block)});\n${name}.show();\n`;
};
/** LEDs `from` to `to`, counted from 1, in one color: a ring or stick further down the chain, or part of a strip. */
const FILL_LEDS = `void fillLeds(Adafruit_NeoPixel &leds, long from, long to, uint32_t color) {
  for (long i = max(from, 1L); i <= to && i <= (long)leds.numPixels(); i++) leds.setPixelColor(i - 1, color);
  leds.show();
}`;
g.forBlock['pixels_fill_range'] = (block: B) => {
  const name = usePixels(block);
  g.addGlobal('fillLeds', FILL_LEDS);
  const from = value(block, 'FROM', Order.NONE, '1');
  const to = value(block, 'TO', Order.NONE, String(PIXEL_COUNT));
  return `fillLeds(${name}, ${from}, ${to}, ${pixelColor(block)});\n`;
};
g.forBlock['pixels_clear'] = (block: B) => {
  const name = usePixels(block);
  return `${name}.clear();\n${name}.show();\n`;
};
g.forBlock['pixels_brightness'] = (block: B) => {
  const name = usePixels(block);
  const v = value(block, 'VALUE', Order.NONE, '100');
  return `${name}.setBrightness(map(constrain(${v}, 0, 100), 0, 100, 0, 255));\n${name}.show();\n`;
};
g.forBlock['pixels_color'] = (block: B) => [String(block.getFieldValue('COLOR')), Order.ATOMIC];
g.forBlock['pixels_rgb'] = (block: B) => {
  g.addInclude('Adafruit_NeoPixel.h');
  const ch = (input: string) => `constrain(${value(block, input, Order.NONE)}, 0, 255)`;
  return [`Adafruit_NeoPixel::Color(${ch('R')}, ${ch('G')}, ${ch('B')})`, Order.POSTFIX];
};

// ── LCD ────────────────────────────────────────────────────────────────
function useLcd(block: B) {
  g.addInclude('LiquidCrystal.h');
  // An lcd_setup block anywhere in the program decides the wiring.
  const setupBlock = block.workspace
    .getBlocksByType('lcd_setup', false)
    .find((b) => b.isEnabled());
  const pins = setupBlock
    ? (['RS', 'EN', 'D4', 'D5', 'D6', 'D7'] as const).map((f) => setupBlock.getFieldValue(f))
    : Object.values(DEFAULT_LCD_PINS);
  g.addGlobal('lcd', `LiquidCrystal lcd(${pins.join(', ')});`);
  g.addSetup('lcd', 'lcd.begin(16, 2);');
}
g.forBlock['lcd_setup'] = (block: B) => {
  useLcd(block);
  return '';
};
g.forBlock['lcd_print'] = (block: B) => {
  useLcd(block);
  return `lcd.print(${value(block, 'TEXT', Order.NONE, '""')});\n`;
};
g.forBlock['lcd_set_cursor'] = (block: B) => {
  useLcd(block);
  const col = value(block, 'COL', Order.NONE);
  const row = value(block, 'ROW', Order.NONE);
  return `lcd.setCursor(${col}, ${row});\n`;
};
g.forBlock['lcd_clear'] = (block: B) => {
  useLcd(block);
  return 'lcd.clear();\n';
};

// ── IR remote ──────────────────────────────────────────────────────────
function useIr(block: B) {
  const setupBlock = block.workspace.getBlocksByType('ir_setup', false).find((b) => b.isEnabled());
  const pin = setupBlock ? setupBlock.getFieldValue('PIN') : DEFAULT_IR_PIN;
  g.addInclude('IRremote.hpp');
  g.addGlobal(
    'ir',
    [
      'long irCode = -1;',
      'bool irFresh = false;',
      'unsigned long irAt = 0;',
      '',
      '// Checks the IR receiver for a new button press (key repeats are ignored).',
      'void irPoll() {',
      '  if (IrReceiver.decode()) {',
      '    if (!(IrReceiver.decodedIRData.flags & IRDATA_FLAGS_IS_REPEAT)) {',
      '      irCode = IrReceiver.decodedIRData.command;',
      '      irFresh = true;',
      '      irAt = millis();',
      '    }',
      '    IrReceiver.resume();',
      '  }',
      '  if (irFresh && millis() - irAt > 500) irFresh = false;',
      '}',
      '',
      'bool irAnyPressed() {',
      '  irPoll();',
      '  if (!irFresh) return false;',
      '  irFresh = false;',
      '  return true;',
      '}',
      '',
      'bool irPressed(long code) {',
      '  irPoll();',
      '  if (!irFresh || irCode != code) return false;',
      '  irFresh = false;',
      '  return true;',
      '}',
    ].join('\n'),
  );
  g.addSetup('ir', `IrReceiver.begin(${pin}, DISABLE_LED_FEEDBACK);`);
}
g.forBlock['ir_setup'] = (block: B) => {
  useIr(block);
  return '';
};
g.forBlock['ir_button'] = (block: B) => {
  useIr(block);
  return [`irPressed(${block.getFieldValue('CODE')})`, Order.POSTFIX];
};
g.forBlock['ir_button_21'] = g.forBlock['ir_button'];
g.forBlock['ir_code_pressed'] = (block: B) => {
  useIr(block);
  return [`irPressed(${value(block, 'CODE', Order.NONE)})`, Order.POSTFIX];
};
g.forBlock['ir_any'] = (block: B) => {
  useIr(block);
  return ['irAnyPressed()', Order.POSTFIX];
};
g.forBlock['ir_last_code'] = (block: B) => {
  useIr(block);
  return ['irCode', Order.ATOMIC];
};

// ── Sound ──────────────────────────────────────────────────────────────
g.forBlock['tone_play'] = (block: B) => {
  const pin = block.getFieldValue('PIN');
  const freq = value(block, 'FREQ', Order.NONE, '440');
  const duration = value(block, 'DURATION', Order.NONE, '500');
  // tone() returns immediately; wait so notes in a row play one after another.
  return `tone(${pin}, ${freq}, ${duration});\ndelay(${duration});\n`;
};

/** The two things "melody note" reads. They are set as each note of a melody starts. */
function melodyGlobals() {
  g.addGlobal('melodyNote', 'int melodyNote = 0;   // which note of the melody is playing: 1 is the first');
  g.addGlobal('melodyPitch', 'int melodyPitch = 0;  // how high that note is, in Hz');
}

/**
 * A tune as two lists kept in the program's own memory (PROGMEM, so they take none of
 * the little RAM an Arduino has), and a loop that plays them. The tempo is worked out
 * again for every note, so a knob wired to it speeds the tune up while it plays.
 */
g.forBlock['tone_melody'] = (block: B) => {
  const text = String(block.getFieldValue('NOTES') ?? '');
  const { notes } = parseMelody(text);
  if (notes.length === 0) return '';
  const pin = block.getFieldValue('PIN');
  const tempo = value(block, 'TEMPO', Order.NONE, '120');
  const body = block.getInput('DO') ? g.statementToCode(block, 'DO') : '';

  // The same tune twice is kept once.
  const key = notes.map((n) => `${n.hz}:${Math.round(n.beats * 100)}`).join(' ');
  const tunes = [...g.globals.keys()].filter((k) => k.startsWith('melody '));
  const n = (tunes.indexOf(`melody ${key}`) + 1 || tunes.length + 1);
  const said = text.trim().replace(/\s+/g, ' ');
  g.addGlobal(
    `melody ${key}`,
    `// Melody ${n}: ${said.length > 60 ? `${said.slice(0, 60)}…` : said}\n` +
      `const int melody${n}Pitches[] PROGMEM = {${notes.map((x) => x.hz).join(', ')}};  // each note's pitch in Hz; 0 is a rest\n` +
      `const int melody${n}Beats[] PROGMEM = {${notes.map((x) => Math.round(x.beats * 100)).join(', ')}};  // each note's length, in hundredths of a beat`,
  );
  melodyGlobals();
  const I = g.INDENT;
  return (
    'melodyNote = 0;\n' +
    `for (int melodyStep = 0; melodyStep < ${notes.length}; melodyStep++) {\n` +
    `${I}melodyPitch = pgm_read_word(&melody${n}Pitches[melodyStep]);\n` +
    `${I}long melodyMs = 600L * pgm_read_word(&melody${n}Beats[melodyStep]) / max(1L, (long)(${tempo}));\n` +
    `${I}if (melodyPitch > 0) {\n` +
    `${I}${I}melodyNote++;\n` +
    (body ? g.prefixLines(body, I) : '') +
    // A little quiet at the end of each note, so the same note twice is heard twice.
    `${I}${I}tone(${pin}, melodyPitch, melodyMs * 9 / 10);\n` +
    `${I}}\n` +
    `${I}delay(melodyMs);\n` +
    '}\n'
  );
};
g.forBlock['tone_melody_each'] = g.forBlock['tone_melody'];
g.forBlock['melody_note'] = (block: B) => {
  melodyGlobals();
  return [block.getFieldValue('WHAT') === 'PITCH' ? 'melodyPitch' : 'melodyNote', Order.ATOMIC];
};
g.forBlock['tone_stop'] = (block: B) => `noTone(${block.getFieldValue('PIN')});\n`;

// ── Serial ─────────────────────────────────────────────────────────────
g.forBlock['serial_print'] = (block: B) => {
  g.addSetup('serial', 'Serial.begin(9600);');
  return `Serial.println(${value(block, 'TEXT', Order.NONE, '""')});\n`;
};

/** Reads one line from the computer, if one has arrived, into serialMessage. */
function useSerialInput() {
  g.addSetup('serial', 'Serial.begin(9600);');
  g.addGlobal('serialMessage', 'String serialMessage = "";');
  g.addGlobal(
    'fn_serialReceived',
    'bool serialReceived() {\n' +
      '  if (Serial.available() == 0) return false;\n' +
      "  serialMessage = Serial.readStringUntil('\\n');\n" +
      '  serialMessage.trim();\n' +
      '  return true;\n' +
      '}',
  );
}
g.forBlock['serial_received'] = () => {
  useSerialInput();
  return ['serialReceived()', Order.POSTFIX];
};
g.forBlock['serial_message'] = () => {
  useSerialInput();
  return ['serialMessage', Order.ATOMIC];
};

// ── Logic ──────────────────────────────────────────────────────────────
g.forBlock['controls_if'] = (block: B) => {
  let n = 0;
  let code = '';
  do {
    const cond = value(block, 'IF' + n, Order.NONE, 'false');
    const branch = g.statementToCode(block, 'DO' + n);
    code += `${n > 0 ? ' else ' : ''}if (${cond}) {\n${branch}}`;
    n++;
  } while (block.getInput('IF' + n));
  if (block.getInput('ELSE')) code += ` else {\n${g.statementToCode(block, 'ELSE')}}`;
  return code + '\n';
};
g.forBlock['controls_ifelse'] = g.forBlock['controls_if'];

g.forBlock['logic_compare'] = (block: B) => {
  const ops: Record<string, string> = { EQ: '==', NEQ: '!=', LT: '<', LTE: '<=', GT: '>', GTE: '>=' };
  const op = block.getFieldValue('OP');
  const order = op === 'EQ' || op === 'NEQ' ? Order.EQUALITY : Order.RELATIONAL;
  return [`${value(block, 'A', order)} ${ops[op]} ${value(block, 'B', order)}`, order];
};
g.forBlock['logic_operation'] = (block: B) => {
  const and = block.getFieldValue('OP') === 'AND';
  const order = and ? Order.LOGICAL_AND : Order.LOGICAL_OR;
  const a = value(block, 'A', order, and ? 'true' : 'false');
  const b = value(block, 'B', order, and ? 'true' : 'false');
  return [`${a} ${and ? '&&' : '||'} ${b}`, order];
};
g.forBlock['logic_negate'] = (block: B) => [
  `!${value(block, 'BOOL', Order.UNARY, 'true')}`,
  Order.UNARY,
];
g.forBlock['logic_boolean'] = (block: B) => [
  block.getFieldValue('BOOL') === 'TRUE' ? 'true' : 'false',
  Order.ATOMIC,
];

// ── Loops ──────────────────────────────────────────────────────────────
g.forBlock['controls_repeat_ext'] = (block: B) => {
  const times = value(block, 'TIMES', Order.ASSIGNMENT, '0');
  const i = g.nameDB_!.getDistinctName('i', Blockly.Names.NameType.VARIABLE);
  const body = g.statementToCode(block, 'DO');
  return `for (long ${i} = 0; ${i} < ${times}; ${i}++) {\n${body}}\n`;
};
g.forBlock['controls_whileUntil'] = (block: B) => {
  const until = block.getFieldValue('MODE') === 'UNTIL';
  let cond = value(block, 'BOOL', until ? Order.UNARY : Order.NONE, 'false');
  if (until) cond = `!${cond}`;
  return `while (${cond}) {\n${g.statementToCode(block, 'DO')}}\n`;
};
g.forBlock['controls_for'] = (block: B) => {
  const v = g.getVariableName(block.getFieldValue('VAR'));
  const from = value(block, 'FROM', Order.ASSIGNMENT);
  const to = value(block, 'TO', Order.ASSIGNMENT);
  const by = value(block, 'BY', Order.ASSIGNMENT, '1');
  const body = g.statementToCode(block, 'DO');
  // With plain numbers the direction is known, so keep the code readable.
  const isNum = (x: string) => /^-?\d+(\.\d+)?$/.test(x);
  if (isNum(from) && isNum(to) && isNum(by)) {
    const up = Number(from) <= Number(to);
    const step = Math.abs(Number(by)) || 1;
    return (
      `for (${v} = ${from}; ${v} ${up ? '<=' : '>='} ${to}; ${v} ${up ? '+=' : '-='} ${step}) {\n${body}}\n`
    );
  }
  // Otherwise count up or down depending on which end is bigger, like Scratch.
  return (
    `for (${v} = ${from}; (${from} <= ${to}) ? ${v} <= ${to} : ${v} >= ${to}; ` +
    `${v} += (${from} <= ${to}) ? abs(${by}) : -abs(${by})) {\n${body}}\n`
  );
};
g.forBlock['controls_flow_statements'] = (block: B) =>
  block.getFieldValue('FLOW') === 'BREAK' ? 'break;\n' : 'continue;\n';

// ── Math ───────────────────────────────────────────────────────────────
g.forBlock['math_number'] = (block: B) => {
  const n = Number(block.getFieldValue('NUM'));
  return [String(n), n < 0 ? Order.UNARY : Order.ATOMIC];
};
g.forBlock['math_arithmetic'] = (block: B) => {
  const ops: Record<string, [string, number]> = {
    ADD: [' + ', Order.ADDITIVE],
    MINUS: [' - ', Order.ADDITIVE],
    MULTIPLY: [' * ', Order.MULTIPLICATIVE],
    DIVIDE: [' / ', Order.MULTIPLICATIVE],
    POWER: ['', Order.POSTFIX],
  };
  const op = block.getFieldValue('OP');
  const [symbol, order] = ops[op];
  if (op === 'POWER') {
    const a = value(block, 'A', Order.NONE);
    const b = value(block, 'B', Order.NONE);
    return [`(long)pow(${a}, ${b})`, Order.UNARY];
  }
  // Inner order is one tighter so a - (b - c) keeps its brackets.
  const a = value(block, 'A', order);
  const b = value(block, 'B', order - 0.5);
  return [`${a}${symbol}${b}`, order];
};
g.forBlock['math_random_int'] = (block: B) => {
  const from = value(block, 'FROM', Order.NONE);
  const to = value(block, 'TO', Order.ADDITIVE);
  return [`random(${from}, ${to} + 1)`, Order.POSTFIX];
};
g.forBlock['math_modulo'] = (block: B) => [
  `${value(block, 'DIVIDEND', Order.MULTIPLICATIVE)} % ${value(block, 'DIVISOR', Order.MULTIPLICATIVE - 0.5, '1')}`,
  Order.MULTIPLICATIVE,
];
g.forBlock['math_map'] = (block: B) => {
  const args = ['VALUE', 'FROM_LOW', 'FROM_HIGH', 'TO_LOW', 'TO_HIGH'].map((n) =>
    value(block, n, Order.NONE),
  );
  return [`map(${args.join(', ')})`, Order.POSTFIX];
};

// ── Text ───────────────────────────────────────────────────────────────
g.forBlock['text'] = (block: B) => [g.quote(block.getFieldValue('TEXT')), Order.ATOMIC];
g.forBlock['text_join'] = (block: B) => {
  const items: string[] = [];
  for (let i = 0; block.getInput('ADD' + i); i++) {
    items.push(`String(${value(block, 'ADD' + i, Order.NONE, '""')})`);
  }
  if (items.length === 0) return ['""', Order.ATOMIC];
  return [items.join(' + '), Order.ADDITIVE];
};

// ── Variables ──────────────────────────────────────────────────────────
g.forBlock['variables_get'] = (block: B) => [
  g.getVariableName(block.getFieldValue('VAR')),
  Order.ATOMIC,
];
g.forBlock['variables_set'] = (block: B) =>
  `${g.getVariableName(block.getFieldValue('VAR'))} = ${value(block, 'VALUE', Order.ASSIGNMENT)};\n`;
g.forBlock['math_change'] = (block: B) =>
  `${g.getVariableName(block.getFieldValue('VAR'))} += ${value(block, 'DELTA', Order.ASSIGNMENT)};\n`;
