import { describe, expect, test } from 'bun:test';
import { firstError, parseDiagnostics, partsFromCode } from './cpp';
import { parseProject, programOf, serializeProject } from './project';

describe('parts from C++', () => {
  test('reads pins from the usual calls, through named constants', () => {
    const parts = partsFromCode(`
      #include <Servo.h>
      #include <LiquidCrystal.h>
      const int LED = 9;
      #define BUTTON 2
      int knob = A0;
      Servo arm;
      LiquidCrystal lcd(12, 11, 5, 4, 3, 7);
      void setup() {
        pinMode(LED, OUTPUT);
        pinMode(BUTTON, INPUT_PULLUP);
        arm.attach(10);
        // pinMode(6, OUTPUT); a comment is not code
      }
      void loop() {
        analogWrite(LED, analogRead(knob) / 4);
        tone(8, 440);
      }
    `);
    expect(parts).toEqual([
      { kind: 'led', pin: 9, color: 'red' },
      { kind: 'button', pin: 2, pullup: true },
      { kind: 'sensor', pin: 14, sensor: 'POT', label: 'A0' },
      { kind: 'servo', pin: 10 },
      { kind: 'buzzer', pin: 8 },
      { kind: 'lcd', pins: { RS: 12, EN: 11, D4: 5, D5: 4, D6: 3, D7: 7 } },
    ]);
  });

  test('the starter blink uses the L light on pin 13', () => {
    expect(partsFromCode('void setup(){pinMode(LED_BUILTIN, OUTPUT);}')).toEqual([{ kind: 'led', pin: 13, color: 'red' }]);
  });

  test('an LED stick', () => {
    expect(partsFromCode('#define PIN 5\nAdafruit_NeoPixel strip(8, PIN, NEO_GRB + NEO_KHZ800);')).toEqual([{ kind: 'pixels', pin: 5 }]);
    expect(partsFromCode('Adafruit_NeoPixel pixels = Adafruit_NeoPixel(8, 6, NEO_GRB);')).toEqual([{ kind: 'pixels', pin: 6 }]);
    expect(partsFromCode('#define NUM_LEDS 38\nAdafruit_NeoPixel strip(NUM_LEDS, 6, NEO_GRB + NEO_KHZ800);')).toEqual([{ kind: 'pixels', pin: 6, count: 38 }]);
  });

  test('an IR receiver', () => {
    expect(partsFromCode('void setup(){ IrReceiver.begin(11, DISABLE_LED_FEEDBACK); }')).toEqual([{ kind: 'ir', pin: 11, remote: 'mini' }]);
  });
});

describe('a distance sensor in C++', () => {
  test('the usual sketch: a pin named trig, and pulseIn on the echo pin', () => {
    const parts = partsFromCode(`
      const int trigPin = 9;
      const int echoPin = 10;
      void setup() {
        pinMode(trigPin, OUTPUT);
        pinMode(echoPin, INPUT);
      }
      void loop() {
        digitalWrite(trigPin, LOW);
        delayMicroseconds(2);
        digitalWrite(trigPin, HIGH);
        delayMicroseconds(10);
        digitalWrite(trigPin, LOW);
        long cm = pulseIn(echoPin, HIGH) / 58;
      }
    `);
    // its two pins are the sensor's, not an LED and a button
    expect(parts).toEqual([{ kind: 'ultrasonic', trig: 9, echo: 10 }]);
  });

  test('a helper that takes both pins, like the one the blocks write', () => {
    const parts = partsFromCode(`
      long readDistance(int trigPin, int echoPin) {
        digitalWrite(trigPin, LOW);
        delayMicroseconds(2);
        digitalWrite(trigPin, HIGH);
        delayMicroseconds(10);
        digitalWrite(trigPin, LOW);
        return pulseIn(echoPin, HIGH, 30000) / 58;
      }
      void setup() {
        pinMode(7, OUTPUT);
        pinMode(12, INPUT);
        pinMode(13, OUTPUT);
      }
      void loop() {
        if (readDistance(7, 12) < 20) {
          digitalWrite(13, HIGH);
        }
      }
    `);
    expect(parts).toEqual([
      { kind: 'led', pin: 13, color: 'red' },
      { kind: 'ultrasonic', trig: 7, echo: 12 },
    ]);
  });

  test('the NewPing library', () => {
    expect(partsFromCode('#include <NewPing.h>\nNewPing sonar(4, 5, 200);\nvoid loop() { sonar.ping_cm(); }')).toEqual([{ kind: 'ultrasonic', trig: 4, echo: 5 }]);
  });
});

describe('compiler output', () => {
  const output = [
    '/Users/x/Library/Caches/io.github.dejan.luka/sim/sim.ino: In function \'void loop()\':',
    "/Users/x/Library/Caches/io.github.dejan.luka/sim/sim.ino:7:3: error: 'ledd' was not declared in this scope",
    '   ledd = 1;',
    '   ^~~~',
    'C:\\Users\\x\\sim\\sim.ino:9:10: warning: unused variable \'n\' [-Wunused-variable]',
    "/libs/Servo/src/Servo.h:10:1: error: not about the sketch",
    'Error during build: exit status 1',
  ].join('\n');

  test('finds the errors and warnings in the sketch', () => {
    expect(parseDiagnostics(output)).toEqual([
      { line: 7, column: 3, severity: 'error', message: "'ledd' was not declared in this scope" },
      { line: 9, column: 10, severity: 'warning', message: "unused variable 'n' [-Wunused-variable]" },
    ]);
    expect(firstError(output)).toBe("Line 7: 'ledd' was not declared in this scope");
  });
});

describe('project files', () => {
  test('a C++ project keeps its code', () => {
    const file = parseProject(serializeProject('Robot', 'arduino:avr:uno', { language: 'cpp', code: 'void setup(){}' }));
    expect(file.language).toBe('cpp');
    expect(programOf(file)).toEqual({ language: 'cpp', code: 'void setup(){}' });
  });

  test('a blocks project reads as before', () => {
    const text = serializeProject('Blink', 'arduino:avr:uno', { language: 'blocks', workspace: { blocks: {} } });
    expect(JSON.parse(text).language).toBeUndefined();
    expect(programOf(parseProject(text))).toEqual({ language: 'blocks', workspace: { blocks: {} } });
  });
});
