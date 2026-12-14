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

export type Example = { id: string; name: string; description: string; workspace: object };

export const examples: Example[] = [
  {
    // What a first start opens: one LED, and a hello on the Serial tab.
    id: 'hello-world',
    name: 'Hello World',
    description: 'Say hello on the Serial tab and blink one LED on pin 13.',
    workspace: {
      blocks: {
        languageVersion: 0,
        blocks: program(
          [{ type: 'serial_print', inputs: { TEXT: t('Hello, world!') } }],
          [led('13', 'HIGH'), wait(1), led('13', 'LOW'), wait(1)],
        ),
      },
    },
  },
  {
    id: 'blink',
    name: 'Blink',
    description: 'Make the LED on the board blink on and off.',
    workspace: {
      blocks: {
        languageVersion: 0,
        blocks: program([], [led('13', 'HIGH'), wait(1), led('13', 'LOW'), wait(1)]),
      },
    },
  },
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
    id: 'servo-knob',
    name: 'Knob turns servo',
    description: 'Turn the knob on A0 to move the servo on pin 9.',
    workspace: {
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
    },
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
    id: 'serial-led',
    name: 'Talk to the Arduino',
    description: 'Type "on" or "off" in the message box to switch the LED on pin 13.',
    workspace: {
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

/** The program on screen the first time the app starts. */
export const firstProject = examples[0];
export const defaultWorkspace = firstProject.workspace;
export const emptyWorkspace = { blocks: { languageVersion: 0, blocks: program([], []) } };
