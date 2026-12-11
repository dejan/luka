/** Turns arduino-cli output into a short, kid-friendly explanation. */
export function explainFailure(output: string): string {
  const text = output.toLowerCase();
  if (text.includes('not in sync') || text.includes('programmer is not responding'))
    return "The Arduino didn't answer. Check the board and port in the menu next to Upload, then try again.";
  if (text.includes('access is denied') || text.includes('resource busy') || text.includes('permission denied'))
    return 'Another program is using the Arduino. Close the other program (or the Serial Monitor) and try again.';
  if (text.includes('no such file or directory') && text.includes('/dev/'))
    return 'The Arduino was unplugged. Plug it back in and press Upload again.';
  if (text.includes('could not open port') || text.includes("can't open device"))
    return "The Arduino's port couldn't be opened. Unplug it, plug it back in and try again.";
  if (text.includes('multiple definition of `__vector_7') || text.includes("multiple definition of '__vector_7"))
    return "The IR remote and sound blocks can't be used in the same program, because they need the same timer inside the Arduino. Remove one of them.";
  if (text.includes('sketch too big') || text.includes('text section exceeds'))
    return 'The program is too big for this board. Try removing some blocks.';
  if (text.includes('error:')) return 'The program has a mistake the Arduino could not understand. Press Details to see what went wrong.';
  return 'Something went wrong. Press Details to see what happened.';
}
