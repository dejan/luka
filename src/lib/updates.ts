/**
 * The desktop app keeping itself up to date (src-tauri/src/updates.rs): it looks for a
 * newer version in the background and downloads it. The top bar offers "Restart to update"
 * once one is here; the Settings page's About section shows where things stand.
 */
import { useEffect, useState } from 'react';
import { isDesktop } from '@/lib/backend';

export type UpdateStatus =
  /** This copy doesn't update itself: built on this computer, or a kind of install it can't replace. */
  | { state: 'unavailable' }
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'upToDate' }
  | { state: 'downloading'; version: string; percent: number | null }
  /** The new version is here. `installed`: already in place, so it starts with the app next time. */
  | { state: 'ready'; version: string; installed: boolean }
  | { state: 'failed'; message: string };

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

/** Looks now, whether or not the app may look by itself. */
export const checkForUpdate = () => invoke<UpdateStatus>('check_for_update');
/** Installs the downloaded version, if it isn't yet, and starts it. */
export const restartToUpdate = () => invoke<void>('restart_to_update');

/** Where updating stands, kept current. Unavailable outside the desktop app. */
export function useUpdateStatus(): UpdateStatus {
  const [status, setStatus] = useState<UpdateStatus>({ state: isDesktop ? 'idle' : 'unavailable' });
  useEffect(() => {
    if (!isDesktop) return;
    let stop = false;
    let unlisten: (() => void) | undefined;
    void (async () => {
      const { listen } = await import('@tauri-apps/api/event');
      const off = await listen<UpdateStatus>('update-status', (e) => setStatus(e.payload));
      if (stop) off();
      else unlisten = off;
      const now = await invoke<UpdateStatus>('update_status');
      if (!stop) setStatus(now);
    })();
    return () => {
      stop = true;
      unlisten?.();
    };
  }, []);
  return status;
}

/** One line on where updating stands, for the Settings page. */
export function describeUpdate(status: UpdateStatus): string {
  switch (status.state) {
    case 'unavailable':
      return 'This copy of Luka was built on this computer, so it doesn’t update itself.';
    case 'idle':
      return 'Not checked yet.';
    case 'checking':
      return 'Checking for a newer version…';
    case 'upToDate':
      return 'Luka is up to date.';
    case 'downloading':
      return `Downloading version ${status.version}${status.percent === null ? '…' : ` (${status.percent}%)`}`;
    case 'ready':
      return status.installed
        ? `Version ${status.version} is installed. It starts the next time Luka does.`
        : `Version ${status.version} is downloaded. Restart Luka to install it.`;
    case 'failed':
      return `Could not update: ${status.message}`;
  }
}
