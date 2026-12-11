import { describe, expect, test } from 'bun:test';
import { Blockly, arduinoGenerator, examples } from './index';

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

  test('blink', () => {
    const code = sketchFor(examples.find((e) => e.id === 'blink')!.workspace);
    expect(code).toContain('pinMode(13, OUTPUT);');
    expect(code).toContain('digitalWrite(13, HIGH);');
    expect(code).toContain('delay(1000);');
  });

  test('servo + map', () => {
    const code = sketchFor(examples.find((e) => e.id === 'servo-knob')!.workspace);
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
  const code = sketchFor(examples.find((e) => e.id === 'serial-led')!.workspace);
  expect(code).toContain('Serial.begin(9600);');
  expect(code).toContain('String serialMessage = "";');
  expect(code).toContain("serialMessage = Serial.readStringUntil('\\n');");
  expect(code).toContain('if (serialReceived()) {');
  expect(code).toContain('if (serialMessage == "on") {');
  expect(code).toContain('Serial.println(String("You said: ") + String(serialMessage));');
});
