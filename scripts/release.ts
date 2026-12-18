#!/usr/bin/env bun
/**
 * The release build's part in keeping Luka up to date (docs/updates.md). The Build workflow
 * runs it; nothing here is needed on your own computer.
 *
 *   bun scripts/release.ts version <build number> [--write] [--updater]
 *     Prints the version a release build gets: tauri.conf.json's major.minor and the build
 *     number, so every build from main is newer than the one before. --write puts it into
 *     tauri.conf.json, and --updater has Tauri sign the update bundles too.
 *
 *   bun scripts/release.ts manifest <version> <folder of .sig files> <download url> [notes]
 *     Prints latest.json: which file each kind of install downloads, and its signature.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** tauri.conf.json's version with the patch number swapped for the build number. */
export function releaseVersion(base: string, build: number): string {
  const m = base.match(/^(\d+)\.(\d+)\.\d+/);
  if (!m) throw new Error(`"${base}" is not a version like 0.1.0`);
  if (!Number.isInteger(build) || build < 1) throw new Error(`"${build}" is not a build number`);
  return `${m[1]}.${m[2]}.${build}`;
}

/**
 * The updater's name for each kind of install, and the end of its file's name. The file
 * names are Tauri's, except the Mac update bundles, which the workflow names like the disk
 * images so the two Macs' don't clash. A Debian install looks for `linux-x86_64-deb` first;
 * the AppImage takes plain `linux-x86_64`.
 */
export const PLATFORMS: [platform: string, ending: string][] = [
  ['darwin-aarch64', '_aarch64.app.tar.gz'],
  ['darwin-x86_64', '_x64.app.tar.gz'],
  ['windows-x86_64', '_x64-setup.exe'],
  ['linux-x86_64', '_amd64.AppImage'],
  ['linux-x86_64-deb', '_amd64.deb'],
];

export type Manifest = {
  version: string;
  notes: string;
  pub_date: string;
  platforms: Record<string, { url: string; signature: string }>;
};

/**
 * latest.json for the files of one version. `sigs` maps a signature file's name to what is
 * in it. Every kind of install must be there, so a build that lost one is never offered.
 */
export function manifest(version: string, sigs: Record<string, string>, baseUrl: string, notes: string, date: Date): Manifest {
  const platforms: Manifest['platforms'] = {};
  const missing: string[] = [];
  for (const [platform, ending] of PLATFORMS) {
    const sig = Object.keys(sigs).find((name) => name.includes(`_${version}_`) && name.endsWith(`${ending}.sig`));
    if (!sig) {
      missing.push(`*_${version}${ending}`);
      continue;
    }
    const file = sig.slice(0, -'.sig'.length);
    platforms[platform] = { url: `${baseUrl.replace(/\/$/, '')}/${encodeURIComponent(file)}`, signature: sigs[sig].trim() };
  }
  if (missing.length) throw new Error(`No signed update for: ${missing.join(', ')}`);
  return { version, notes, pub_date: date.toISOString().replace(/\.\d{3}Z$/, 'Z'), platforms };
}

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  const conf = path.resolve(import.meta.dir, '..', 'src-tauri', 'tauri.conf.json');
  if (command === 'version') {
    const config = JSON.parse(readFileSync(conf, 'utf8'));
    const version = releaseVersion(config.version, Number(args[0]));
    if (args.includes('--write')) {
      config.version = version;
      if (args.includes('--updater')) config.bundle.createUpdaterArtifacts = true;
      writeFileSync(conf, `${JSON.stringify(config, null, 2)}\n`);
    }
    console.log(version);
  } else if (command === 'manifest') {
    const [version, dir, baseUrl, notes = ''] = args;
    if (!version || !dir || !baseUrl) throw new Error('Usage: release.ts manifest <version> <folder> <download url> [notes]');
    const sigs = Object.fromEntries(
      readdirSync(dir)
        .filter((f) => f.endsWith('.sig'))
        .map((f) => [f, readFileSync(path.join(dir, f), 'utf8')]),
    );
    console.log(JSON.stringify(manifest(version, sigs, baseUrl, notes, new Date()), null, 2));
  } else {
    throw new Error('Usage: release.ts version <build number> [--write] [--updater] | manifest <version> <folder> <download url> [notes]');
  }
}
