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
});
