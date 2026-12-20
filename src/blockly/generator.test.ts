import { describe, expect, test } from 'bun:test';
import { Blockly, arduinoGenerator, examples, firstProject } from './index';
import { knobServoWorkspace, serialChatWorkspace } from './examples';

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

function sketchFor(json: object) {
  const ws = new Blockly.Workspace();
  Blockly.serialization.workspaces.load(json, ws);
  const code = arduinoGenerator.generateSketch(ws);
  ws.dispose();
  return code;
}

describe('arduino generator', () => {
  for (const example of examples) {
    test(`example "${example.name}" generates a sketch`, () => {
      const code = sketchFor(example.workspace);
      expect(code).toContain('void setup() {');
      expect(code).toContain('void loop() {');
      expect(code).not.toContain('undefined');
    });
  }

  test('hello world: the first start blinks a hello on the LCD', () => {
    expect(firstProject.name).toBe('Hello World');
    const code = sketchFor(firstProject.workspace);
    expect(code).toContain('lcd.print("Hello, world!");');
    expect(code).toContain('lcd.clear();');
    expect(code).not.toContain('Serial');
  });

  test('jingle bells: the tune plays and the lights follow each note', () => {
    const code = sketchFor(examples.find((e) => e.id === 'jingle-bells')!.workspace);
    expect(code).toContain('lcd.print("Merry Christmas!");');
    expect(code).toContain('Serial.println(String("Jingle bells! Round ") + String(jingles));');
    expect(code).toContain('const int melody1Pitches[] PROGMEM = {330, 330, 330, 330, 330, 330, 330, 392, 262, 294, 330,');
    expect(code).toContain('tone(8, melodyPitch,');
    expect(code).toContain('map(melodyPitch, 260, 400, 10, 100)');
    expect(code).toContain('if (melodyNote % 2 == 0) {');
    expect(code).toContain('delay(200);');
  });

  test('the examples menu: Hello World first, Jingle Bells fifth', () => {
    expect(examples[0]).toBe(firstProject);
    expect(examples[4].id).toBe('jingle-bells');
  });

  test('blink', () => {
    const code = sketchFor(blinkWorkspace);
    expect(code).toContain('pinMode(13, OUTPUT);');
    expect(code).toContain('digitalWrite(13, HIGH);');
    expect(code).toContain('delay(1000);');
  });

  test('servo + map', () => {
    const code = sketchFor(knobServoWorkspace);
    expect(code).toContain('#include <Servo.h>');
    expect(code).toContain('Servo servo_9;');
    expect(code).toContain('servo_9.attach(9);');
    expect(code).toContain('servo_9.write(constrain(map(analogRead(A0), 0, 1023, 0, 180), 0, 180));');
  });

  test('lcd uses kit wiring by default and declares variables', () => {
    const code = sketchFor(examples.find((e) => e.id === 'lcd-counter')!.workspace);
    expect(code).toContain('#include <LiquidCrystal.h>');
    expect(code).toContain('LiquidCrystal lcd(12, 11, 5, 4, 3, 2);');
    expect(code).toContain('lcd.begin(16, 2);');
    expect(code).toContain('long seconds = 0;');
    expect(code).toContain('seconds += 1;');
  });

  test('blocks outside start/forever are ignored', () => {
    const code = sketchFor({
      blocks: { languageVersion: 0, blocks: [{ type: 'led_set', fields: { PIN: '5', STATE: 'HIGH' } }] },
    });
    expect(code).not.toContain('digitalWrite');
  });

  test('arithmetic keeps brackets where needed', () => {
    const code = sketchFor({
      variables: [{ name: 'x', id: 'x' }],
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'arduino_setup',
            inputs: {
              DO: {
                block: {
                  type: 'variables_set',
                  fields: { VAR: { id: 'x' } },
                  inputs: {
                    VALUE: {
                      block: {
                        type: 'math_arithmetic',
                        fields: { OP: 'MINUS' },
                        inputs: {
                          A: { block: { type: 'math_number', fields: { NUM: 10 } } },
                          B: {
                            block: {
                              type: 'math_arithmetic',
                              fields: { OP: 'MINUS' },
                              inputs: {
                                A: { block: { type: 'math_number', fields: { NUM: 3 } } },
                                B: { block: { type: 'math_number', fields: { NUM: 2 } } },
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
          },
        ],
      },
    });
    expect(code).toContain('x = 10 - (3 - 2);');
  });
});

test('every toolbox block generates code', async () => {
  const { kitchenSink } = await import('../../scripts/sketches');
  const code = kitchenSink();
  expect(code).not.toContain('undefined');
  expect(code).toContain('break;');
  expect(code).toContain('lcd.clear();');
  expect(code).toContain('noTone(8);');
});

test('IR remote blocks', async () => {
  const { kitchenSink } = await import('../../scripts/sketches');
  const code = kitchenSink('tone');
  expect(code).toContain('#include <IRremote.hpp>');
  expect(code).toContain('IrReceiver.begin(11, DISABLE_LED_FEEDBACK);');
  expect(code).toContain('irPressed(28)'); // OK on the mini remote
  expect(code).toContain('irPressed(12)'); // 1 on the 21-button remote
  expect(code).toContain('irAnyPressed()');
  expect(code).not.toContain('tone(');
  const example = sketchFor(examples.find((e) => e.id === 'remote-codes')!.workspace);
  expect(example).toContain('Serial.println(String("Button code: ") + String(irCode));');
});

test('remote control LED uses the mini remote arrows', () => {
  const code = sketchFor(examples.find((e) => e.id === 'remote-led')!.workspace);
  expect(code).toContain('if (irPressed(24)) {');
  expect(code).toContain('if (irPressed(82)) {');
});

test('fade example drives brightness from the loop variable', () => {
  const code = sketchFor(examples.find((e) => e.id === 'fade')!.workspace);
  expect(code).toContain('long i = 0;');
  expect(code).toContain('for (i = 0; i <= 100; i += 5) {');
  expect(code).toContain('for (i = 100; i >= 0; i -= 5) {');
  expect(code).toContain('analogWrite(9, map(constrain(i, 0, 100), 0, 100, 0, 255));');
});

test('messages from the computer', () => {
  const code = sketchFor(serialChatWorkspace);
  expect(code).toContain('Serial.begin(9600);');
  expect(code).toContain('String serialMessage = "";');
  expect(code).toContain("serialMessage = Serial.readStringUntil('\\n');");
  expect(code).toContain('if (serialReceived()) {');
  expect(code).toContain('if (serialMessage == "on") {');
  expect(code).toContain('Serial.println(String("You said: ") + String(serialMessage));');
});

describe('play melody', () => {
  const program = (...blocks: object[]) => {
    const chain = (list: object[]): object | undefined =>
      list.length === 0 ? undefined : { ...list[0], ...(list.length > 1 ? { next: { block: chain(list.slice(1)) } } : {}) };
    return {
      blocks: {
        languageVersion: 0,
        blocks: [{ type: 'arduino_loop', x: 0, y: 0, inputs: { DO: { block: chain(blocks) } } }],
      },
    };
  };
  const num = (n: number) => ({ block: { type: 'math_number', fields: { NUM: n } } });
  const melody = (notes: string, extra: object = {}) => ({ type: 'tone_melody', fields: { NOTES: notes, PIN: '8' }, inputs: { TEMPO: num(120) }, ...extra });

  test('a tune becomes two lists and a loop that plays them', () => {
    const code = sketchFor(program(melody('E E E2 E G C D E4')));
    expect(code).toContain(
      '// Melody 1: E E E2 E G C D E4\n' +
        "const int melody1Pitches[] PROGMEM = {330, 330, 330, 330, 392, 262, 294, 330};  // each note's pitch in Hz; 0 is a rest\n" +
        "const int melody1Beats[] PROGMEM = {100, 100, 200, 100, 100, 100, 100, 400};  // each note's length, in hundredths of a beat\n",
    );
    expect(code).toContain('int melodyNote = 0;');
    expect(code).toContain('int melodyPitch = 0;');
    expect(code).toContain(
      '  melodyNote = 0;\n' +
        '  for (int melodyStep = 0; melodyStep < 8; melodyStep++) {\n' +
        '    melodyPitch = pgm_read_word(&melody1Pitches[melodyStep]);\n' +
        '    long melodyMs = 600L * pgm_read_word(&melody1Beats[melodyStep]) / max(1L, (long)(120));\n' +
        '    if (melodyPitch > 0) {\n' +
        '      melodyNote++;\n' +
        '      tone(8, melodyPitch, melodyMs * 9 / 10);\n' +
        '    }\n' +
        '    delay(melodyMs);\n' +
        '  }\n',
    );
  });

  test('rests, octaves and fractions, on another pin with a tempo that is worked out', () => {
    const code = sketchFor(
      program({
        type: 'tone_melody',
        fields: { NOTES: 'C R/2 G- F#+1.5', PIN: '3' },
        inputs: { TEMPO: { block: { type: 'math_arithmetic', fields: { OP: 'ADD' }, inputs: { A: num(60), B: num(30) } } } },
      }),
    );
    expect(code).toContain('melody1Pitches[] PROGMEM = {262, 0, 196, 740};');
    expect(code).toContain('melody1Beats[] PROGMEM = {100, 50, 100, 150};');
    expect(code).toContain('max(1L, (long)(60 + 30));');
    expect(code).toContain('tone(3, melodyPitch, melodyMs * 9 / 10);');
  });

  test('the blocks in "on each note" run as each note starts, and can read the note', () => {
    const code = sketchFor(
      program({
        type: 'tone_melody_each',
        fields: { NOTES: 'C D', PIN: '8' },
        inputs: {
          TEMPO: num(90),
          DO: {
            block: {
              type: 'controls_if',
              inputs: {
                IF0: { block: { type: 'logic_compare', fields: { OP: 'GT' }, inputs: { A: { block: { type: 'melody_note', fields: { WHAT: 'PITCH' } } }, B: num(280) } } },
                DO0: { block: { type: 'led_set', fields: { PIN: '13', STATE: 'HIGH' } } },
              },
              next: { block: { type: 'serial_print', inputs: { TEXT: { block: { type: 'melody_note', fields: { WHAT: 'NUMBER' } } } } } },
            },
          },
        },
      }),
    );
    expect(code).toContain(
      '    if (melodyPitch > 0) {\n' +
        '      melodyNote++;\n' +
        '      if (melodyPitch > 280) {\n' +
        '        digitalWrite(13, HIGH);\n' +
        '      }\n' +
        '      Serial.println(melodyNote);\n' +
        '      tone(8, melodyPitch, melodyMs * 9 / 10);\n' +
        '    }\n',
    );
  });

  test('two tunes get their own lists; the same tune twice shares them', () => {
    const code = sketchFor(program(melody('C D E'), melody('G A'), melody('c  d,e')));
    expect(code.match(/Pitches\[\] PROGMEM/g)).toHaveLength(2);
    expect(code).toContain('melody2Pitches[] PROGMEM = {392, 440};');
    expect(code.match(/melody1Pitches\[melodyStep\]/g)).toHaveLength(2);
    expect(code.match(/melody2Pitches\[melodyStep\]/g)).toHaveLength(1);
    // The two helpers are declared once.
    expect(code.match(/int melodyNote = 0;/g)).toHaveLength(1);
  });

  test('text that is not notes is left out; nothing at all plays nothing', () => {
    expect(sketchFor(program(melody('C what E')))).toContain('melody1Pitches[] PROGMEM = {262, 330};');
    const none = sketchFor(program(melody('hello')));
    expect(none).not.toContain('melody');
    expect(none).toContain('void loop() {\n}');
  });

  test('"melody note" on its own still compiles: its helpers are declared', () => {
    const code = sketchFor(program({ type: 'serial_print', inputs: { TEXT: { block: { type: 'melody_note' } } } }));
    expect(code).toContain('int melodyNote = 0;');
    expect(code).toContain('Serial.println(melodyNote);');
  });

  test('a variable named like a helper is renamed, not mixed up with it', () => {
    const ws = new Blockly.Workspace();
    ws.getVariableMap().createVariable('melodyNote', '', 'v1');
    Blockly.serialization.workspaces.load(
      { ...program(melody('C')), variables: [{ name: 'melodyNote', id: 'v1' }] },
      ws,
    );
    const code = arduinoGenerator.generateSketch(ws);
    ws.dispose();
    expect(code).toContain('long melodyNote2 = 0;');
    expect(code).toContain('int melodyNote = 0;');
  });
});

describe('LED stick', () => {
  test('a chain of color LEDs gets the count from the setup block', () => {
    const code = sketchFor({
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'arduino_setup',
            inputs: {
              DO: {
                block: {
                  type: 'pixels_setup',
                  fields: { PIN: '6', COUNT: 38 },
                  next: { block: { type: 'pixels_fill', fields: { PIN: '6' }, inputs: { COLOR: { block: { type: 'pixels_color' } } } } },
                },
              },
            },
          },
        ],
      },
    });
    expect(code).toContain('Adafruit_NeoPixel pixels_6(38, 6, NEO_GRB + NEO_KHZ800);');
  });

  test('a run of LEDs, such as the second of two rings, is colored with fillLeds', () => {
    const code = sketchFor({
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'arduino_loop',
            inputs: {
              DO: {
                block: {
                  type: 'pixels_fill_range',
                  fields: { PIN: '6' },
                  inputs: {
                    FROM: { shadow: { type: 'math_number', fields: { NUM: 9 } } },
                    TO: { shadow: { type: 'math_number', fields: { NUM: 16 } } },
                    COLOR: { shadow: { type: 'pixels_color', fields: { COLOR: '0x8000FF' } } },
                  },
                },
              },
            },
          },
        ],
      },
    });
    expect(code).toContain('void fillLeds(Adafruit_NeoPixel &leds, long from, long to, uint32_t color) {');
    expect(code).toContain('  fillLeds(pixels_6, 9, 16, 0x8000FF);');
  });

  test('uses the Adafruit NeoPixel library, counts LEDs from 1 and shows each change', () => {
    const code = sketchFor(examples.find((e) => e.id === 'led-stick')!.workspace);
    expect(code).toContain('#include <Adafruit_NeoPixel.h>');
    expect(code).toContain('Adafruit_NeoPixel pixels_6(8, 6, NEO_GRB + NEO_KHZ800);');
    expect(code).toContain('  pixels_6.begin();');
    expect(code).toContain('pixels_6.setBrightness(map(constrain(20, 0, 100), 0, 100, 0, 255));\n  pixels_6.show();');
    expect(code).toContain('pixels_6.setPixelColor(i - 1, Adafruit_NeoPixel::Color(constrain(random(0, 255 + 1), 0, 255)');
    expect(code).toContain('pixels_6.clear();');
  });

  test('a plain LED number is worked out in the code, a color is a number', () => {
    const code = sketchFor({
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'arduino_setup',
            inputs: {
              DO: {
                block: {
                  type: 'pixels_set',
                  fields: { PIN: '5' },
                  inputs: {
                    INDEX: { shadow: { type: 'math_number', fields: { NUM: 3 } } },
                    COLOR: { shadow: { type: 'pixels_color', fields: { COLOR: '0x00FFFF' } } },
                  },
                },
              },
            },
          },
        ],
      },
    });
    expect(code).toContain('pixels_5.setPixelColor(2, 0x00FFFF);');
  });
});

describe('tilt switch, RGB LED, distance sensor and motor', () => {
  const n = (num: number) => ({ shadow: { type: 'math_number', fields: { NUM: num } } });
  const forever = (...blocks: Record<string, unknown>[]) => {
    const chain = (list: Record<string, unknown>[]): object => (list.length > 1 ? { ...list[0], next: { block: chain(list.slice(1)) } } : list[0]);
    return { blocks: { languageVersion: 0, blocks: [{ type: 'arduino_loop', inputs: { DO: { block: chain(blocks) } } }] } };
  };

  test('the clever fan reads plainly: pins set up once, a helper for the distance', () => {
    const code = sketchFor(examples.find((e) => e.id === 'clever-fan')!.workspace);
    expect(code).toContain('long readDistance(int trigPin, int echoPin) {');
    expect(code).toContain('return pulseIn(echoPin, HIGH, 30000) / 58;');
    for (const line of ['pinMode(2, INPUT);', 'pinMode(7, OUTPUT);', 'pinMode(12, INPUT);', 'pinMode(5, OUTPUT);', 'pinMode(9, OUTPUT);']) expect(code).toContain(`  ${line}\n`);
    // standing up joins pin 2 to 5V, so tilted reads LOW
    expect(code).toContain('if (digitalRead(2) == LOW) {');
    expect(code).toContain('} else if (readDistance(7, 12) < 20) {');
    expect(code).toContain('    digitalWrite(3, HIGH);\n    digitalWrite(4, LOW);\n    analogWrite(5, map(constrain(100, 0, 100), 0, 100, 0, 255));');
    expect(code).toContain('    analogWrite(5, 0);\n    digitalWrite(3, LOW);\n    digitalWrite(4, LOW);');
    // a picked color is three plain numbers
    expect(code).toContain('    analogWrite(9, 0);\n    analogWrite(10, 255);\n    analogWrite(11, 0);');
    expect(code).not.toContain('setRgbLed');
  });

  test('a tilt switch on INPUT_PULLUP reads HIGH when tilted', () => {
    const code = sketchFor(
      forever({
        type: 'controls_if',
        inputs: { IF0: { block: { type: 'tilt_tilted', fields: { PIN: '4', WIRING: 'PULLUP' } } }, DO0: { block: { type: 'led_set', fields: { PIN: '13', STATE: 'HIGH' } } } },
      }),
    );
    expect(code).toContain('pinMode(4, INPUT_PULLUP);');
    expect(code).toContain('if (digitalRead(4) == HIGH) {');
  });

  test('backward swaps IN1 and IN2, and "motor pins" moves all three', () => {
    const code = sketchFor(
      forever({ type: 'motor_setup', fields: { EN: '6', IN1: '8', IN2: '13' } }, { type: 'motor_spin', fields: { DIR: 'BACKWARD' }, inputs: { VALUE: n(40) } }, { type: 'motor_stop' }),
    );
    for (const pin of [6, 8, 13]) expect(code).toContain(`pinMode(${pin}, OUTPUT);`);
    expect(code).toContain('digitalWrite(8, LOW);\n  digitalWrite(13, HIGH);\n  analogWrite(6, map(constrain(40, 0, 100), 0, 100, 0, 255));');
    expect(code).toContain('analogWrite(6, 0);');
    expect(code).not.toContain('pinMode(5, OUTPUT);');
  });

  test('a color worked out while the program runs goes through setRgbLed', () => {
    const code = sketchFor(
      forever(
        { type: 'variables_set', fields: { VAR: { id: 'c', name: 'color' } }, inputs: { VALUE: { shadow: { type: 'pixels_color', fields: { COLOR: '0xFF0000' } } } } },
        { type: 'rgb_set', fields: { R: '3', G: '5', B: '6' }, inputs: { COLOR: { block: { type: 'variables_get', fields: { VAR: { id: 'c', name: 'color' } } } } } },
      ),
    );
    expect(code).toContain('void setRgbLed(');
    expect(code).toContain('setRgbLed(3, 5, 6, color);');
  });
});
