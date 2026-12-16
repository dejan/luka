/**
 * Linux: the window has no title bar (src-tauri/src/lib.rs) and is see-through
 * (tauri.linux.conf.json), so the page rounds its own corners, as GNOME and KDE round other
 * apps' windows, and draws a hairline round the edge. A maximised or full-screen window is
 * square, as theirs are (index.css: html.linux-window, html.window-filled).
 */
import { isDesktop } from '@/lib/backend';

export const isLinuxDesktop = isDesktop && navigator.userAgent.includes('Linux');

export function installLinuxWindow() {
  if (!isLinuxDesktop) return;
  const root = document.documentElement;
  // Hidden until the app has laid itself out: the window is shown before that (App.tsx).
  root.classList.add('linux-window', 'linux-starting');
  void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
    const win = getCurrentWindow();
    const check = async () => {
      const [maximized, fullscreen] = await Promise.all([win.isMaximized(), win.isFullscreen()]);
      root.classList.toggle('window-filled', maximized || fullscreen);
    };
    await check();
    await win.onResized(() => void check());
  });
}
