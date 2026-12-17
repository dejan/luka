#!/usr/bin/env bun
/**
 * Builds the Linux AppImage with the Arduino tools inside.
 *
 * Tauri makes AppImages with linuxdeploy, which goes through every program and
 * library in the app and rewrites them for the AppImage. It fails on the
 * bundled AVR toolchain, and would change those programs even when it didn't.
 * So the AppImage is made without the Arduino tools first, and they are added
 * afterwards, as they are, by unpacking the image and packing it again with
 * appimagetool.
 *
 *   bun run setup:arduino               # once
 *   bun run build:appimage              # for this computer
 *   bun run build:appimage --target x86_64-unknown-linux-gnu
 *
 * With TAURI_SIGNING_PRIVATE_KEY set, as in the release build, it also writes the
 * signature the updater checks (<image>.sig).
 */
import { $ } from 'bun';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fixAppImageIcons } from './appimage-icons';

const APPIMAGETOOL = 'https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-x86_64.AppImage';

const root = path.resolve(import.meta.dir, '..');
const tauriDir = path.join(root, 'src-tauri');
const arduinoData = path.join(tauriDir, 'resources', 'arduino-data');
const { productName, version }: { productName: string; version: string } = await Bun.file(path.join(tauriDir, 'tauri.conf.json')).json();

const args = process.argv.slice(2);
const targetArg = args.indexOf('--target');
const target = targetArg >= 0 ? args[targetArg + 1] : undefined;
const bundleDir = path.join(tauriDir, 'target', ...(target ? [target] : []), 'release', 'bundle', 'appimage');

if (!existsSync(path.join(arduinoData, 'data'))) {
  throw new Error('The Arduino tools are missing. Run `bun run setup:arduino` first.');
}

// Neither linuxdeploy nor appimagetool needs FUSE this way, so it works in CI and containers.
process.env.APPIMAGE_EXTRACT_AND_RUN = '1';

// ── 1. The AppImage without the Arduino tools ─────────────────────────
console.log('▸ Building the AppImage without the Arduino tools');
rmSync(bundleDir, { recursive: true, force: true });
const noResources = JSON.stringify({ bundle: { resources: [] } });
await $`bun tauri build --bundles appimage --config ${noResources} ${target ? ['--target', target] : []}`.cwd(root);
const image = readdirSync(bundleDir).find((f) => f.endsWith('.AppImage'));
if (!image) throw new Error(`No AppImage was made in ${bundleDir}`);
const imagePath = path.join(bundleDir, image);

// ── 2. Unpack it and add the Arduino tools as they are ────────────────
const work = mkdtempSync(path.join(tmpdir(), 'luka-appimage-'));
try {
  console.log('▸ Adding the Arduino tools');
  await $`${imagePath} --appimage-extract`.cwd(work).quiet();
  const appDir = path.join(work, 'squashfs-root');
  // Where Tauri looks for resources inside an AppImage.
  const resources = path.join(appDir, 'usr', 'lib', productName);
  mkdirSync(resources, { recursive: true });
  cpSync(arduinoData, path.join(resources, 'arduino-data'), { recursive: true, verbatimSymlinks: true });

  // Tauri files the larger icons where desktops don't find them.
  const icons = fixAppImageIcons(appDir);
  console.log(`▸ Icons: ${icons.sizes.map((s) => `${s} px`).join(', ')}; main ${icons.main}`);

  // Unpacking leaves folders readable only by their owner; everyone who runs the app needs them.
  await $`chmod -R a+rX ${appDir}`;

  // ── 3. Pack it again ────────────────────────────────────────────────
  console.log('▸ Packing the AppImage');
  const tool = path.join(work, 'appimagetool');
  const res = await fetch(APPIMAGETOOL);
  if (!res.ok) throw new Error(`Download failed (${res.status}): ${APPIMAGETOOL}`);
  await Bun.write(tool, res);
  chmodSync(tool, 0o755);
  rmSync(imagePath);
  // A signature Tauri made in step 1 is for the image without the tools.
  rmSync(`${imagePath}.sig`, { force: true });
  await $`${tool} --no-appstream ${appDir} ${imagePath}`.env({ ...process.env, ARCH: 'x86_64' });
} finally {
  rmSync(work, { recursive: true, force: true });
}

// ── 4. Sign it for the updater (docs/updates.md), when the release build has the key ──
if (process.env.TAURI_SIGNING_PRIVATE_KEY) {
  console.log('▸ Signing the AppImage for the updater');
  // Bound to the version, so a tampered latest.json can't offer it as another one.
  await $`bun tauri signer sign --app-version ${version} ${imagePath}`.cwd(root).quiet();
}
console.log(`✔ ${path.relative(root, imagePath)}`);
