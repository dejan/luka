import { describe, expect, test } from 'bun:test';
import { assemble } from 'avr8js/dist/esm/utils/assembler';
import { autoCircuit } from '../autowire';
import { SimBoard } from '../board';
import { AvrRunner } from './runner';
import { Ws2812 } from './ws2812';

/** Bytes as an Intel HEX file, what the runner loads. */
function toHex(bytes: Uint8Array) {
  const lines: string[] = [];
  for (let at = 0; at < bytes.length; at += 16) {
    const chunk = [...bytes.slice(at, at + 16)];
    const record = [chunk.length, at >> 8, at & 0xff, 0, ...chunk];
    const sum = (0x100 - (record.reduce((a, b) => a + b, 0) & 0xff)) & 0xff;
    lines.push(':' + [...record, sum].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase());
  }
  return [...lines, ':00000001FF'].join('\n');
}

/**
 * A program that sends these colours to a stick on pin 6, using the very loop
 * the Adafruit NeoPixel library runs on a 16 MHz AVR (Adafruit_NeoPixel.cpp,
 * "20 inst. clocks per bit"), then waits.
 */
function sendColors(colors: number[]) {
  const grb = colors.flatMap((c) => [(c >> 8) & 0xff, (c >> 16) & 0xff, c & 0xff]);
  const store = grb.map((b, i) => `ldi r16, ${b}\nsts ${0x100 + i}, r16`).join('\n');
  const { bytes, errors } = assemble(`
    ldi r16, 0x40
    out 0x0a, r16      ; pin 6 (PD6) is an output
    ${store}
    ldi r26, 0x00      ; X: the colour bytes
    ldi r27, 0x01
    ldi r30, 0x2b      ; Z: PORTD
    ldi r31, 0x00
    ldi r18, 0x40      ; hi
    ldi r19, 0x00      ; lo
    mov r20, r19       ; next = lo
    ldi r21, 8         ; bit
    ldi r24, ${grb.length}
    ldi r25, 0
    ld r22, X+         ; byte
  head20:
    st Z, r18
    sbrc r22, 7
    mov r20, r18
    dec r21
    st Z, r20
    mov r20, r19
    breq nextbyte20
    rol r22
    nop
    nop
    nop
    st Z, r19
    nop
    nop
    nop
    rjmp head20
  nextbyte20:
    ldi r21, 8
    ld r22, X+
    st Z, r19
    nop
    sbiw r24, 1
    brne head20
  done:
    rjmp done
  `);
  expect(errors).toEqual([]);
  return toHex(bytes);
}

describe('WS2812 LED stick', () => {
  test('reads the colours the Adafruit library sends, from the pin', () => {
    const colors = [0xff0000, 0x00ff00, 0x0000ff, 0x123456, 0x000000, 0xffffff, 0x800080, 0x010203];
    const board = new SimBoard();
    board.setCircuit(autoCircuit([{ kind: 'pixels', pin: 6 }]));
    const runner = new AvrRunner(board, sendColors(colors));
    runner.runFor(5);
    const stick = board.snapshot().circuit.parts.find((p) => p.kind === 'pixels')!;
    expect(board.electrics().pixels.get(stick.id)).toEqual(colors);
    expect(board.electrics().issues).toEqual([]);
    runner.stop();
  });

  test('a stick that is not wired up shows nothing', () => {
    const board = new SimBoard();
    const runner = new AvrRunner(board, sendColors([0xff0000]));
    runner.runFor(5);
    expect(board.snapshot().pixels.size).toBe(0);
    runner.stop();
  });

  test('waits for the line to rest before showing, and ignores a slow blink', () => {
    const chip = new Ws2812(2);
    let t = 0;
    const bit = (one: boolean) => {
      chip.edge(true, t);
      chip.edge(false, t + (one ? 13 : 5));
      t += 20;
    };
    for (let i = 0; i < 24; i++) bit(i >= 8 && i < 16); // red
    chip.idle(t + 100);
    expect(chip.version).toBe(0); // still sending, as far as it knows
    chip.idle(t + 900);
    expect(chip.colors).toEqual([0xff0000, 0]);
    // A pin blinking an LED: highs far too long to be data.
    chip.edge(true, 100_000);
    chip.edge(false, 8_100_000);
    chip.idle(16_000_000);
    expect(chip.colors).toEqual([0xff0000, 0]);
  });
});
