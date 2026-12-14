/**
 * What an IR receiver's output pin does when a remote button is pressed (NEC protocol,
 * the one the kit remotes use): low while it sees the remote's light, high otherwise.
 * Each step is how long the pin stays at that level, in microseconds.
 */
export type IrStep = { high: boolean; us: number };

export function necSteps(command: number, address = 0x00): IrStep[] {
  const steps: IrStep[] = [
    { high: false, us: 9000 },
    { high: true, us: 4500 },
  ];
  const a = address & 0xff;
  const c = command & 0xff;
  const bytes = [a, ~a & 0xff, c, ~c & 0xff];
  for (const byte of bytes) {
    for (let bit = 0; bit < 8; bit++) {
      steps.push({ high: false, us: 562 });
      steps.push({ high: true, us: (byte >> bit) & 1 ? 1687 : 562 });
    }
  }
  steps.push({ high: false, us: 562 });
  return steps;
}
