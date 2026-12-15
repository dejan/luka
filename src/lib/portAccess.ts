/**
 * What to tell someone whose computer keeps Luka from the board's USB port, and what to
 * do about it. Only Linux does that (src-tauri/src/port_access.rs).
 */
import type { PortAccess } from './backend';

/** The command that does by hand what the Allow button does. */
export const joinCommand = (group: string) => `sudo usermod -aG ${group} $USER`;

const RESTART = 'Restart your computer (or log out and back in), then try again.';

/** Why the port can't be opened, for a port that can't. */
export function accessMessage(access: PortAccess): string {
  if (access.needsRestart) return `Your computer lets Luka use the USB port now, but only after a restart. ${RESTART}`;
  return "Your computer doesn't let Luka use the USB port yet. Press Allow and type your password.";
}

/** After the Allow button worked. */
export const grantedMessage = `Done. ${RESTART}`;

/** After the Allow button didn't work: the same thing, by hand. */
export function grantFailedMessage(reason: string, group: string): string {
  const said = reason.trim().replace(/\.?$/, '.');
  return `${said} In a terminal, run: ${joinCommand(group)}  Then restart your computer.`;
}
