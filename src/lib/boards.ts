/**
 * What's on each board the app knows: its chip, its memory and its pins. The
 * numbers are the boards' own (fixed) specifications; how much of the memory a
 * program takes comes from arduino-cli when it compiles.
 */

export type BoardSpec = {
  chip: string;
  mhz: number;
  volts: number;
  /** Bytes a program can take: the flash memory, less the bootloader. */
  program: number;
  /** Bytes of RAM, for variables while the program runs. */
  variables: number;
  /** Bytes of EEPROM, which keeps its values with the power off. */
  eeprom: number;
  digital: { count: number; range: string };
  pwm: { count: number; pins: string };
  analog: { count: number; range: string };
  led: number;
};

const ATMEGA328: BoardSpec = {
  chip: 'ATmega328P',
  mhz: 16,
  volts: 5,
  program: 32256,
  variables: 2048,
  eeprom: 1024,
  digital: { count: 14, range: '0 to 13' },
  pwm: { count: 6, pins: '3, 5, 6, 9, 10, 11' },
  analog: { count: 6, range: 'A0 to A5' },
  led: 13,
};
const NANO: BoardSpec = { ...ATMEGA328, program: 30720, analog: { count: 8, range: 'A0 to A7' } };

const SPECS: Record<string, BoardSpec> = {
  'arduino:avr:uno': ATMEGA328,
  'arduino:avr:nano:cpu=atmega328': NANO,
  'arduino:avr:nano:cpu=atmega328old': NANO,
  'arduino:avr:mega:cpu=atmega2560': {
    chip: 'ATmega2560',
    mhz: 16,
    volts: 5,
    program: 253952,
    variables: 8192,
    eeprom: 4096,
    digital: { count: 54, range: '0 to 53' },
    pwm: { count: 15, pins: '2 to 13, 44 to 46' },
    analog: { count: 16, range: 'A0 to A15' },
    led: 13,
  },
  'arduino:avr:leonardo': {
    chip: 'ATmega32U4',
    mhz: 16,
    volts: 5,
    program: 28672,
    variables: 2560,
    eeprom: 1024,
    digital: { count: 14, range: '0 to 13' },
    pwm: { count: 7, pins: '3, 5, 6, 9, 10, 11, 13' },
    analog: { count: 12, range: 'A0 to A11' },
    led: 13,
  },
};

export const boardSpec = (fqbn: string): BoardSpec | undefined => SPECS[fqbn];

export type Used = { used: number; max: number };
/** How much of the board's memory the last compiled program takes. */
export type MemoryUse = { program?: Used; variables?: Used };

/**
 * Reads arduino-cli's size summary, the two lines it prints after compiling:
 *   Sketch uses 924 bytes (2%) of program storage space. Maximum is 32256 bytes.
 *   Global variables use 9 bytes (0%) of dynamic memory, leaving 2039 bytes for local variables. Maximum is 2048 bytes.
 */
export function parseMemoryUse(output: string): MemoryUse | null {
  const read = (start: RegExp): Used | undefined => {
    const m = new RegExp(`${start.source} (\\d+) bytes[^\\n]*?Maximum is (\\d+) bytes`).exec(output);
    return m ? { used: Number(m[1]), max: Number(m[2]) } : undefined;
  };
  const program = read(/Sketch uses/);
  const variables = read(/Global variables use/);
  return program || variables ? { program, variables } : null;
}
