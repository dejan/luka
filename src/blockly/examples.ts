/**
 * Starter projects, stored in Blockly's JSON serialization format.
 * Each one matches a classic starter-kit circuit.
 */

type BlockJson = {
  type: string;
  extraState?: object;
  fields?: Record<string, unknown>;
  inputs?: Record<string, { block?: BlockJson; shadow?: BlockJson }>;
  next?: { block: BlockJson };
  x?: number;
  y?: number;
};

/** Links statement blocks into a chain. */
function chain(...blocks: BlockJson[]): { block: BlockJson } | undefined {
  if (blocks.length === 0) return undefined;
  const [first, ...rest] = blocks;
  const next = chain(...rest);
  return { block: next ? { ...first, next } : first };
}

const n = (value: number) => ({ shadow: { type: 'math_number', fields: { NUM: value } } });
const t = (value: string) => ({ shadow: { type: 'text', fields: { TEXT: value } } });
const v = (id: string) => ({ block: { type: 'variables_get', fields: { VAR: { id } } } });

const program = (setup: BlockJson[], loop: BlockJson[]) => {
  const setupInput = chain(...setup);
  const loopInput = chain(...loop);
  return [
    { type: 'arduino_setup', x: 40, y: 40, ...(setupInput ? { inputs: { DO: setupInput } } : {}) },
    {
      type: 'arduino_loop',
      x: 40,
      y: 200 + setup.length * 56,
      ...(loopInput ? { inputs: { DO: loopInput } } : {}),
    },
  ];
};

const led = (pin: string, state: 'HIGH' | 'LOW'): BlockJson => ({
  type: 'led_set',
  fields: { PIN: pin, STATE: state },
});
const wait = (seconds: number): BlockJson => ({
  type: 'time_wait',
  inputs: { AMOUNT: n(seconds) },
  fields: { UNIT: 'S' },
});

/** count with i from → to by 5: set LED on pin 9 brightness i, wait 30 ms */
const fadeLoop = (from: number, to: number): BlockJson => ({
  type: 'controls_for',
  fields: { VAR: { id: 'var-i' } },
  inputs: {
    FROM: n(from),
    TO: n(to),
    BY: n(5),
    DO: chain(
      { type: 'led_brightness', fields: { PIN: '9' }, inputs: { VALUE: { ...n(0), ...v('var-i') } } },
      { type: 'time_wait', inputs: { AMOUNT: n(30) }, fields: { UNIT: 'MS' } },
    )!,
  },
});

export type Example = {
  id: string;
  name: string;
  description: string;
  workspace: object;
  /** LED colours by pin, where the usual ones (red, yellow, green… from the highest pin down) don't fit. */
  ledColors?: Record<number, 'red' | 'yellow' | 'green' | 'blue' | 'white'>;
};

const brightness = (pin: string, value: { block?: BlockJson; shadow?: BlockJson }): BlockJson => ({
  type: 'led_brightness',
  fields: { PIN: pin },
  inputs: { VALUE: { ...n(0), ...value } },
});
const random = (from: number, to: number) => ({ block: { type: 'math_random_int', inputs: { FROM: n(from), TO: n(to) } } });
/** RGB LED on pins 9, 10 and 11 set to a color from the list. */
const rgb = (color: string): BlockJson => ({
  type: 'rgb_set',
  fields: { R: '9', G: '10', B: '11' },
  inputs: { COLOR: { shadow: { type: 'pixels_color', fields: { COLOR: color } } } },
});
const waitMs = (ms: number): BlockJson => ({ type: 'time_wait', inputs: { AMOUNT: n(ms) }, fields: { UNIT: 'MS' } });
const cursor = (col: number, row: number): BlockJson => ({ type: 'lcd_set_cursor', inputs: { COL: n(col), ROW: n(row) } });
const lcdText = (text: string): BlockJson => ({ type: 'lcd_print', inputs: { TEXT: t(text) } });
/** "text" joined with a variable, as one piece of text. */
const joined = (text: string, varId: string) => ({
  ...t(''),
  block: {
    type: 'text_join',
    extraState: { itemCount: 2 },
    inputs: { ADD0: { block: { type: 'text', fields: { TEXT: text } } }, ADD1: v(varId) },
  },
});

/**
 * Jingle Bells on a little Christmas tree: the buzzer plays the chorus while red and blue
 * baubles flicker, the star follows the pitch and the green and white garland swap on
 * every note. Between rounds the lights chase and the star twinkles.
 */
const jingleBells = program(
  [
    { type: 'lcd_clear' },
    cursor(0, 0),
    lcdText('Merry Christmas!'),
    cursor(0, 1),
    lcdText('  * Ho ho ho *  '),
    brightness('9', n(100)),
    { type: 'variables_set', fields: { VAR: { id: 'var-jingles' } }, inputs: { VALUE: n(0) } },
  ],
  [
    { type: 'math_change', fields: { VAR: { id: 'var-jingles' } }, inputs: { DELTA: n(1) } },
    cursor(0, 1),
    { type: 'lcd_print', inputs: { TEXT: joined('  Jingle #', 'var-jingles') } },
    lcdText('      '),
    { type: 'serial_print', inputs: { TEXT: joined('Jingle bells! Round ', 'var-jingles') } },
    {
      type: 'tone_melody_each',
      fields: { NOTES: 'E E E2 | E E E2 | E G C D E4 | F F F3/2 F/2 | F E E E/2 E/2 | E D D E | D2 G2', PIN: '8' },
      inputs: {
        TEMPO: n(200),
        DO: chain(
          brightness('6', random(0, 100)),
          brightness('10', random(0, 100)),
          // The higher the note, the brighter the star.
          brightness('9', {
            block: {
              type: 'math_map',
              inputs: {
                VALUE: { ...n(0), block: { type: 'melody_note', fields: { WHAT: 'PITCH' } } },
                FROM_LOW: n(260),
                FROM_HIGH: n(400),
                TO_LOW: n(10),
                TO_HIGH: n(100),
              },
            },
          }),
          {
            type: 'controls_ifelse',
            inputs: {
              IF0: {
                block: {
                  type: 'logic_compare',
                  fields: { OP: 'EQ' },
                  inputs: {
                    A: {
                      ...n(0),
                      block: {
                        type: 'math_modulo',
                        inputs: { DIVIDEND: { ...n(0), block: { type: 'melody_note', fields: { WHAT: 'NUMBER' } } }, DIVISOR: n(2) },
                      },
                    },
                    B: n(0),
                  },
                },
              },
              DO0: chain(led('7', 'HIGH'), led('13', 'LOW'))!,
              ELSE: chain(led('7', 'LOW'), led('13', 'HIGH'))!,
            },
          },
        )!,
      },
    },
    cursor(0, 1),
    lcdText('  * Ho ho ho *  '),
    {
      type: 'controls_repeat_ext',
      inputs: {
        TIMES: n(10),
        DO: chain(
          brightness('9', random(10, 100)),
          led('7', 'HIGH'),
          led('13', 'LOW'),
          brightness('6', n(100)),
          brightness('10', n(0)),
          waitMs(200),
          brightness('9', random(10, 100)),
          led('7', 'LOW'),
          led('13', 'HIGH'),
          brightness('6', n(0)),
          brightness('10', n(100)),
          waitMs(200),
        )!,
      },
    },
    brightness('9', n(100)),
  ],
);

/**
 * The program on screen the first time the app starts: one LED, and a hello on the
 * Serial tab. It is also the first example.
 */
export const firstProject: Example = {
  id: 'hello-world',
  name: 'Hello World',
  description: 'Blink a hello on the LCD screen.',
  workspace: {
    blocks: {
      languageVersion: 0,
      // Only a forever block: the smallest program there is.
      blocks: [
        {
          type: 'arduino_loop',
          x: 40,
          y: 40,
          inputs: {
            // The greeting blinks: on for a second, off for half a second.
            DO: chain(
              { type: 'lcd_set_cursor', inputs: { COL: n(0), ROW: n(0) } },
              { type: 'lcd_print', inputs: { TEXT: t('Hello, world!') } },
              wait(1),
              { type: 'lcd_clear' },
              wait(0.5),
            )!,
          },
        },
      ],
    },
  },
};

export const examples: Example[] = [
  firstProject,
  {
    id: 'traffic',
    name: 'Traffic light',
    description: 'Red, yellow and green LEDs on pins 4, 3 and 2.',
    workspace: {
      blocks: {
        languageVersion: 0,
        blocks: program(
          [],
          [
            led('4', 'HIGH'), wait(3), led('4', 'LOW'),
            led('3', 'HIGH'), wait(1), led('3', 'LOW'),
            led('2', 'HIGH'), wait(3), led('2', 'LOW'),
          ],
        ),
      },
    },
  },
  {
    id: 'fade',
    name: 'Fade an LED',
    description: 'An LED on pin 9 slowly gets brighter, then dimmer, using the "count with i" loop.',
    workspace: {
      variables: [{ name: 'i', id: 'var-i' }],
      blocks: {
        languageVersion: 0,
        blocks: program(
          [],
          [fadeLoop(0, 100), fadeLoop(100, 0)],
        ),
      },
    },
  },
  {
    id: 'button',
    name: 'Button and LED',
    description: 'The LED on pin 13 lights up while the button on pin 2 is pressed.',
    workspace: {
      blocks: {
        languageVersion: 0,
        blocks: program(
          [],
          [
            {
              type: 'controls_if',
              extraState: { hasElse: true },
              inputs: {
                IF0: { block: { type: 'button_pressed', fields: { PIN: '2', WIRING: 'PULLDOWN' } } },
                DO0: chain(led('13', 'HIGH'))!,
                ELSE: chain(led('13', 'LOW'))!,
              },
            } as BlockJson,
          ],
        ),
      },
    },
  },
  {
    id: 'jingle-bells',
    name: 'Jingle Bells',
    description: 'A Christmas tree: the buzzer plays Jingle Bells while the lights dance to every note.',
    workspace: {
      blocks: { languageVersion: 0, blocks: jingleBells },
      variables: [{ name: 'jingles', id: 'var-jingles' }],
    },
    // Red and blue baubles, a yellow star, a green and a white garland.
    ledColors: { 6: 'red', 10: 'blue', 9: 'yellow', 7: 'green', 13: 'white' },
  },
  {
    id: 'lcd-counter',
    name: 'LCD counter',
    description: 'Say hello on the LCD and count the seconds.',
    workspace: {
      variables: [{ name: 'seconds', id: 'var-seconds' }],
      blocks: {
        languageVersion: 0,
        blocks: program(
          [
            { type: 'lcd_print', inputs: { TEXT: t('Hello, maker!') } },
          ],
          [
            { type: 'lcd_set_cursor', inputs: { COL: n(0), ROW: n(1) } },
            { type: 'lcd_print', inputs: { TEXT: { ...t(''), ...v('var-seconds') } } },
            wait(1),
            { type: 'math_change', fields: { VAR: { id: 'var-seconds' } }, inputs: { DELTA: n(1) } },
          ],
        ),
      },
    },
  },
  {
    id: 'remote-led',
    name: 'Remote control LED',
    description: '▲ turns the LED on pin 13 on, ▼ turns it off. IR receiver S pin on pin 11.',
    workspace: {
      blocks: {
        languageVersion: 0,
        blocks: program(
          [],
          [
            {
              type: 'controls_if',
              inputs: {
                IF0: { block: { type: 'ir_button', fields: { CODE: '24' } } },
                DO0: chain(led('13', 'HIGH'))!,
              },
            } as BlockJson,
            {
              type: 'controls_if',
              inputs: {
                IF0: { block: { type: 'ir_button', fields: { CODE: '82' } } },
                DO0: chain(led('13', 'LOW'))!,
              },
            } as BlockJson,
          ],
        ),
      },
    },
  },
  {
    id: 'led-stick',
    name: 'Color LEDs rainbow',
    description: 'An 8-LED color stick or ring on pin 6 fills up with random colors, one LED at a time.',
    workspace: {
      variables: [{ name: 'i', id: 'var-i' }],
      blocks: {
        languageVersion: 0,
        blocks: program(
          [{ type: 'pixels_brightness', fields: { PIN: '6' }, inputs: { VALUE: n(20) } }],
          [
            {
              type: 'controls_for',
              fields: { VAR: { id: 'var-i' } },
              inputs: {
                FROM: n(1),
                TO: n(8),
                BY: n(1),
                DO: chain(
                  {
                    type: 'pixels_set',
                    fields: { PIN: '6' },
                    inputs: {
                      INDEX: { ...n(1), ...v('var-i') },
                      COLOR: {
                        shadow: { type: 'pixels_color', fields: { COLOR: '0xFF0000' } },
                        block: {
                          type: 'pixels_rgb',
                          inputs: Object.fromEntries(
                            ['R', 'G', 'B'].map((c) => [c, { ...n(0), block: { type: 'math_random_int', inputs: { FROM: n(0), TO: n(255) } } }]),
                          ),
                        },
                      },
                    },
                  },
                  { type: 'time_wait', inputs: { AMOUNT: n(150) }, fields: { UNIT: 'MS' } },
                )!,
              },
            } as BlockJson,
            wait(1),
            { type: 'pixels_clear', fields: { PIN: '6' } },
            { type: 'time_wait', inputs: { AMOUNT: n(300) }, fields: { UNIT: 'MS' } },
          ],
        ),
      },
    },
  },
  {
    id: 'clever-fan',
    name: 'Clever fan',
    description: 'A fan that spins while your hand is near and stops when it is knocked over. A motor, a distance sensor, a tilt switch and an RGB LED.',
    workspace: {
      blocks: {
        languageVersion: 0,
        blocks: program(
          [],
          [
            {
              // Knocked over: stop, and show red. Something near: spin, and show green. Otherwise wait, in blue.
              type: 'controls_if',
              extraState: { elseIfCount: 1, hasElse: true },
              inputs: {
                IF0: { block: { type: 'tilt_tilted', fields: { PIN: '2', WIRING: 'PULLDOWN' } } },
                DO0: chain({ type: 'motor_stop' }, rgb('0xFF0000'))!,
                IF1: {
                  block: {
                    type: 'logic_compare',
                    fields: { OP: 'LT' },
                    inputs: { A: { ...n(0), block: { type: 'distance_read', fields: { TRIG: '7', ECHO: '12' } } }, B: n(20) },
                  },
                },
                DO1: chain({ type: 'motor_spin', fields: { DIR: 'FORWARD' }, inputs: { VALUE: n(100) } }, rgb('0x00FF00'))!,
                ELSE: chain({ type: 'motor_stop' }, rgb('0x0000FF'))!,
              },
            } as BlockJson,
            waitMs(100),
          ],
        ),
      },
    },
  },
  {
    id: 'remote-codes',
    name: "Find my remote's codes",
    description: 'Upload, open the Serial Monitor and press buttons on any remote to see their codes.',
    workspace: {
      blocks: {
        languageVersion: 0,
        blocks: program(
          [{ type: 'serial_print', inputs: { TEXT: t('Press a button on your remote...') } }],
          [
            {
              type: 'controls_if',
              inputs: {
                IF0: { block: { type: 'ir_any' } },
                DO0: chain({
                  type: 'serial_print',
                  inputs: {
                    TEXT: {
                      ...t(''),
                      block: {
                        type: 'text_join',
                        extraState: { itemCount: 2 },
                        inputs: {
                          ADD0: { block: { type: 'text', fields: { TEXT: 'Button code: ' } } },
                          ADD1: { block: { type: 'ir_last_code' } },
                        },
                      },
                    },
                  },
                })!,
              },
            } as BlockJson,
          ],
        ),
      },
    },
  },
];

export const defaultWorkspace = firstProject.workspace;
export const emptyWorkspace = { blocks: { languageVersion: 0, blocks: program([], []) } };

/**
 * Type "on" or "off" on the Serial tab to switch the LED on pin 13. Not in the examples
 * menu any more; the tests still use it to check messages from the computer.
 */
export const serialChatWorkspace = {
      blocks: {
        languageVersion: 0,
        blocks: program(
          [{ type: 'serial_print', inputs: { TEXT: t('Type on or off') } }],
          [
            {
              type: 'controls_if',
              inputs: {
                IF0: { block: { type: 'serial_received' } },
                DO0: chain(
                  {
                    type: 'controls_if',
                    inputs: {
                      IF0: {
                        block: {
                          type: 'logic_compare',
                          fields: { OP: 'EQ' },
                          inputs: {
                            A: { block: { type: 'serial_message' } },
                            B: { block: { type: 'text', fields: { TEXT: 'on' } } },
                          },
                        },
                      },
                      DO0: chain(led('13', 'HIGH'))!,
                    },
                  } as BlockJson,
                  {
                    type: 'controls_if',
                    inputs: {
                      IF0: {
                        block: {
                          type: 'logic_compare',
                          fields: { OP: 'EQ' },
                          inputs: {
                            A: { block: { type: 'serial_message' } },
                            B: { block: { type: 'text', fields: { TEXT: 'off' } } },
                          },
                        },
                      },
                      DO0: chain(led('13', 'LOW'))!,
                    },
                  } as BlockJson,
                  {
                    type: 'serial_print',
                    inputs: {
                      TEXT: {
                        ...t(''),
                        block: {
                          type: 'text_join',
                          extraState: { itemCount: 2 },
                          inputs: {
                            ADD0: { block: { type: 'text', fields: { TEXT: 'You said: ' } } },
                            ADD1: { block: { type: 'serial_message' } },
                          },
                        },
                      },
                    },
                  },
                )!,
              },
            } as BlockJson,
          ],
        ),
      },
    };

/** Turn the knob on A0 to move the servo on pin 9. Not in the examples menu any more; the tests use it. */
export const knobServoWorkspace = {
  blocks: {
    languageVersion: 0,
    blocks: program(
      [],
      [
        {
          type: 'servo_write',
          fields: { PIN: '9' },
          inputs: {
            ANGLE: {
              ...n(90),
              block: {
                type: 'math_map',
                inputs: {
                  VALUE: { ...n(0), block: { type: 'sensor_read', fields: { KIND: 'POT', PIN: 'A0' } } },
                  FROM_LOW: n(0),
                  FROM_HIGH: n(1023),
                  TO_LOW: n(0),
                  TO_HIGH: n(180),
                },
              },
            },
          },
        },
        { type: 'time_wait', inputs: { AMOUNT: n(15) }, fields: { UNIT: 'MS' } },
      ],
    ),
  },
};
