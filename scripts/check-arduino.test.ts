import { expect, test } from 'bun:test';
import { missingLibraries } from './check-arduino';

const list = (...libs: [string, string][]) =>
  JSON.stringify({ installed_libraries: libs.map(([name, version]) => ({ library: { name, version } })) });

test('finds the libraries that are missing or at another version', () => {
  const wanted = ['Servo@1.2.2', 'Adafruit NeoPixel@1.16.0', 'IRremote@4.4.1'];
  expect(missingLibraries(list(['Servo', '1.2.2'], ['IRremote', '4.3.0']), wanted)).toEqual(['Adafruit NeoPixel@1.16.0', 'IRremote@4.4.1']);
  expect(missingLibraries(list(['Servo', '1.2.2'], ['Adafruit NeoPixel', '1.16.0'], ['IRremote', '4.4.1']), wanted)).toEqual([]);
  expect(missingLibraries('{}', wanted)).toEqual(wanted);
  expect(missingLibraries('not json', wanted)).toEqual(wanted);
});
