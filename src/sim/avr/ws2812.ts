/**
 * The chip inside each LED of a WS2812 ("NeoPixel") stick, as far as the
 * Arduino can tell. The data line sends 24 bits per LED, green, red, blue,
 * most significant bit first. Every bit starts with the line going high: a
 * short high (about 0.35 µs) is a 0, a long one (about 0.8 µs) is a 1. The
 * first LED keeps the first 24 bits and passes the rest along. When the line
 * stays low for 50 µs, every LED shows what it was sent.
 */
/** The Uno's clock (the same as runner.ts's, kept here so the two files don't import each other). */
const CLOCK_HZ = 16_000_000;
const cycles = (us: number) => Math.round((us * CLOCK_HZ) / 1e6);
/** Highs longer than this are a 1. */
const ONE_FROM = cycles(0.55);
/** Highs longer than this aren't data at all (the pin is used for something else). */
const NOT_DATA = cycles(5);
/** Low for this long: the LEDs show what they were sent. */
const LATCH = cycles(50);

export class Ws2812 {
  /** What each LED shows (0xRRGGBB, first LED first), as far as data has reached. */
  colors: number[] = [];
  /** Goes up each time the colours change. */
  version = 0;
  private bits: number[] = [];
  private high = false;
  private rise = -1;
  private fall = -Infinity;

  /** count: the most LEDs that can be chained on the line. */
  constructor(readonly count: number) {}

  /** The data line changed, at this clock cycle. */
  edge(high: boolean, at: number) {
    if (high === this.high) return;
    this.high = high;
    if (high) {
      if (at - this.fall > LATCH) this.latch();
      this.rise = at;
      return;
    }
    if (this.rise < 0) return;
    const width = at - this.rise;
    this.fall = at;
    if (width > NOT_DATA) this.bits = [];
    else this.bits.push(width > ONE_FROM ? 1 : 0);
  }

  /** Time passes: once the line has been low long enough, the LEDs show their colours. */
  idle(at: number) {
    if (!this.high && this.bits.length && at - this.fall > LATCH) this.latch();
  }

  private latch() {
    const bits = this.bits;
    this.bits = [];
    // LEDs that got no data of their own keep their colour; a part-sent one is left alone too.
    const whole = Math.min(this.count, Math.floor(bits.length / 24));
    if (whole === 0) return;
    let changed = whole > this.colors.length;
    while (this.colors.length < whole) this.colors.push(0);
    for (let i = 0; i < whole; i++) {
      let grb = 0;
      for (let b = 0; b < 24; b++) grb = (grb << 1) | bits[i * 24 + b];
      const g = (grb >> 16) & 0xff;
      const r = (grb >> 8) & 0xff;
      const blue = grb & 0xff;
      const rgb = (r << 16) | (g << 8) | blue;
      if (this.colors[i] !== rgb) changed = true;
      this.colors[i] = rgb;
    }
    if (changed) this.version++;
  }
}
