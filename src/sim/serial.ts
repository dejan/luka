/** "send to computer" text from the virtual Arduino, for the Serial Monitor. */
const listeners = new Set<(text: string) => void>();

export function sendSimSerial(text: string) {
  for (const l of listeners) l(text);
}

export function onSimSerial(listener: (text: string) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Text typed in the message box, for the virtual Arduino. */
const inputs = new Set<(text: string) => void>();

export function sendToSim(text: string) {
  for (const l of inputs) l(text);
}

export function onSimInput(listener: (text: string) => void) {
  inputs.add(listener);
  return () => {
    inputs.delete(listener);
  };
}
