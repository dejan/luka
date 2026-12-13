/**
 * Working out which Arduino is plugged in.
 *
 * A genuine board says what it is over USB (`Port.exact`). A clone only shows
 * its USB-to-serial chip, the same chip on an Uno clone, an old Nano and some
 * Megas, so for those the app finds out the only way there is: it uploads as
 * the likeliest board, and when the board doesn't answer, as the next one.
 * What worked is remembered for that port, so only the first upload is slow.
 */
import type { Port } from './backend';

const UNO = 'arduino:avr:uno';
const NANO_OLD = 'arduino:avr:nano:cpu=atmega328old';
const MEGA = 'arduino:avr:mega:cpu=atmega2560';

/**
 * The boards an unknown USB chip can be, likeliest first. Each talks to the
 * uploader in its own way, so only the right one gets an answer: an Uno (and a
 * Nano with the new bootloader, which uploads the same) at 115200 baud, a Nano
 * with the old bootloader at 57600, a Mega in another protocol. A Leonardo is
 * never a guess: it has USB ids of its own.
 */
export const GUESSES = [UNO, NANO_OLD, MEGA] as const;

/** The board last uploaded to with success, by port address. */
export type Remembered = Record<string, string>;

const isGuess = (fqbn: string | undefined): fqbn is string => !!fqbn && (GUESSES as readonly string[]).includes(fqbn);

/**
 * The boards to upload as, in the order to try them. One board when the USB
 * ids name it. Otherwise the one that worked on this port before, then what
 * its USB chip is most often on, then the rest.
 */
export function uploadCandidates(port: Pick<Port, 'address' | 'fqbn' | 'exact'>, remembered: Remembered = {}): string[] {
  if (port.exact && port.fqbn) return [port.fqbn];
  const order = [remembered[port.address], port.fqbn, ...GUESSES].filter(isGuess);
  return [...new Set(order)];
}

/**
 * The board to show and to check the program against before anything has been
 * uploaded: the first one that would be tried. Null when nothing is known.
 */
export function likelyBoard(port: Pick<Port, 'address' | 'fqbn' | 'exact'> | undefined, remembered: Remembered = {}): string | null {
  return port ? uploadCandidates(port, remembered)[0] : null;
}

/** The app knows which board this is: the USB ids say so, or an upload to this port worked. */
export function boardKnown(port: Pick<Port, 'address' | 'fqbn' | 'exact'> | undefined, remembered: Remembered = {}): boolean {
  return !!port && ((!!port.exact && !!port.fqbn) || isGuess(remembered[port.address]));
}

/**
 * The upload got as far as the board, and the board didn't answer the way this
 * kind of board does: the sign to try the next kind. Not a mistake in the
 * program, and not a port that is missing or busy, which no other board fixes.
 */
export function boardDidNotAnswer(output: string): boolean {
  const text = output.toLowerCase();
  if (/access is denied|resource busy|permission denied|no such file or directory|can't open device|could not open port/.test(text)) return false;
  return /not in sync|programmer is not responding|stk500v2_(receivemessage|getsync)\(\): timeout|timeout communicating with programmer/.test(text);
}

const KEY = 'diagrammatic.boards';

export function loadRemembered(storage: Pick<Storage, 'getItem'> = localStorage): Remembered {
  try {
    const data = JSON.parse(storage.getItem(KEY) ?? '{}');
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    return Object.fromEntries(Object.entries(data).filter((e): e is [string, string] => isGuess(e[1] as string)));
  } catch {
    return {};
  }
}

/** Notes that an upload to this port worked as this board. Returns the new list. */
export function remember(address: string, fqbn: string, storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): Remembered {
  const next = { ...loadRemembered(storage) };
  if (isGuess(fqbn)) next[address] = fqbn;
  storage.setItem(KEY, JSON.stringify(next));
  return next;
}
