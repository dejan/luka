import * as Blockly from 'blockly/core';
import { loops } from 'blockly/blocks';
import { melodyWarning } from '@/lib/melody';

/**
 * Block colours, grouped the way the toolbox is grouped. All share one
 * lightness and chroma in OKLCH (0.6 / 0.11) and differ only in hue, so the
 * palette reads as one calm family instead of a box of crayons.
 */
export const COLORS = {
  program: '#CF8634',
  pins: '#5182C1',
  lights: '#B96462',
  /** Color LEDs (a stick or ring) are lights too. */
  pixels: '#B96462',
  time: '#8572BB',
  inputs: '#009589',
  motors: '#B56A42',
  screen: '#539156',
  remote: '#B16389',
  sound: '#9D6AA9',
  serial: '#727FA5',
  logic: '#138DB1',
  loops: '#B18D2A',
  math: '#6A8D43',
  text: '#2D9570',
  variables: '#B7684C',
} as const;

const DIGITAL_PINS: [string, string][] = Array.from({ length: 14 }, (_, i) => [
  String(i),
  String(i),
]);
const ANALOG_PINS: [string, string][] = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5'].map((p) => [p, p]);
const PWM_PINS: [string, string][] = ['3', '5', '6', '9', '10', '11'].map((p) => [p, p]);

/**
 * The 17-button "HX1838" mini remote sold with KY-022 receiver modules
 * (NEC protocol). Values are IRremote's decodedIRData.command.
 */
export const MINI_REMOTE_BUTTONS: [string, string][] = [
  ['OK', '28'], ['▲ up', '24'], ['▼ down', '82'], ['◀ left', '8'], ['▶ right', '90'],
  ['1', '69'], ['2', '70'], ['3', '71'], ['4', '68'], ['5', '64'], ['6', '67'],
  ['7', '7'], ['8', '21'], ['9', '9'], ['0', '25'], ['*', '22'], ['#', '13'],
];

/** The 21-button remote in many Uno starter kits (NEC protocol). */
export const KIT_REMOTE_BUTTONS: [string, string][] = [
  ['1', '12'], ['2', '24'], ['3', '94'], ['4', '8'], ['5', '28'], ['6', '90'],
  ['7', '66'], ['8', '82'], ['9', '74'], ['0', '22'],
  ['▶❙❙ play', '67'], ['⏮ back', '68'], ['⏭ forward', '64'],
  ['VOL+', '21'], ['VOL−', '7'], ['CH+', '71'], ['CH', '70'], ['CH−', '69'],
  ['EQ', '9'], ['100+', '25'], ['200+', '13'],
];

const pin = (name = 'PIN', options = DIGITAL_PINS) => ({
  type: 'field_dropdown',
  name,
  options,
});

/** The colours on the colour LEDs' colour block, as 0xRRGGBB. */
export const PIXEL_COLORS: [name: string, rgb: number][] = [
  ['red', 0xff0000],
  ['orange', 0xff6000],
  ['yellow', 0xffc000],
  ['green', 0x00ff00],
  ['cyan', 0x00ffff],
  ['blue', 0x0000ff],
  ['purple', 0x8000ff],
  ['pink', 0xff2080],
  ['white', 0xffffff],
  ['off', 0x000000],
];
const hex6 = (n: number) => n.toString(16).padStart(6, '0');
/** A round swatch for the colour dropdown, so kids pick by looking. "off" is drawn as an empty ring. */
const swatch = ([name, rgb]: [string, number]) => {
  const fill = rgb ? `%23${hex6(rgb)}` : 'none';
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='18' height='18'><circle cx='9' cy='9' r='7.5' fill='${fill}' stroke='%23ffffff' stroke-width='1.5'/>${rgb ? '' : "<path d='M4 14 14 4' stroke='%23ffffff' stroke-width='1.5'/>"}</svg>`;
  return [{ src: `data:image/svg+xml;utf8,${svg}`, width: 18, height: 18, alt: name }, `0x${hex6(rgb).toUpperCase()}`];
};

/** Default pin selection applied after JSON init (dropdowns default to the first option). */
const DEFAULT_PINS: Record<string, Record<string, string>> = {
  led_set: { PIN: '13' },
  pin_digital_write: { PIN: '13' },
  pin_digital_read: { PIN: '2' },
  button_pressed: { PIN: '2' },
  pin_analog_write: { PIN: '9' },
  tilt_tilted: { PIN: '2' },
  rgb_set: { R: '9', G: '10', B: '11' },
  distance_read: { TRIG: '7', ECHO: '12' },
  servo_write: { PIN: '9' },
  motor_setup: { EN: '5', IN1: '3', IN2: '4' },
  tone_play: { PIN: '8' },
  tone_stop: { PIN: '8' },
  tone_melody: { PIN: '8' },
  tone_melody_each: { PIN: '8' },
  lcd_setup: { RS: '12', EN: '11', D4: '5', D5: '4', D6: '3', D7: '2' },
  ir_setup: { PIN: '11' },
  pixels_setup: { PIN: '6' },
  pixels_set: { PIN: '6' },
  pixels_fill: { PIN: '6' },
  pixels_fill_range: { PIN: '6' },
  pixels_clear: { PIN: '6' },
  pixels_brightness: { PIN: '6' },
};

/** The tune's text. Spell-checking would underline every note. */
const melodyField = () => ({ type: 'field_input', name: 'NOTES', text: 'C E G C+2', spellcheck: false });
const MELODY_TOOLTIP =
  'Plays a tune on a piezo buzzer. Write the notes as letters: C D E F G A B, and R for a rest. ' +
  'A number after a note is how many beats it lasts (E2, C0.5). # and b make sharps and flats; ' +
  '+ and - move a note up or down an octave (C+). The tempo is in beats a minute.';

const definitions = [
  // ── Program structure ─────────────────────────────────────────────
  {
    type: 'arduino_setup',
    message0: 'when Arduino starts %1 %2',
    args0: [{ type: 'input_dummy' }, { type: 'input_statement', name: 'DO' }],
    colour: COLORS.program,
    tooltip: 'Everything in here runs once, when the Arduino turns on.',
  },
  {
    type: 'arduino_loop',
    message0: 'forever %1 %2',
    args0: [{ type: 'input_dummy' }, { type: 'input_statement', name: 'DO' }],
    colour: COLORS.program,
    tooltip: 'Everything in here repeats again and again, forever.',
  },

  // ── Lights ────────────────────────────────────────────────────────
  {
    type: 'led_set',
    message0: 'turn LED on pin %1 %2',
    args0: [
      pin(),
      { type: 'field_dropdown', name: 'STATE', options: [['ON', 'HIGH'], ['OFF', 'LOW']] },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.lights,
    tooltip: 'Turns an LED on or off. Pin 13 is the little LED on the board.',
  },
  {
    type: 'led_brightness',
    message0: 'set LED on pin %1 brightness %2 %%',
    args0: [pin('PIN', PWM_PINS), { type: 'input_value', name: 'VALUE', check: 'Number' }],
    inputsInline: true,
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.lights,
    tooltip: 'Sets how bright an LED is, from 0% (off) to 100% (full). Only pins with ~ work.',
  },
  {
    type: 'rgb_set',
    message0: 'RGB LED on pins R %1 G %2 B %3 set to %4',
    args0: [pin('R', PWM_PINS), pin('G', PWM_PINS), pin('B', PWM_PINS), { type: 'input_value', name: 'COLOR', check: ['Colour', 'Number'] }],
    inputsInline: true,
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.lights,
    tooltip: 'Lights an RGB LED in a color. It is three LEDs in one, red, green and blue, each on its own pin with a ~. "off" turns it off.',
  },

  // ── Pins ──────────────────────────────────────────────────────────
  {
    type: 'pin_digital_write',
    message0: 'set digital pin %1 to %2',
    args0: [
      pin(),
      { type: 'field_dropdown', name: 'STATE', options: [['HIGH', 'HIGH'], ['LOW', 'LOW']] },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.pins,
    tooltip: 'Sets a pin to HIGH (5 volts) or LOW (0 volts).',
  },
  {
    type: 'pin_digital_read',
    message0: 'digital pin %1 is HIGH',
    args0: [pin()],
    output: 'Boolean',
    colour: COLORS.pins,
    tooltip: 'True when the pin reads HIGH (5 volts).',
  },
  {
    type: 'pin_analog_write',
    message0: 'set PWM pin %1 to %2',
    args0: [pin('PIN', PWM_PINS), { type: 'input_value', name: 'VALUE', check: 'Number' }],
    inputsInline: true,
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.pins,
    tooltip: 'Sends a value from 0 to 255 to a PWM pin (the ones marked ~).',
  },
  {
    type: 'pin_analog_read',
    message0: 'read analog pin %1',
    args0: [pin('PIN', ANALOG_PINS)],
    output: 'Number',
    colour: COLORS.pins,
    tooltip: 'Reads a number from 0 to 1023 from an analog pin (A0 to A5).',
  },

  // ── Inputs ────────────────────────────────────────────────────────
  {
    type: 'button_pressed',
    message0: 'button on pin %1 is pressed %2',
    args0: [
      pin(),
      {
        type: 'field_dropdown',
        name: 'WIRING',
        options: [
          ['(wired to 5V)', 'PULLDOWN'],
          ['(wired to GND)', 'PULLUP'],
        ],
      },
    ],
    output: 'Boolean',
    colour: COLORS.inputs,
    tooltip:
      'True while the button is held down. Kit projects wire buttons to 5V with a 10k resistor to GND.',
  },
  {
    type: 'sensor_read',
    message0: 'read %1 on pin %2',
    args0: [
      {
        type: 'field_dropdown',
        name: 'KIND',
        options: [
          ['knob (potentiometer)', 'POT'],
          ['light sensor', 'LIGHT'],
          ['temperature °C (TMP36)', 'TMP36'],
        ],
      },
      pin('PIN', ANALOG_PINS),
    ],
    output: 'Number',
    colour: COLORS.inputs,
    tooltip: 'Reads a sensor. Knob and light give 0 to 1023, temperature gives degrees Celsius.',
  },

  {
    type: 'tilt_tilted',
    message0: 'tilt switch on pin %1 is tilted %2',
    args0: [
      pin(),
      {
        type: 'field_dropdown',
        name: 'WIRING',
        options: [
          ['(wired to 5V)', 'PULLDOWN'],
          ['(wired to GND)', 'PULLUP'],
        ],
      },
    ],
    output: 'Boolean',
    colour: COLORS.inputs,
    tooltip: 'True while the tilt switch is tipped over or shaken, false while it stands upright. It is wired like a button.',
  },
  {
    type: 'distance_read',
    message0: 'distance in cm (Trig pin %1 Echo pin %2)',
    args0: [pin('TRIG'), pin('ECHO')],
    output: 'Number',
    colour: COLORS.inputs,
    tooltip: 'How far away the nearest thing in front of an ultrasonic distance sensor (HC-SR04) is, in centimetres, from 2 to 400. 0 means nothing is in range.',
  },

  // ── Time ──────────────────────────────────────────────────────────
  {
    type: 'time_wait',
    message0: 'wait %1 %2',
    args0: [
      { type: 'input_value', name: 'AMOUNT', check: 'Number' },
      {
        type: 'field_dropdown',
        name: 'UNIT',
        options: [
          ['seconds', 'S'],
          ['milliseconds', 'MS'],
        ],
      },
    ],
    inputsInline: true,
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.time,
    tooltip: 'Pauses the program. 1 second = 1000 milliseconds.',
  },
  {
    type: 'time_millis',
    message0: 'milliseconds since start',
    output: 'Number',
    colour: COLORS.time,
    tooltip: 'How many milliseconds have passed since the Arduino started.',
  },

  // ── Motors ────────────────────────────────────────────────────────
  {
    type: 'servo_write',
    message0: 'turn servo on pin %1 to angle %2 °',
    args0: [pin(), { type: 'input_value', name: 'ANGLE', check: 'Number' }],
    inputsInline: true,
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.motors,
    tooltip: 'Moves a servo motor to an angle from 0 to 180 degrees.',
  },
  {
    type: 'motor_spin',
    message0: 'spin motor %1 at speed %2 %%',
    args0: [
      { type: 'field_dropdown', name: 'DIR', options: [['forward', 'FORWARD'], ['backward', 'BACKWARD']] },
      { type: 'input_value', name: 'VALUE', check: 'Number' },
    ],
    inputsInline: true,
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.motors,
    tooltip: 'Spins a motor that is wired through a motor driver, from 0% (stopped) to 100% (full speed). It keeps spinning until another block changes it.',
  },
  {
    type: 'motor_stop',
    message0: 'stop motor',
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.motors,
    tooltip: 'Stops the motor.',
  },
  {
    type: 'motor_setup',
    message0: 'motor driver pins EN %1 IN1 %2 IN2 %3',
    args0: [pin('EN', PWM_PINS), pin('IN1'), pin('IN2')],
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.motors,
    tooltip: 'Optional: tells Arduino how the motor driver is wired. EN sets the speed and needs a pin with ~; IN1 and IN2 set the direction. Without it, pins 5, 3 and 4 are used.',
  },

  // ── Color LEDs (WS2812 stick or ring) ─────────────────────────────────────────────────────
  {
    type: 'pixels_setup',
    message0: 'color LEDs on pin %1 : %2 LEDs in all',
    args0: [pin(), { type: 'field_number', name: 'COUNT', value: 8, min: 1, max: 300, precision: 1 }],
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.pixels,
    tooltip:
      'Optional: how many color LEDs are chained on the pin, counting every stick, ring and strip (two rings: 16). Without it, 8 (one stick or ring).',
  },
  {
    type: 'pixels_set',
    message0: 'color LEDs on pin %1 set LED %2 to %3',
    args0: [pin(), { type: 'input_value', name: 'INDEX', check: 'Number' }, { type: 'input_value', name: 'COLOR', check: ['Colour', 'Number'] }],
    inputsInline: true,
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.pixels,
    tooltip: 'Lights one color LED (WS2812, NeoPixel) in a color. The LEDs are numbered from 1, along the chain if there are several sticks, rings or strips.',
  },
  {
    type: 'pixels_fill',
    message0: 'color LEDs on pin %1 set all to %2',
    args0: [pin(), { type: 'input_value', name: 'COLOR', check: ['Colour', 'Number'] }],
    inputsInline: true,
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.pixels,
    tooltip: 'Lights all the color LEDs on the pin in the same color.',
  },
  {
    type: 'pixels_fill_range',
    message0: 'color LEDs on pin %1 set LEDs %2 through %3 to %4',
    args0: [
      pin(),
      { type: 'input_value', name: 'FROM', check: 'Number' },
      { type: 'input_value', name: 'TO', check: 'Number' },
      { type: 'input_value', name: 'COLOR', check: ['Colour', 'Number'] },
    ],
    inputsInline: true,
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.pixels,
    tooltip: 'Lights a run of color LEDs in one color, counted from 1 along the chain: 9 to 16 is the second ring or stick.',
  },
  {
    type: 'pixels_clear',
    message0: 'color LEDs on pin %1 all off',
    args0: [pin()],
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.pixels,
    tooltip: 'Turns all the color LEDs on the pin off.',
  },
  {
    type: 'pixels_brightness',
    message0: 'color LEDs on pin %1 brightness %2 %%',
    args0: [pin(), { type: 'input_value', name: 'VALUE', check: 'Number' }],
    inputsInline: true,
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.pixels,
    tooltip: 'How bright the color LEDs are, from 0 to 100 %. These LEDs are very bright: 20 % is plenty indoors.',
  },
  {
    type: 'pixels_color',
    message0: '%1',
    args0: [{ type: 'field_dropdown', name: 'COLOR', options: PIXEL_COLORS.map(swatch) }],
    output: 'Colour',
    colour: COLORS.pixels,
    tooltip: 'A color for the color LEDs.',
  },
  {
    type: 'pixels_rgb',
    message0: 'color red %1 green %2 blue %3',
    args0: [
      { type: 'input_value', name: 'R', check: 'Number' },
      { type: 'input_value', name: 'G', check: 'Number' },
      { type: 'input_value', name: 'B', check: 'Number' },
    ],
    inputsInline: true,
    output: 'Colour',
    colour: COLORS.pixels,
    tooltip: 'Mixes a color from red, green and blue light, each from 0 (none) to 255 (full).',
  },

  // ── LCD screen ────────────────────────────────────────────────────
  {
    type: 'lcd_setup',
    // Two rows, so the block stays narrow in the sidebar.
    message0: 'LCD screen pins RS %1 E %2 %3',
    args0: [pin('RS'), pin('EN'), { type: 'input_end_row' }],
    message1: 'D4 %1 D5 %2 D6 %3 D7 %4',
    args1: [pin('D4'), pin('D5'), pin('D6'), pin('D7')],
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.screen,
    tooltip:
      'Optional: tells Arduino how the 16x2 LCD is wired. Without it, the starter kit wiring (12, 11, 5, 4, 3, 2) is used.',
  },
  {
    type: 'lcd_print',
    message0: 'LCD write %1',
    args0: [{ type: 'input_value', name: 'TEXT' }],
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.screen,
    tooltip: 'Writes text or a number on the LCD screen where the cursor is.',
  },
  {
    type: 'lcd_set_cursor',
    message0: 'LCD go to column %1 row %2',
    args0: [
      { type: 'input_value', name: 'COL', check: 'Number' },
      { type: 'input_value', name: 'ROW', check: 'Number' },
    ],
    inputsInline: true,
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.screen,
    tooltip: 'Moves the cursor. Columns go from 0 to 15, rows are 0 (top) and 1 (bottom).',
  },
  {
    type: 'lcd_clear',
    message0: 'LCD clear',
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.screen,
    tooltip: 'Wipes everything off the LCD screen.',
  },

  // ── IR remote ─────────────────────────────────────────────────────
  {
    type: 'ir_setup',
    message0: 'IR receiver on pin %1',
    args0: [pin()],
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.remote,
    tooltip: 'Optional: tells Arduino which pin the IR receiver signal (S) is on. Without it, pin 11 is used.',
  },
  {
    type: 'ir_button',
    message0: 'remote button %1 pressed',
    args0: [{ type: 'field_dropdown', name: 'CODE', options: MINI_REMOTE_BUTTONS }],
    output: 'Boolean',
    colour: COLORS.remote,
    tooltip: 'True once each time this button is pressed on the small 17-button remote (1–9, *, 0, #, arrows, OK).',
  },
  {
    type: 'ir_button_21',
    message0: '21-button remote %1 pressed',
    args0: [{ type: 'field_dropdown', name: 'CODE', options: KIT_REMOTE_BUTTONS }],
    output: 'Boolean',
    colour: COLORS.remote,
    tooltip: 'True once each time this button is pressed on the 21-button kit remote (with VOL and CH buttons).',
  },
  {
    type: 'ir_code_pressed',
    message0: 'remote button with code %1 pressed',
    args0: [{ type: 'input_value', name: 'CODE', check: 'Number' }],
    inputsInline: true,
    output: 'Boolean',
    colour: COLORS.remote,
    tooltip: 'For any remote: true once each time the button with this code is pressed. Use "find my remote\'s codes" to learn the codes.',
  },
  {
    type: 'ir_any',
    message0: 'any remote button pressed',
    output: 'Boolean',
    colour: COLORS.remote,
    tooltip: 'True once each time any remote button is pressed. Then "last remote code" tells you which one.',
  },
  {
    type: 'ir_last_code',
    message0: 'last remote code',
    output: 'Number',
    colour: COLORS.remote,
    tooltip: 'The code of the last remote button that was pressed.',
  },

  // ── Sound ─────────────────────────────────────────────────────────
  {
    type: 'tone_play',
    message0: 'play note %1 Hz on pin %2 for %3 ms',
    args0: [
      { type: 'input_value', name: 'FREQ', check: 'Number' },
      pin(),
      { type: 'input_value', name: 'DURATION', check: 'Number' },
    ],
    inputsInline: true,
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.sound,
    tooltip: 'Plays a sound on a piezo buzzer. 440 Hz is the note A.',
  },
  // A whole tune written as text (see src/lib/melody.ts). Two blocks, the same but for the
  // slot: with it, the blocks inside run at the start of every note, so lights can follow.
  {
    type: 'tone_melody',
    message0: 'play melody %1 on pin %2 at tempo %3',
    args0: [melodyField(), pin(), { type: 'input_value', name: 'TEMPO', check: 'Number' }],
    inputsInline: true,
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.sound,
    tooltip: MELODY_TOOLTIP,
    extensions: ['melody_check'],
  },
  {
    type: 'tone_melody_each',
    message0: 'play melody %1 on pin %2 at tempo %3',
    args0: [melodyField(), pin(), { type: 'input_value', name: 'TEMPO', check: 'Number' }],
    message1: 'on each note %1',
    args1: [{ type: 'input_statement', name: 'DO' }],
    inputsInline: true,
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.sound,
    tooltip: `${MELODY_TOOLTIP} The blocks inside run as each note starts.`,
    extensions: ['melody_check'],
  },
  {
    type: 'melody_note',
    message0: 'melody note %1',
    args0: [
      {
        type: 'field_dropdown',
        name: 'WHAT',
        options: [
          ['number', 'NUMBER'],
          ['pitch (Hz)', 'PITCH'],
        ],
      },
    ],
    output: 'Number',
    colour: COLORS.sound,
    tooltip: 'About the note a melody is playing: which note it is (1 for the first), or how high it is. Use it inside "on each note".',
  },
  {
    type: 'tone_stop',
    message0: 'stop sound on pin %1',
    args0: [pin()],
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.sound,
    tooltip: 'Stops the sound on a piezo buzzer.',
  },

  // ── Serial ────────────────────────────────────────────────────────
  {
    type: 'serial_print',
    message0: 'send to computer %1',
    args0: [{ type: 'input_value', name: 'TEXT' }],
    previousStatement: null,
    nextStatement: null,
    colour: COLORS.serial,
    tooltip: 'Sends a line to the Serial Monitor so you can read it on the computer.',
  },
  {
    type: 'serial_received',
    message0: 'message from computer arrived',
    output: 'Boolean',
    colour: COLORS.serial,
    tooltip: 'True once each time a message arrives from the computer (typed in the message box). Then "message from computer" is its text.',
  },
  {
    type: 'serial_message',
    message0: 'message from computer',
    output: 'String',
    colour: COLORS.serial,
    tooltip: 'The last message that arrived from the computer.',
  },

  // ── Math helpers ──────────────────────────────────────────────────
  {
    type: 'math_map',
    message0: 'map %1 from %2 – %3 to %4 – %5',
    args0: [
      { type: 'input_value', name: 'VALUE', check: 'Number' },
      { type: 'input_value', name: 'FROM_LOW', check: 'Number' },
      { type: 'input_value', name: 'FROM_HIGH', check: 'Number' },
      { type: 'input_value', name: 'TO_LOW', check: 'Number' },
      { type: 'input_value', name: 'TO_HIGH', check: 'Number' },
    ],
    inputsInline: true,
    output: 'Number',
    colour: COLORS.math,
    tooltip: 'Changes a number from one range to another, like 0–1023 to 0–180.',
  },
];

let registered = false;

export function registerBlocks() {
  if (registered) return;
  registered = true;
  // A melody block says so on itself when part of its text isn't notes.
  Blockly.Extensions.register('melody_check', function (this: Blockly.Block) {
    this.setOnChange(() => {
      if (this.isInFlyout) return;
      this.setWarningText(melodyWarning(String(this.getFieldValue('NOTES') ?? '')));
    });
  });
  Blockly.common.defineBlocksWithJsonArray(definitions);
  // "break out of loop" works in "on each note": it stops the melody there.
  loops.loopTypes.add('tone_melody_each');

  // Give pin dropdowns kit-friendly defaults instead of pin 0.
  for (const [type, defaults] of Object.entries(DEFAULT_PINS)) {
    const block = Blockly.Blocks[type];
    const originalInit = block.init as (this: Blockly.Block) => void;
    block.init = function (this: Blockly.Block) {
      originalInit.call(this);
      for (const [field, value] of Object.entries(defaults)) this.setFieldValue(value, field);
    };
  }

  // The two program blocks are hats: nothing can attach above them.
  for (const type of ['arduino_setup', 'arduino_loop']) {
    const block = Blockly.Blocks[type];
    const originalInit = block.init as (this: Blockly.Block) => void;
    block.init = function (this: Blockly.Block) {
      originalInit.call(this);
      this.hat = 'cap';
    };
  }
}

