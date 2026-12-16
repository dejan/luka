/**
 * Puts the app icon where Linux desktops and AppImage installers look for it.
 *
 * Tauri files a 256 px icon named `…@2x.png` under `hicolor/256x256@2`, which
 * means a 512 px icon at double scale, so icon themes skip it. And the
 * AppImage's top-level icon and `.DirIcon` are a chain of symlinks to the
 * 128 px one, which some installers can't follow. This moves every icon to the
 * folder for its real size and makes the top-level icon and `.DirIcon` real
 * copies of the largest one, as the AppImage spec asks.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';

/** Width and height of a PNG, from its header. */
function pngSize(file: string): [number, number] {
  const header = readFileSync(file).subarray(0, 24);
  if (header.toString('latin1', 1, 4) !== 'PNG') throw new Error(`Not a PNG: ${file}`);
  return [header.readUInt32BE(16), header.readUInt32BE(20)];
}

export function fixAppImageIcons(appDir: string) {
  const desktopFile = readdirSync(appDir).find((f) => f.endsWith('.desktop'));
  if (!desktopFile) throw new Error(`No .desktop file in ${appDir}`);
  const desktop = readFileSync(path.join(appDir, desktopFile), 'utf8');
  const iconName = desktop.match(/^Icon=(.+)$/m)?.[1].trim();
  if (!iconName) throw new Error(`No Icon= in ${desktopFile}`);

  // Each icon goes under the folder for its real size.
  const hicolor = path.join(appDir, 'usr', 'share', 'icons', 'hicolor');
  const icons = new Map<number, string>();
  for (const dir of readdirSync(hicolor)) {
    const file = path.join(hicolor, dir, 'apps', `${iconName}.png`);
    if (!existsSync(file)) continue;
    const [width, height] = pngSize(file);
    if (width !== height) continue;
    const dest = path.join(hicolor, `${width}x${width}`, 'apps', `${iconName}.png`);
    if (dest !== file) {
      if (icons.has(width)) {
        rmSync(file);
      } else {
        mkdirSync(path.dirname(dest), { recursive: true });
        renameSync(file, dest);
      }
      rmSync(path.join(hicolor, dir), { recursive: true, force: true });
    }
    icons.set(width, dest);
  }
  if (icons.size === 0) throw new Error(`No ${iconName}.png icons in ${hicolor}`);

  // The top-level icon and .DirIcon as real files; 256 px is what the spec asks for.
  const sizes = [...icons.keys()].sort((a, b) => a - b);
  const main = icons.get(sizes.find((s) => s >= 256) ?? sizes[sizes.length - 1])!;
  for (const name of [`${iconName}.png`, '.DirIcon']) {
    rmSync(path.join(appDir, name), { force: true });
    copyFileSync(main, path.join(appDir, name));
  }
  return { iconName, sizes, main: path.relative(appDir, main) };
}
