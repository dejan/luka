#!/usr/bin/env bun
/**
 * Downloads arduino-cli and installs everything Luka needs to compile
 * and upload offline, so it can be bundled into the desktop app:
 *
 *   src-tauri/binaries/arduino-cli-<target-triple>[.exe]   (Tauri sidecar)
 *   src-tauri/resources/arduino-data/data                  (AVR core + toolchain)
 *   src-tauri/resources/arduino-data/user/libraries        (Servo, LiquidCrystal, IRremote)
 *
 * The toolchain is platform specific, so run this on the OS you are building for.
 *
 *   bun run setup:arduino              # set up for this computer
 *   bun run setup:arduino --verify     # ...and compile every example sketch
 *   bun run setup:arduino --target x86_64-apple-darwin
 */
import { $ } from 'bun';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, chmodSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ARDUINO_CLI_VERSION = process.env.ARDUINO_CLI_VERSION ?? '1.2.2';
const AVR_CORE = 'arduino:avr@1.8.6';
const LIBRARIES = ['Servo@1.2.2', 'LiquidCrystal@1.0.7', 'IRremote@4.4.1'];

const root = path.resolve(import.meta.dir, '..');
const tauriDir = path.join(root, 'src-tauri');
const dataRoot = path.join(tauriDir, 'resources', 'arduino-data');

const args = process.argv.slice(2);
const targetArg = args.indexOf('--target');
const target = targetArg >= 0 ? args[targetArg + 1] : await hostTriple();
const verify = args.includes('--verify');

async function hostTriple() {
  const out = await $`rustc -vV`.text();
  const host = out.match(/^host: (.+)$/m)?.[1];
  if (!host) throw new Error('Could not work out the Rust target triple. Is Rust installed?');
  return host.trim();
}

function releaseAsset(triple: string) {
  const assets: Record<string, string> = {
    'aarch64-apple-darwin': 'macOS_ARM64.tar.gz',
    'x86_64-apple-darwin': 'macOS_64bit.tar.gz',
    'x86_64-pc-windows-msvc': 'Windows_64bit.zip',
    'x86_64-unknown-linux-gnu': 'Linux_64bit.tar.gz',
    'aarch64-unknown-linux-gnu': 'Linux_ARM64.tar.gz',
  };
  const asset = assets[triple];
  if (!asset) throw new Error(`No arduino-cli build for ${triple}`);
  return `https://downloads.arduino.cc/arduino-cli/arduino-cli_${ARDUINO_CLI_VERSION}_${asset}`;
}

const exe = target.includes('windows') ? '.exe' : '';
const sidecar = path.join(tauriDir, 'binaries', `arduino-cli-${target}${exe}`);

// ── 1. arduino-cli binary ──────────────────────────────────────────────
console.log(`▸ arduino-cli ${ARDUINO_CLI_VERSION} for ${target}`);
const work = mkdtempSync(path.join(tmpdir(), 'luka-'));
try {
  const url = releaseAsset(target);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status}): ${url}`);
  const archive = path.join(work, path.basename(url));
  await Bun.write(archive, res);
  const extracted = path.join(work, 'x');
  mkdirSync(extracted);
  // bsdtar (macOS, Windows 10+) reads zip and tar.gz alike.
  await $`tar -xf ${archive} -C ${extracted}`;
  mkdirSync(path.dirname(sidecar), { recursive: true });
  copyFileSync(path.join(extracted, `arduino-cli${exe}`), sidecar);
  if (!exe) chmodSync(sidecar, 0o755);
  console.log(`  → ${path.relative(root, sidecar)}`);

  // ── 2. AVR core + libraries ──────────────────────────────────────────
  rmSync(dataRoot, { recursive: true, force: true });
  const env = {
    ...process.env,
    ARDUINO_DIRECTORIES_DATA: path.join(dataRoot, 'data'),
    ARDUINO_DIRECTORIES_USER: path.join(dataRoot, 'user'),
    // Downloads stay out of the bundle.
    ARDUINO_DIRECTORIES_DOWNLOADS: path.join(work, 'downloads'),
    ARDUINO_UPDATER_ENABLE_NOTIFICATION: 'false',
  };
  const cli = (...a: string[]) => $`${sidecar} ${a}`.env(env);

  console.log(`▸ Installing ${AVR_CORE}`);
  await cli('core', 'update-index');
  await cli('core', 'install', AVR_CORE);
  console.log(`▸ Installing libraries: ${LIBRARIES.join(', ')}`);
  await cli('lib', 'update-index');
  await cli('lib', 'install', ...LIBRARIES);
  // The indexes are only needed for installing; keep the cores' one so
  // arduino-cli can still resolve the installed platform offline.
  for (const f of readdirSync(path.join(dataRoot, 'data'))) {
    if (f.startsWith('library_index')) rmSync(path.join(dataRoot, 'data', f));
  }

  // ── 3. Optional: compile every example ───────────────────────────────
  if (verify) {
    console.log('▸ Compiling example sketches');
    const { sketchesForVerification } = await import('./sketches');
    const sketches = await sketchesForVerification();
    for (const [name, code] of Object.entries(sketches)) {
      const dir = path.join(work, 'sketches', name);
      mkdirSync(dir, { recursive: true });
      await Bun.write(path.join(dir, `${name}.ino`), code);
      for (const fqbn of ['arduino:avr:uno', 'arduino:avr:mega:cpu=atmega2560']) {
        process.stdout.write(`  ${name} (${fqbn}) … `);
        await cli('compile', '--fqbn', fqbn, '--no-color', dir).quiet();
        console.log('ok');
      }
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (!existsSync(path.join(dataRoot, 'data', 'packages', 'arduino', 'hardware', 'avr'))) {
  throw new Error('The AVR core did not install.');
}

// arduinoOTA uploads over Wi-Fi, which Luka doesn't use. Its macOS build is
// made with an SDK older than 10.9, so Apple's notary service rejects any app
// that contains it, and it can't be fixed by signing. A stand-in script keeps
// the tool "installed" for arduino-cli.
if (target.includes('apple-darwin')) {
  const otaDir = path.join(dataRoot, 'data', 'packages', 'arduino', 'tools', 'arduinoOTA');
  for (const version of existsSync(otaDir) ? readdirSync(otaDir) : []) {
    const bin = path.join(otaDir, version, 'bin', 'arduinoOTA');
    if (!existsSync(bin)) continue;
    await Bun.write(bin, '#!/bin/sh\necho "Luka does not support uploading over the network." >&2\nexit 1\n');
    chmodSync(bin, 0o755);
    console.log(`  → replaced ${path.relative(root, bin)} with a stand-in`);
  }
}
console.log('✔ Arduino tools are ready to bundle.');
