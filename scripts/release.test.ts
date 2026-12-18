import { expect, test } from 'bun:test';
import { manifest, PLATFORMS, releaseVersion } from './release';

test('a release build is numbered after its build', () => {
  expect(releaseVersion('0.1.0', 42)).toBe('0.1.42');
  expect(releaseVersion('1.2.3', 7)).toBe('1.2.7');
  expect(() => releaseVersion('0.1', 1)).toThrow();
  expect(() => releaseVersion('0.1.0', Number.NaN)).toThrow();
  expect(() => releaseVersion('0.1.0', 0)).toThrow();
});

const files = [
  'Luka_0.1.42_aarch64.app.tar.gz',
  'Luka_0.1.42_x64.app.tar.gz',
  'Luka_0.1.42_x64-setup.exe',
  'Luka_0.1.42_amd64.AppImage',
  'Luka_0.1.42_amd64.deb',
];
const sigs = (names: string[]) => Object.fromEntries(names.map((f) => [`${f}.sig`, `sig of ${f}\n`]));
const base = 'https://github.com/dejan/luka/releases/download/latest/';

test('latest.json names each kind of install’s file and signature', () => {
  const m = manifest('0.1.42', { ...sigs(files), ...sigs(['Luka_0.1.41_amd64.deb']) }, base, 'Built from abc1234.', new Date('2026-12-17T15:00:00.123Z'));
  expect(m.version).toBe('0.1.42');
  expect(m.pub_date).toBe('2026-12-17T15:00:00Z');
  expect(Object.keys(m.platforms).sort()).toEqual(PLATFORMS.map(([p]) => p).sort());
  expect(m.platforms['darwin-aarch64']).toEqual({ url: `${base}Luka_0.1.42_aarch64.app.tar.gz`, signature: 'sig of Luka_0.1.42_aarch64.app.tar.gz' });
  expect(m.platforms['linux-x86_64'].url).toBe(`${base}Luka_0.1.42_amd64.AppImage`);
  expect(m.platforms['linux-x86_64-deb'].url).toBe(`${base}Luka_0.1.42_amd64.deb`);
  expect(m.platforms['windows-x86_64'].url).toBe(`${base}Luka_0.1.42_x64-setup.exe`);
});

test('a build missing an install is never offered', () => {
  expect(() => manifest('0.1.42', sigs(files.slice(1)), base, '', new Date())).toThrow(/aarch64\.app\.tar\.gz/);
  // An older build's files don't stand in for this one's.
  expect(() => manifest('0.1.43', sigs(files), base, '', new Date())).toThrow();
});
