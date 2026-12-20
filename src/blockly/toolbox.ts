import { COLORS } from './blocks';

const num = (n: number) => ({ shadow: { type: 'math_number', fields: { NUM: n } } });
const color = (c: string) => ({ shadow: { type: 'pixels_color', fields: { COLOR: c } } });
const txt = (t: string) => ({ shadow: { type: 'text', fields: { TEXT: t } } });

const block = (type: string, inputs?: Record<string, unknown>, fields?: Record<string, unknown>) => ({
  kind: 'block',
  type,
  ...(inputs ? { inputs } : {}),
  ...(fields ? { fields } : {}),
});

export const toolbox = {
  kind: 'categoryToolbox',
  contents: [
    {
      kind: 'category',
      name: 'Start',
      colour: COLORS.program,
      contents: [block('arduino_setup'), block('arduino_loop')],
    },
    {
      kind: 'category',
      name: 'Lights',
      colour: COLORS.lights,
      contents: [
        block('led_set'),
        block('led_set', undefined, { STATE: 'LOW' }),
        block('led_brightness', { VALUE: num(50) }),
        block('rgb_set', { COLOR: color('0xFF0000') }),
      ],
    },
    {
      kind: 'category',
      name: 'Color LEDs',
      colour: COLORS.pixels,
      contents: [
        block('pixels_set', { INDEX: num(1), COLOR: color('0xFF0000') }),
        block('pixels_fill', { COLOR: color('0x0000FF') }),
        block('pixels_fill_range', { FROM: num(9), TO: num(16), COLOR: color('0x8000FF') }),
        block('pixels_clear'),
        block('pixels_brightness', { VALUE: num(20) }),
        block('pixels_color'),
        block('pixels_rgb', { R: num(255), G: num(128), B: num(0) }),
        block('pixels_setup'),
      ],
    },
    {
      kind: 'category',
      name: 'Wait',
      colour: COLORS.time,
      contents: [
        block('time_wait', { AMOUNT: num(1) }),
        block('time_wait', { AMOUNT: num(500) }, { UNIT: 'MS' }),
        block('time_millis'),
      ],
    },
    {
      kind: 'category',
      name: 'Buttons & Sensors',
      colour: COLORS.inputs,
      contents: [
        block('button_pressed'),
        block('tilt_tilted'),
        block('sensor_read'),
        block('sensor_read', undefined, { KIND: 'LIGHT' }),
        block('sensor_read', undefined, { KIND: 'TMP36' }),
        block('distance_read'),
      ],
    },
    {
      kind: 'category',
      name: 'Motors',
      colour: COLORS.motors,
      contents: [
        block('servo_write', { ANGLE: num(90) }),
        block('motor_spin', { VALUE: num(50) }),
        block('motor_spin', { VALUE: num(50) }, { DIR: 'BACKWARD' }),
        block('motor_stop'),
        block('motor_setup'),
      ],
    },
    {
      kind: 'category',
      name: 'LCD Screen',
      colour: COLORS.screen,
      contents: [
        block('lcd_print', { TEXT: txt('Hello!') }),
        block('lcd_set_cursor', { COL: num(0), ROW: num(1) }),
        block('lcd_clear'),
        block('lcd_setup'),
      ],
    },
    {
      kind: 'category',
      name: 'IR Remote',
      colour: COLORS.remote,
      contents: [
        block('ir_button'),
        block('ir_button', undefined, { CODE: '24' }),
        block('ir_any'),
        block('ir_last_code'),
        block('ir_code_pressed', { CODE: num(0) }),
        block('ir_button_21'),
        block('ir_setup'),
      ],
    },
    {
      kind: 'category',
      name: 'Sound',
      colour: COLORS.sound,
      contents: [
        block('tone_play', { FREQ: num(440), DURATION: num(500) }),
        block('tone_melody', { TEMPO: num(120) }),
        block('tone_melody_each', { TEMPO: num(120) }),
        block('melody_note'),
        block('tone_stop'),
      ],
    },
    {
      kind: 'category',
      name: 'Pins',
      colour: COLORS.pins,
      contents: [
        block('pin_digital_write'),
        block('pin_digital_read'),
        block('pin_analog_write', { VALUE: num(128) }),
        block('pin_analog_read'),
      ],
    },
    {
      kind: 'category',
      name: 'Loops',
      colour: COLORS.loops,
      contents: [
        block('controls_repeat_ext', { TIMES: num(10) }),
        block('controls_whileUntil'),
        block('controls_for', { FROM: num(1), TO: num(10), BY: num(1) }),
        block('controls_flow_statements'),
      ],
    },
    {
      kind: 'category',
      name: 'Logic',
      colour: COLORS.logic,
      contents: [
        block('controls_if'),
        block('controls_ifelse'),
        block('logic_compare', { A: num(0), B: num(0) }),
        block('logic_operation'),
        block('logic_negate'),
        block('logic_boolean'),
      ],
    },
    {
      kind: 'category',
      name: 'Math',
      colour: COLORS.math,
      contents: [
        block('math_number'),
        block('math_arithmetic', { A: num(1), B: num(1) }),
        block('math_random_int', { FROM: num(1), TO: num(6) }),
        block('math_modulo', { DIVIDEND: num(10), DIVISOR: num(3) }),
        block('math_map', {
          VALUE: num(512),
          FROM_LOW: num(0),
          FROM_HIGH: num(1023),
          TO_LOW: num(0),
          TO_HIGH: num(180),
        }),
      ],
    },
    {
      kind: 'category',
      name: 'Text',
      colour: COLORS.text,
      contents: [block('text'), block('text_join'), block('serial_print', { TEXT: txt('Hello!') }), block('serial_received'), block('serial_message')],
    },
    { kind: 'sep' },
    {
      kind: 'category',
      name: 'Variables',
      colour: COLORS.variables,
      custom: 'VARIABLE',
    },
  ],
};
