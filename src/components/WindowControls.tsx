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

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
      const win = getCurrentWindow();
      const check = () => void win.isMaximized().then((m) => !cancelled && setMaximized(m));
      check();
      const unlisten = await win.onResized(check);
      if (cancelled) unlisten();
      else stop = unlisten;
    });
    return () => {
      cancelled = true;
      stop?.();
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
      {/* On Windows 11 the snap-layout plugin covers this button with a native one, which
          opens the Snap Layouts flyout on hover and maximises or restores on a click (so the
          onClick here only runs on Windows 10). The page sees no hover then: the plugin marks
          the button is-hovered instead. */}
      <button
        type="button"
        id="window-maximize"
        aria-label={maximized ? 'Restore' : 'Maximise'}
        title={maximized ? 'Restore down' : 'Maximise'}
        className={cn(BUTTON, 'hover:bg-muted [&.is-hovered]:bg-muted')}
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
