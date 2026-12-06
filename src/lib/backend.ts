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
};

export type CompileResult = { success: boolean; output: string };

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

const NOT_DESKTOP = 'Uploading to a board needs the Diagrammatic desktop app.';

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

export async function arduinoVersion(): Promise<string | null> {
  if (!isDesktop) return null;
  try {
    return await invoke<string>('arduino_cli_version');
  } catch {
    return null;
  }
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

// ── Project files ─────────────────────────────────────────────────────

const FILTERS = [{ name: 'Diagrammatic project', extensions: ['diagram', 'json'] }];

/** Saves text to a file. Returns the path (desktop) or null if cancelled. */
export async function saveFile(contents: string, suggestedName: string, path?: string | null) {
  if (!isDesktop) {
    const blob = new Blob([contents], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = suggestedName;
    a.click();
    URL.revokeObjectURL(a.href);
    return suggestedName;
  }
  let target = path ?? null;
  if (!target) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    target = await save({ defaultPath: suggestedName, filters: FILTERS });
    if (!target) return null;
  }
  await invoke('write_text_file', { path: target, contents });
  return target;
}

export async function openFile(): Promise<{ path: string; contents: string } | null> {
  if (!isDesktop) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.diagram,.json';
      input.onchange = async () => {
        const file = input.files?.[0];
        resolve(file ? { path: file.name, contents: await file.text() } : null);
      };
      input.click();
    });
  }
  const { open } = await import('@tauri-apps/plugin-dialog');
  const path = await open({ multiple: false, directory: false, filters: FILTERS });
  if (!path || Array.isArray(path)) return null;
  const contents = await invoke<string>('read_text_file', { path });
  return { path, contents };
}

export async function confirmDialog(message: string): Promise<boolean> {
  if (!isDesktop) return window.confirm(message);
  const { ask } = await import('@tauri-apps/plugin-dialog');
  return ask(message, { title: 'Diagrammatic', kind: 'warning' });
}

// ── Live mode ─────────────────────────────────────────────────────────

/** Opens the port for binary traffic (Firmata). Bytes arrive through onSerialBytes. */
export async function serialOpenBinary(port: string, baud: number) {
  if (!isDesktop) throw new Error(NOT_DESKTOP);
  await invoke('serial_open', { port, baud, binary: true });
}
export async function serialWriteBytes(data: number[]) {
  await invoke('serial_write_bytes', { data });
}
export function onSerialBytes(handler: (bytes: number[]) => void) {
  return isDesktop ? listen<number[]>('serial-bytes', handler) : Promise.resolve(() => {});
}

/** Uploads StandardFirmata so Live mode can talk to the board. */
export async function uploadFirmata(fqbn: string, port: string, onLine: (line: string) => void) {
  if (!isDesktop) throw new Error(NOT_DESKTOP);
  const unlisten = await listen<string>('cli-output', onLine);
  try {
    return await invoke<CompileResult>('upload_firmata', { fqbn, port });
  } finally {
    unlisten();
  }
}
