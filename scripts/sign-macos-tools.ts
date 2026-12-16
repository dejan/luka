#!/usr/bin/env bun
/**
 * Signs every program and library in the bundled Arduino tools
 * (src-tauri/resources/arduino-data) with the Developer ID certificate, so
 * Apple's notary service accepts the app.
 *
 * Tauri signs the app itself and the arduino-cli sidecar, but not programs
 * among the resources, and notarization fails if any of them (avr-gcc,
 * avrdude, their libraries...) is unsigned. Each one gets the hardened
 * runtime and a secure timestamp, as notarization requires.
 *
 * Tauri runs this before it bundles (beforeBundleCommand). It does nothing
 * unless it runs on a Mac with APPLE_SIGNING_IDENTITY set, so unsigned builds
 * work as before.
 *
 *   APPLE_SIGNING_IDENTITY="Developer ID Application: …" bun run sign:macos-tools
 */
import { $ } from 'bun';
import { existsSync, lstatSync, openSync, readSync, closeSync, readdirSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dir, '..');
const arduinoData = path.join(root, 'src-tauri', 'resources', 'arduino-data');
const identity = process.env.APPLE_SIGNING_IDENTITY;

if (process.platform !== 'darwin' || !identity) {
  if (process.platform === 'darwin') console.log('▸ APPLE_SIGNING_IDENTITY is not set; the Arduino tools stay unsigned.');
  process.exit(0);
}
if (!existsSync(arduinoData)) {
  throw new Error('The Arduino tools are missing. Run `bun run setup:arduino` first.');
}

/** Whether the file starts like a Mach-O program or library (thin or universal). */
function isMachO(file: string) {
  const fd = openSync(file, 'r');
  const head = Buffer.alloc(8);
  const read = readSync(fd, head, 0, 8, 0);
  closeSync(fd);
  if (read < 8) return false;
  const magic = head.readUInt32BE(0);
  if ([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe].includes(magic)) return true;
  // Universal binaries share 0xcafebabe with Java class files; a universal
  // binary holds only a few architectures, a class file's version is much larger.
  if (magic === 0xcafebabe) return head.readUInt32BE(4) < 20;
  return false;
}

function* files(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    const p = path.join(dir, entry);
    const stat = lstatSync(p);
    if (stat.isSymbolicLink()) continue;
    if (stat.isDirectory()) yield* files(p);
    else if (stat.isFile()) yield p;
  }
}

const toSign = [...files(arduinoData)].filter(isMachO);
console.log(`▸ Signing ${toSign.length} Arduino tools with "${identity}"`);
for (const file of toSign) {
  await $`codesign --force --options runtime --timestamp --sign ${identity} ${file}`.quiet();
}
console.log('✔ The Arduino tools are signed.');
