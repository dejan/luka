/**
 * The HD44780 chip inside the 16×2 LCD, worked out from the signals on its pins.
 * LiquidCrystal talks to it four data lines at a time (D4–D7): on each fall of
 * the E pin the chip reads RS (command or letter) and the four lines. This keeps
 * the chip's memory and settings and says what the screen shows.
 */
const COLS = 16;

/** Its character ROM (the common A00 one) differs from ASCII in a few places. */
function glyph(code: number): string {
  if (code < 8) return '█'; // a custom character: shown as a block
  if (code === 0x5c) return '¥';
  if (code === 0x7e) return '→';
  if (code === 0x7f) return '←';
  if (code === 0xdf) return '°';
  if (code === 0xff) return '█';
  if (code >= 0x20 && code < 0x7e) return String.fromCharCode(code);
  return ' ';
}

export class Hd44780 {
  /** Display memory: line 1 at 0x00–0x27, line 2 at 0x40–0x67. */
  private ddram = new Uint8Array(0x80).fill(0x20);
  private addr = 0;
  private toCgram = false;
  private eightBit = true;
  private high: number | null = null;
  private increment = true;
  private shiftOnWrite = false;
  /** How far the picture has scrolled left. */
  private shift = 0;
  displayOn = false;
  /** Bumped on every change, to tell when to redraw. */
  version = 0;

  /** One fall of E, with RS and the D4–D7 lines (D4 is bit 0). */
  strobe(rs: boolean, nibble: number) {
    if (this.eightBit) {
      // Only D4–D7 are wired, so in 8-bit mode the low half reads as 0.
      this.exec(rs, (nibble & 0xf) << 4);
      return;
    }
    if (this.high === null) {
      this.high = nibble & 0xf;
      return;
    }
    const byte = (this.high << 4) | (nibble & 0xf);
    this.high = null;
    this.exec(rs, byte);
  }

  private step(by: number) {
    // Line 1 runs on into line 2, and line 2 back into line 1.
    let a = this.addr + by;
    if (this.addr < 0x40) {
      if (a > 0x27) a = 0x40;
      if (a < 0) a = 0x67;
    } else {
      if (a > 0x67) a = 0x00;
      if (a < 0x40) a = 0x27;
    }
    this.addr = a;
  }

  private exec(rs: boolean, b: number) {
    this.version++;
    if (rs) {
      if (this.toCgram) return; // custom characters are drawn as blocks
      this.ddram[this.addr] = b;
      this.step(this.increment ? 1 : -1);
      if (this.shiftOnWrite) this.shift += this.increment ? 1 : -1;
      return;
    }
    if (b & 0x80) {
      this.toCgram = false;
      this.addr = b & 0x7f;
      if ((this.addr > 0x27 && this.addr < 0x40) || this.addr > 0x67) this.addr = this.addr < 0x40 ? 0x27 : 0x67;
    } else if (b & 0x40) {
      this.toCgram = true;
    } else if (b & 0x20) {
      this.eightBit = !!(b & 0x10);
      this.high = null;
    } else if (b & 0x10) {
      const display = !!(b & 0x08);
      const right = !!(b & 0x04);
      if (display) this.shift += right ? -1 : 1;
      else this.step(right ? 1 : -1);
    } else if (b & 0x08) {
      this.displayOn = !!(b & 0x04);
    } else if (b & 0x04) {
      this.increment = !!(b & 0x02);
      this.shiftOnWrite = !!(b & 0x01);
    } else if (b & 0x02) {
      this.addr = 0;
      this.shift = 0;
    } else if (b & 0x01) {
      this.ddram.fill(0x20);
      this.addr = 0;
      this.shift = 0;
      this.increment = true;
      this.toCgram = false;
    }
  }

  /** The two lines on the glass (blank while the display is off). */
  rows(): [string, string] {
    if (!this.displayOn) return [' '.repeat(COLS), ' '.repeat(COLS)];
    const line = (base: number) => {
      let s = '';
      for (let c = 0; c < COLS; c++) s += glyph(this.ddram[base + ((((c + this.shift) % 40) + 40) % 40)]);
      return s;
    };
    return [line(0), line(0x40)];
  }

  cursor(): { col: number; row: number } {
    const row = this.addr >= 0x40 ? 1 : 0;
    const col = ((((this.addr & 0x3f) - this.shift) % 40) + 40) % 40;
    return { col: Math.min(col, COLS), row };
  }
}
