/**
 * What to tell someone whose computer keeps Luka from the board's USB port, and what to
 * do about it. Only Linux does that (src-tauri/src/port_access.rs).
 */
import type { PortAccess } from './backend';

/** The command that does by hand what the Allow button does. */
export const joinCommand = (group: string) => `sudo usermod -aG ${group} $USER`;

const RESTART = 'Restart your computer (or log out and back in), then try again.';

/** Why the port can't be opened, for a port that can't: what Linux asks for, and what Allow does to get it. */
export function accessMessage(access: PortAccess): string {
  const group = access.group ?? 'dialout';
  if (access.needsRestart)
    return `Your account is in the "${group}" group now, which Linux asks for to use USB ports, but it only counts after a restart. ${RESTART}`;
  return (
    `Linux lets only accounts in the "${group}" group use USB ports, and yours isn't in it yet. ` +
    'Allow adds it: your computer asks for your password because changing groups needs an administrator. ' +
    'Or copy the command and run it in a terminal yourself.'
  );
}

/** After the command was copied, to run by hand. */
export function copiedMessage(group: string): string {
  return `Copied. In a terminal, paste and run it: ${joinCommand(group)}. Then restart your computer (or log out and back in).`;
}

/** After the Allow button worked. */
export const grantedMessage = `Done. ${RESTART}`;

/** After the Allow button didn't work: the same thing, by hand. */
export function grantFailedMessage(reason: string, group: string): string {
  const said = reason.trim().replace(/\.?$/, '.');
  return `${said} In a terminal, run: ${joinCommand(group)}  Then restart your computer.`;
}
