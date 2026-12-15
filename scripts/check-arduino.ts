#!/usr/bin/env bun
/**
 * Runs before `bun run dev` (and so before `bun tauri dev`): makes sure the
 * Arduino tools that `bun run setup:arduino` set up have every library on the
 * list in arduino-libraries.ts. A checkout set up before a library was added
 * would otherwise fail to compile programs that use it ("Adafruit_NeoPixel.h:
 * No such file or directory"). Missing ones are installed; nothing else is
 * downloaded. It never stops the dev server: a problem is only reported.
 */
import { $ } from 'bun';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { LIBRARIES } from './arduino-libraries';

const root = path.resolve(import.meta.dir, '..');
const dataRoot = path.join(root, 'src-tauri', 'resources', 'arduino-data');
const binaries = path.join(root, 'src-tauri', 'binaries');

/** "Adafruit NeoPixel@1.16.0" → name and version. */
const parse = (lib: string) => {
  const at = lib.lastIndexOf('@');
  return { name: lib.slice(0, at), version: lib.slice(at + 1) };
};

/** The libraries in the list that aren't installed at their version, from `lib list --format json`. */
export function missingLibraries(listJson: string, wanted = LIBRARIES): string[] {
  let installed: { name?: string; version?: string }[] = [];
  try {
    const data = JSON.parse(listJson);
    const rows = Array.isArray(data) ? data : (data.installed_libraries ?? []);
    installed = rows.map((r: { library?: { name?: string; version?: string } }) => r.library ?? {});
  } catch {
    // Unreadable: treat everything as missing, installing is harmless.
  }
  return wanted.filter((lib) => {
    const { name, version } = parse(lib);
    return !installed.some((i) => i.name === name && i.version === version);
  });
}

async function main() {
  const sidecar = existsSync(binaries) ? readdirSync(binaries).find((f) => f.startsWith('arduino-cli-')) : undefined;
  if (!sidecar || !existsSync(path.join(dataRoot, 'data'))) {
    console.warn('⚠ The Arduino tools aren\'t set up, so Upload and C++ projects won\'t work. Run: bun run setup:arduino');
    return;
  }
  const env = {
    ...process.env,
    ARDUINO_DIRECTORIES_DATA: path.join(dataRoot, 'data'),
    ARDUINO_DIRECTORIES_USER: path.join(dataRoot, 'user'),
    ARDUINO_UPDATER_ENABLE_NOTIFICATION: 'false',
  };
  const cli = (...a: string[]) => $`${path.join(binaries, sidecar)} ${a}`.env(env).quiet();
  const missing = missingLibraries((await cli('lib', 'list', '--format', 'json')).stdout.toString());
  if (missing.length === 0) return;
  console.log(`▸ Installing Arduino libraries Luka now needs: ${missing.join(', ')}`);
  try {
    await cli('lib', 'update-index');
    await cli('lib', 'install', ...missing);
  } finally {
    // As in setup-arduino.ts: the library index is only needed for installing.
    for (const f of readdirSync(path.join(dataRoot, 'data'))) {
      if (f.startsWith('library_index')) rmSync(path.join(dataRoot, 'data', f));
    }
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (e) {
    console.warn(`⚠ Couldn't check the Arduino libraries (${e instanceof Error ? e.message.split('\n')[0] : e}). If a program can't find a library, run: bun run setup:arduino`);
  }
}
