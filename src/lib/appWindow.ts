/**
 * The desktop app's window starts hidden (tauri.conf.json) and is shown here, once the app
 * has laid itself out: nothing blank or light shows first, and it opens where it was left.
 */
import { isDesktop } from '@/lib/backend';
import { isLinuxDesktop } from '@/lib/linuxWindow';

/** The page's own background, for the window behind it: what shows while the window resizes. */
function pageBackground(): [number, number, number] | null {
  const [r, g, b] = getComputedStyle(document.body).backgroundColor.match(/\d+(\.\d+)?/g)?.map(Number) ?? [];
  return [r, g, b].every((n) => Number.isFinite(n)) ? [r, g, b] : null;
}

async function current() {
  const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
  return getCurrentWebviewWindow();
}

/**
 * Gives the window the page's background, light or dark. Not on Linux, where the window stays
 * see-through so the page's rounded corners show (src/lib/linuxWindow.ts).
 */
export async function matchWindowBackground() {
  if (!isDesktop || isLinuxDesktop) return;
  const color = pageBackground();
  if (color) await (await current()).setBackgroundColor(color).catch(() => {});
}

/** Shows the window. Once is enough; later calls do nothing. */
export async function showWindow() {
  if (!isDesktop || shown) return;
  shown = true;
  await matchWindowBackground();
  await (await current()).show().catch(() => {});
}
let shown = false;
