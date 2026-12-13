import { expect, test } from 'bun:test';
import { boardDidNotAnswer, boardKnown, likelyBoard, loadRemembered, remember, uploadCandidates } from './detect';
import { memoryStorage } from './projects';

const UNO = 'arduino:avr:uno';
const NANO_OLD = 'arduino:avr:nano:cpu=atmega328old';
const MEGA = 'arduino:avr:mega:cpu=atmega2560';
const LEONARDO = 'arduino:avr:leonardo';

const genuine = { address: '/dev/cu.usbmodem14101', fqbn: MEGA, exact: true };
const ch340 = { address: '/dev/cu.wchusbserial1410', fqbn: UNO, exact: false };
const ftdi = { address: 'COM4', fqbn: NANO_OLD, exact: false };
const unknown = { address: 'COM7', exact: false };

test('a genuine board is uploaded to as itself, whatever was remembered', () => {
  expect(uploadCandidates(genuine)).toEqual([MEGA]);
  expect(uploadCandidates(genuine, { [genuine.address]: UNO })).toEqual([MEGA]);
  expect(uploadCandidates({ address: 'COM3', fqbn: LEONARDO, exact: true })).toEqual([LEONARDO]);
  expect(boardKnown(genuine)).toBe(true);
});

test('a clone is tried as what its USB chip is most often on, then as the others', () => {
  expect(uploadCandidates(ch340)).toEqual([UNO, NANO_OLD, MEGA]);
  expect(uploadCandidates(ftdi)).toEqual([NANO_OLD, UNO, MEGA]);
  expect(uploadCandidates(unknown)).toEqual([UNO, NANO_OLD, MEGA]);
  expect(boardKnown(ch340)).toBe(false);
  expect(likelyBoard(ch340)).toBe(UNO);
  expect(likelyBoard(undefined)).toBe(null);
});

test('what worked on a port before is tried first', () => {
  const remembered = { [ch340.address]: MEGA };
  expect(uploadCandidates(ch340, remembered)).toEqual([MEGA, UNO, NANO_OLD]);
  expect(boardKnown(ch340, remembered)).toBe(true);
  expect(likelyBoard(ch340, remembered)).toBe(MEGA);
  // Another port's board says nothing about this one.
  expect(uploadCandidates(ftdi, remembered)).toEqual([NANO_OLD, UNO, MEGA]);
  // Something that isn't one of the guesses is ignored.
  expect(uploadCandidates(ch340, { [ch340.address]: 'esp32:esp32:esp32' })).toEqual([UNO, NANO_OLD, MEGA]);
});

test('remembered boards are kept between runs', () => {
  const storage = memoryStorage();
  expect(loadRemembered(storage)).toEqual({});
  remember('COM4', NANO_OLD, storage);
  expect(remember('COM9', MEGA, storage)).toEqual({ COM4: NANO_OLD, COM9: MEGA });
  expect(remember('COM4', UNO, storage)).toEqual({ COM4: UNO, COM9: MEGA });
  // A Leonardo is never a guess, so there is nothing to remember.
  expect(remember('COM5', LEONARDO, storage)).toEqual({ COM4: UNO, COM9: MEGA });
  storage.setItem('diagrammatic.boards', 'not json');
  expect(loadRemembered(storage)).toEqual({});
  storage.setItem('diagrammatic.boards', '["x"]');
  expect(loadRemembered(storage)).toEqual({});
});

test('a board that does not answer is told apart from other failures', () => {
  // The wrong speed or the wrong kind of board, as avrdude 6 and 7 say it.
  expect(boardDidNotAnswer('avrdude: stk500_recv(): programmer is not responding\navrdude: stk500_getsync() attempt 1 of 10: not in sync: resp=0x00')).toBe(true);
  expect(boardDidNotAnswer('avrdude warning: attempt 10 of 10: not in sync: resp=0x1c\navrdude error: unable to open programmer arduino on port COM4')).toBe(true);
  expect(boardDidNotAnswer('avrdude: stk500v2_ReceiveMessage(): timeout\navrdude: stk500v2_getsync(): timeout communicating with programmer')).toBe(true);
  // Nothing another board would fix.
  expect(boardDidNotAnswer("sketch.ino:5:3: error: 'foo' was not declared in this scope")).toBe(false);
  expect(boardDidNotAnswer('avrdude: ser_open(): can\'t open device "/dev/cu.usbserial-1410": Resource busy\nprogrammer is not responding')).toBe(false);
  expect(boardDidNotAnswer('avrdude: ser_open(): can\'t open device "\\\\.\\COM4": Access is denied.')).toBe(false);
  expect(boardDidNotAnswer('avrdude: ser_open(): can\'t open device "/dev/cu.usbserial-1410": No such file or directory')).toBe(false);
  expect(boardDidNotAnswer('Sketch too big; see https://support.arduino.cc/hc/en-us/articles/360013825179')).toBe(false);
  expect(boardDidNotAnswer('')).toBe(false);
});
