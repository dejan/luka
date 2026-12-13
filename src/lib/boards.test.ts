import { describe, expect, test } from 'bun:test';
import { BOARDS } from './backend';
import { boardSpec, parseMemoryUse } from './boards';

describe('board info', () => {
  test('every board in the menu has its specifications', () => {
    for (const b of BOARDS) {
      const spec = boardSpec(b.fqbn);
      expect(spec).toBeDefined();
      expect(spec!.program).toBeGreaterThan(spec!.variables);
    }
    expect(boardSpec('arduino:avr:uno')).toMatchObject({ chip: 'ATmega328P', program: 32256, variables: 2048, eeprom: 1024 });
    expect(boardSpec('arduino:avr:mega:cpu=atmega2560')).toMatchObject({ program: 253952, variables: 8192, eeprom: 4096 });
  });

  test("arduino-cli's size summary gives the memory a program takes", () => {
    const output = [
      'Sketch uses 924 bytes (2%) of program storage space. Maximum is 32256 bytes.',
      'Global variables use 9 bytes (0%) of dynamic memory, leaving 2039 bytes for local variables. Maximum is 2048 bytes.',
      'New upload port: /dev/cu.usbmodem14101 (serial)',
    ].join('\n');
    expect(parseMemoryUse(output)).toEqual({ program: { used: 924, max: 32256 }, variables: { used: 9, max: 2048 } });
  });

  test('output without a size summary gives nothing', () => {
    expect(parseMemoryUse("error: 'foo' was not declared in this scope")).toBeNull();
    // only the program line, as when the variables line is missing
    expect(parseMemoryUse('Sketch uses 3462 bytes (12%) of program storage space. Maximum is 28672 bytes.')).toEqual({
      program: { used: 3462, max: 28672 },
      variables: undefined,
    });
  });
});
