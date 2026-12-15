/**
 * Linux: dragging the window by the app's top bars (data-tauri-drag-region) goes through
 * src-tauri/src/window_drag.rs instead of Tauri's own script, which leaves the page taking the
 * mouse button for still held once the drag ends, so the next click on a picker is lost.
 *
 * Only a single press on a drag region itself is taken here, as Tauri's script does for a bare
 * data-tauri-drag-region; a double click is still Tauri's, which maximises the window.
 */
import { isDesktop } from '@/lib/backend';

export function installWindowDrag() {
  if (!isDesktop || !navigator.userAgent.includes('Linux')) return;
  // On the window, while capturing: before Tauri's own listener on the document.
  window.addEventListener(
    'mousedown',
    (e) => {
      const target = e.target;
      if (e.button !== 0 || e.detail !== 1 || !(target instanceof HTMLElement)) return;
      const region = target.getAttribute('data-tauri-drag-region');
      if (region !== '' && region !== 'true') return;
      e.preventDefault();
      e.stopPropagation();
      void import('@tauri-apps/api/core').then(({ invoke }) => invoke('drag_window')).catch(() => {});
    },
    true,
  );
}
