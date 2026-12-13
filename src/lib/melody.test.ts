import { expect, test } from 'bun:test';
import { melodyWarning, noteMs, parseMelody } from './melody';

const hz = (text: string) => parseMelody(text).notes.map((n) => n.hz);
const beats = (text: string) => parseMelody(text).notes.map((n) => n.beats);

test('letters are notes from middle C up, and a number is the length in beats', () => {
  const tune = parseMelody('E E E2 E E E2 E G C D E4');
  expect(tune.unknown).toEqual([]);
  expect(tune.notes.map((n) => n.hz)).toEqual([330, 330, 330, 330, 330, 330, 330, 392, 262, 294, 330]);
  expect(tune.notes.map((n) => n.beats)).toEqual([1, 1, 2, 1, 1, 2, 1, 1, 1, 1, 4]);
  expect(hz('C D E F G A B')).toEqual([262, 294, 330, 349, 392, 440, 494]);
});

test('rests, sharps, flats and octaves', () => {
  expect(parseMelody('C R G R2').notes).toEqual([
    { hz: 262, beats: 1 },
    { hz: 0, beats: 1 },
    { hz: 392, beats: 1 },
    { hz: 0, beats: 2 },
  ]);
  expect(hz('C# Db F# Bb A#')).toEqual([277, 277, 370, 466, 466]);
  expect(hz("C+ C++ C- A- C' G-2")).toEqual([523, 1047, 131, 220, 523, 196]);
  expect(hz('F#+ Bb-')).toEqual([740, 233]);
});

test('lengths can be decimals and fractions', () => {
  expect(beats('C0.5 C.5 C/2 C1/2 C3/2 C1.5 C/4 G-/2')).toEqual([0.5, 0.5, 0.5, 0.5, 1.5, 1.5, 0.25, 0.5]);
  // Too long or too short to keep: held to what fits.
  expect(beats('C500 C0.001')).toEqual([64, 0.01]);
});

test('small letters, commas, bar lines and new lines all work', () => {
  expect(hz('e e e2 | e e e2,\n e g c d e4')).toEqual([330, 330, 330, 330, 330, 330, 330, 392, 262, 294, 330]);
  expect(hz('bb Bb b B')).toEqual([466, 466, 494, 494]);
  expect(hz('C♯ D♭')).toEqual([277, 277]);
});

test('what is not a note is left out and reported', () => {
  const tune = parseMelody('C H E5x do AB C0 R# C/0 -');
  expect(tune.notes.map((n) => n.hz)).toEqual([262]);
  expect(tune.unknown).toEqual(['H', 'E5x', 'do', 'AB', 'C0', 'R#', 'C/0', '-']);
  // Out of a buzzer's reach.
  expect(parseMelody('C---- C+++++++').unknown).toEqual(['C----', 'C+++++++']);
  expect(parseMelody('').notes).toEqual([]);
});

test('warnings for the block', () => {
  expect(melodyWarning('E E E2')).toBe(null);
  expect(melodyWarning('E X E2')).toBe('This is not a note: "X". Notes are C D E F G A B, and R is a rest.');
  expect(melodyWarning('1 2 3 4 5 E')).toBe('These are not notes: "1", "2", "3", "4"…. Notes are C D E F G A B, and R is a rest.');
  expect(melodyWarning('  ')).toBe('There are no notes to play yet.');
});

test('note lengths at a tempo, as the uploaded program works them out', () => {
  expect(noteMs(1, 120)).toBe(500);
  expect(noteMs(2, 120)).toBe(1000);
  expect(noteMs(0.5, 120)).toBe(250);
  expect(noteMs(1, 90)).toBe(666);
  expect(noteMs(1 / 3, 120)).toBe(165); // 33 hundredths of a beat
  expect(noteMs(1, 0)).toBe(60000); // a tempo of nothing is held to 1
  expect(noteMs(1, -5)).toBe(60000);
});
