import { describe, expect, test } from 'bun:test';
import { explainFailure } from './messages';

describe('explainFailure', () => {
  test('a Linux port the user may not open points to the dialout group', () => {
    const out = 'avrdude: ser_open(): can\'t open device "/dev/ttyACM0": Permission denied';
    expect(explainFailure(out)).toContain('dialout');
    expect(explainFailure('ser_open(): can\'t open device "/dev/ttyUSB0": Permission denied')).toContain('dialout');
  });

  test('a busy port elsewhere is still another program', () => {
    expect(explainFailure('avrdude: ser_open(): can\'t open device "\\\\.\\COM3": Access is denied.')).toContain('Another program');
    expect(explainFailure('ser_open(): can\'t open device "/dev/cu.usbmodem1101": Resource busy')).toContain('Another program');
  });

  test('a library Luka does not have is named', () => {
    const out = "/Users/x/sketch/sketch.ino:3:10: fatal error: Adafruit_NeoPixel.h: No such file or directory\n #include <Adafruit_NeoPixel.h>\ncompilation terminated.\nError during build: exit status 1";
    expect(explainFailure(out)).toContain('Adafruit_NeoPixel.h');
    expect(explainFailure(out)).toContain('bun run setup:arduino');
  });
});
