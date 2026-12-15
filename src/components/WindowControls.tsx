import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { isDesktop } from '@/lib/backend';

/**
 * On Windows the window has no title bar of its own (the app turns it off as it starts), so
 * its minimise, maximise and close buttons are drawn here, at the right end of the bar along
 * the top of the window. macOS keeps its own buttons over the window's top left corner, and
 * Linux keeps its title bar.
 */
export const isWindowsDesktop = isDesktop && navigator.userAgent.includes('Windows');

/** Windows' own caption buttons: 46 pixels wide and as tall as the bar, close turns red under the pointer. */
const BUTTON = 'flex h-full w-[46px] items-center justify-center text-foreground/80 transition-colors focus-visible:outline-none';

export function WindowControls({ className }: { className?: string }) {
  const [maximized, setMaximized] = useState(false);
  // The pointer over maximise, as the native overlay there reports it (src-tauri/src/snap.rs).
  const [maximizeHover, setMaximizeHover] = useState(false);

  useEffect(() => {
    const stops: (() => void)[] = [];
    let cancelled = false;
    void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
      const win = getCurrentWindow();
      const check = () => void win.isMaximized().then((m) => !cancelled && setMaximized(m));
      check();
      const unlisten = [
        await win.onResized(check),
        await win.listen<boolean>('window-maximize-hover', (e) => setMaximizeHover(e.payload)),
      ];
      if (cancelled) unlisten.forEach((u) => u());
      else stops.push(...unlisten);
    });
    return () => {
      cancelled = true;
      stops.forEach((u) => u());
    };
  }, []);

  const act = (what: 'minimize' | 'toggleMaximize' | 'close') => () =>
    void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow()[what]());

  return (
    <div className={cn('flex shrink-0 self-stretch', className)} role="group" aria-label="Window">
      <button type="button" aria-label="Minimise" title="Minimise" className={cn(BUTTON, 'hover:bg-muted')} onClick={act('minimize')}>
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
          <path d="M0 5.5h10" stroke="currentColor" strokeWidth="1" />
        </svg>
      </button>
      {/* A native window lies over this button (snap.rs): Windows takes it for a maximise
          button, so hovering opens Snap Layouts, and a click maximises or restores there. The
          page never sees the pointer here, so the hover comes from that window instead. The
          onClick is for the keyboard. Keep this the second button from the right, 46px wide. */}
      <button
        type="button"
        aria-label={maximized ? 'Restore' : 'Maximise'}
        title={maximized ? 'Restore down' : 'Maximise'}
        className={cn(BUTTON, 'hover:bg-muted', maximizeHover && 'bg-muted')}
        onClick={act('toggleMaximize')}
      >
        {maximized ? (
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden fill="none" stroke="currentColor" strokeWidth="1">
            <path d="M2.5 2.5V.5h7v7h-2" />
            <rect x=".5" y="2.5" width="7" height="7" />
          </svg>
        ) : (
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden fill="none" stroke="currentColor" strokeWidth="1">
            <rect x=".5" y=".5" width="9" height="9" />
          </svg>
        )}
      </button>
      <button
        type="button"
        aria-label="Close"
        title="Close"
        className={cn(BUTTON, 'hover:bg-[#c42b1c] hover:text-white active:bg-[#c42b1c]/90')}
        onClick={act('close')}
      >
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
          <path d="M.5.5l9 9M9.5.5l-9 9" stroke="currentColor" strokeWidth="1" />
        </svg>
      </button>
    </div>
  );
}
