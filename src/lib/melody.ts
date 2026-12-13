/**
 * The notes of a "play melody" block, written as text:
 *
 *     E E E2 E E E2 E G C D E4
 *
 * Each note is a letter (C D E F G A B; R is a rest), then, all optional and
 * in this order: # or b for a sharp or flat, + or - to move it up or down an
 * octave (more than one moves it further), and how many beats it lasts (1
 * when left out): 2, 0.5, or a fraction such as /2 or 3/2. Plain letters are
 * the octave from middle C up. Notes are set apart by spaces, commas or bar
 * lines (|). Capital and small letters mean the same.
 *
 * A number after a note is always its length, so an octave can't be a number
 * as in "C5": that would read as five beats.
 *
 * The code generator and the virtual Arduino both read melodies with this,
 * so a tune sounds the same on both.
 */

export type MelodyNote = {
  /** Pitch in Hz, rounded as tone() takes it. 0 for a rest. */
  hz: number;
  /** Length in beats. */
  beats: number;
};

export type Melody = {
  notes: MelodyNote[];
  /** Pieces of the text that aren't notes, as written. They are left out of the melody. */
  unknown: string[];
};

/** Semitones above C. */
const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** The lowest pitch tone() can make on an Uno, and a sane top for a piezo buzzer. */
const MIN_HZ = 31;
const MAX_HZ = 20000;
/** Lengths are stored in hundredths of a beat, in a 16-bit number. */
export const MAX_BEATS = 64;
const MIN_BEATS = 0.01;

const NOTE = /^([A-GR])([#♯b♭]?)([+'-]*)(\d*\.?\d*)(?:\/(\d+))?$/;

function parseNote(token: string): MelodyNote | null {
  // The letter can be either case; the flat sign is a small b, so "Bb" is B flat.
  const m = NOTE.exec(token[0].toUpperCase() + token.slice(1));
  if (!m) return null;
  const [, letter, accidental, octaves, whole, under] = m;
  if (letter === 'R' && (accidental || octaves)) return null;
  let beats = whole === '' ? 1 : Number(whole);
  if (under !== undefined) beats /= Number(under);
  if (!Number.isFinite(beats) || beats <= 0) return null;
  beats = Math.min(MAX_BEATS, Math.max(MIN_BEATS, beats));
  if (letter === 'R') return { hz: 0, beats };
  let semitones = STEPS[letter] + (accidental === '#' || accidental === '♯' ? 1 : accidental ? -1 : 0);
  for (const mark of octaves) semitones += mark === '-' ? -12 : 12;
  // Middle C is 9 semitones under the A that is 440 Hz.
  const hz = Math.round(440 * 2 ** ((semitones - 9) / 12));
  if (hz < MIN_HZ || hz > MAX_HZ) return null;
  return { hz, beats };
}

export function parseMelody(text: string): Melody {
  const notes: MelodyNote[] = [];
  const unknown: string[] = [];
  for (const token of text.split(/[\s,|;]+/)) {
    if (!token) continue;
    const note = parseNote(token);
    if (note) notes.push(note);
    else unknown.push(token);
  }
  return { notes, unknown };
}

/** How long a note of this many beats lasts at this tempo (beats a minute), in milliseconds. */
export function noteMs(beats: number, tempo: number): number {
  // In step with the uploaded program, which keeps lengths as whole hundredths of a beat.
  return Math.trunc((600 * Math.round(beats * 100)) / Math.max(1, Math.trunc(tempo)));
}

/** What to tell the person about text that isn't notes. Null when all of it is. */
export function melodyWarning(text: string): string | null {
  const { notes, unknown } = parseMelody(text);
  if (unknown.length > 0) {
    const shown = unknown.slice(0, 4).map((t) => `"${t}"`).join(', ') + (unknown.length > 4 ? '…' : '');
    return `${unknown.length === 1 ? 'This is not a note' : 'These are not notes'}: ${shown}. Notes are C D E F G A B, and R is a rest.`;
  }
  return notes.length === 0 ? 'There are no notes to play yet.' : null;
}
