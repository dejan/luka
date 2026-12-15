/**
 * Everything that talks to the computer: USB ports, arduino-cli, the serial
 * monitor and project files. In the Tauri desktop app this calls the Rust
 * side; in a plain browser (`bun run dev`) it falls back to what a browser
 * can do, so the block editor is still usable for UI work.
 */
import type { UnlistenFn } from '@tauri-apps/api/event';

export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export type Port = {
  address: string;
  label: string;
  /** Board name if arduino-cli recognised it, e.g. "Arduino Uno". */
  boardName?: string;
  fqbn?: string;
  /**
   * The USB ids name this very board. False for a clone's USB chip: `fqbn` is then only
   * the likeliest board, and the first upload finds out (src/lib/detect.ts).
   */
  exact?: boolean;
};

export type CompileResult = { success: boolean; output: string };
/** A compile for the virtual Arduino: the machine code too, when it worked. */
export type BuildResult = CompileResult & { hex: string | null };

export const BOARDS = [
  { fqbn: 'arduino:avr:uno', name: 'Arduino Uno' },
  { fqbn: 'arduino:avr:nano:cpu=atmega328', name: 'Arduino Nano' },
  { fqbn: 'arduino:avr:nano:cpu=atmega328old', name: 'Arduino Nano (old bootloader)' },
  { fqbn: 'arduino:avr:mega:cpu=atmega2560', name: 'Arduino Mega 2560' },
  { fqbn: 'arduino:avr:leonardo', name: 'Arduino Leonardo' },
] as const;

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

async function listen<T>(event: string, handler: (payload: T) => void): Promise<UnlistenFn> {
  const { listen } = await import('@tauri-apps/api/event');
  return listen<T>(event, (e) => handler(e.payload));
}

const NOT_DESKTOP = 'Uploading to a board needs the Luka desktop app.';

export async function listPorts(): Promise<Port[]> {
  if (!isDesktop) return [];
  return invoke<Port[]>('list_ports');
}

/** Compiles the sketch, and uploads it when a port is given. Output lines stream to onLine. */
export async function compileSketch(
  code: string,
  fqbn: string,
  port: string | null,
  onLine: (line: string) => void,
): Promise<CompileResult> {
  if (!isDesktop) throw new Error(NOT_DESKTOP);
  const unlisten = await listen<string>('cli-output', onLine);
  try {
    return await invoke<CompileResult>('compile_sketch', { code, fqbn, port });
  } finally {
    unlisten();
  }
}

/**
 * Compiles the sketch without uploading it or reporting its output, to learn how much
 * of the board's memory it takes. One at a time: they share a build folder.
 */
export function measureSketch(code: string, fqbn: string): Promise<CompileResult> {
  if (!isDesktop) return Promise.reject(new Error(NOT_DESKTOP));
  const run = measuring.then(() => invoke<CompileResult>('measure_sketch', { code, fqbn }));
  measuring = run.catch(() => undefined);
  return run;
}
let measuring: Promise<unknown> = Promise.resolve();

/**
 * Compiles the sketch for the virtual Arduino (an Uno) and returns the machine code it runs.
 * In the desktop app this is the bundled arduino-cli. Under `bun run dev` the dev server does
 * it, if it can find arduino-cli (see vite.config.ts).
 */
export async function buildSketch(code: string, fqbn = 'arduino:avr:uno'): Promise<BuildResult> {
  if (isDesktop) return invoke<BuildResult>('build_sketch', { code, fqbn });
  if (!import.meta.env?.DEV) throw new Error('Running C++ on the virtual Arduino needs the Luka desktop app.');
  const res = await fetch('/__luka/build', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code, fqbn }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

/** True where C++ can be compiled for the virtual Arduino. */
export const canBuild = isDesktop || !!import.meta.env?.DEV;

export async function arduinoVersion(): Promise<string | null> {
  if (!isDesktop) return null;
  try {
    return await invoke<string>('arduino_cli_version');
  } catch {
    return null;
  }
}

// ── USB port permission (Linux) ───────────────────────────────────────

/** Whether Luka may open a board's port. Linux keeps USB ports to one group (src-tauri/src/port_access.rs). */
export type PortAccess = {
  ok: boolean;
  /** The group that may open the port, when Luka can't, e.g. "dialout" (or "uucp" on Arch). */
  group: string | null;
  /** The user joined that group, but only programs started after their next login count it. */
  needsRestart: boolean;
};

export async function portAccess(port: string): Promise<PortAccess> {
  if (!isDesktop) return { ok: true, group: null, needsRestart: false };
  try {
    return await invoke<PortAccess>('port_access', { port });
  } catch {
    return { ok: true, group: null, needsRestart: false };
  }
}
/** Adds the user to `group` after a password prompt. Rejects with what went wrong. */
export async function grantPortAccess(group: string) {
  if (!isDesktop) return;
  await invoke('grant_port_access', { group });
}

// ── Serial monitor ────────────────────────────────────────────────────

export async function serialOpen(port: string, baud: number) {
  if (!isDesktop) throw new Error(NOT_DESKTOP);
  await invoke('serial_open', { port, baud });
}
export async function serialClose() {
  if (!isDesktop) return;
  await invoke('serial_close');
}
export async function serialWrite(data: string) {
  if (!isDesktop) return;
  await invoke('serial_write', { data });
}
export function onSerialData(handler: (text: string) => void) {
  return isDesktop ? listen<string>('serial-data', handler) : Promise.resolve(() => {});
}
export function onSerialClosed(handler: (reason: string) => void) {
  return isDesktop ? listen<string>('serial-closed', handler) : Promise.resolve(() => {});
}

export async function confirmDialog(message: string): Promise<boolean> {
  if (!isDesktop) return window.confirm(message);
  const { ask } = await import('@tauri-apps/plugin-dialog');
  return ask(message, { title: 'Luka', kind: 'warning' });
}

export async function alertDialog(message: string): Promise<void> {
  if (!isDesktop) return window.alert(message);
  const { message: show } = await import('@tauri-apps/plugin-dialog');
  await show(message, { title: 'Luka', kind: 'info' });
}

/** Opens a web page in the person's browser, not in the app's window. */
export async function openUrl(url: string) {
  if (!isDesktop) {
    window.open(url, '_blank', 'noopener');
    return;
  }
  const { open } = await import('@tauri-apps/plugin-shell');
  await open(url);
}
