/** Reads an Intel HEX file (what arduino-cli makes for the board) into the chip's program memory. */
export function loadHex(hex: string, flashBytes = 0x8000): Uint16Array {
  const bytes = new Uint8Array(flashBytes);
  let base = 0;
  for (const raw of hex.split('\n')) {
    const line = raw.trim();
    if (!line.startsWith(':')) continue;
    const count = parseInt(line.slice(1, 3), 16);
    const addr = parseInt(line.slice(3, 7), 16);
    const type = parseInt(line.slice(7, 9), 16);
    if (type === 0) {
      for (let i = 0; i < count; i++) {
        const at = base + addr + i;
        if (at >= flashBytes) throw new Error('The program is too big for the board.');
        bytes[at] = parseInt(line.slice(9 + i * 2, 11 + i * 2), 16);
      }
    } else if (type === 2) {
      base = parseInt(line.slice(9, 13), 16) << 4;
    } else if (type === 4) {
      base = parseInt(line.slice(9, 13), 16) << 16;
    } else if (type === 1) {
      break;
    }
  }
  return new Uint16Array(bytes.buffer);
}
