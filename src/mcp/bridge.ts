/**
 * Connects the MCP tools to the Rust server: listens for `mcp-request`
 * events, runs them, and answers with `mcp_respond`. Desktop app only.
 */
import { useEffect, useRef } from 'react';
import { isDesktop, onSerialData } from '@/lib/backend';
import { onSimSerial } from '@/sim/serial';
import { type AppControl, handleRequest } from './tools';

const MAX_CHARS = 100_000;

/** Everything the board sent, kept so an agent can read it; `read` returns what's new. */
export function createSerialLog() {
  let text = '';
  let readUpTo = 0;
  const add = (chunk: string) => {
    text += chunk;
    if (text.length > MAX_CHARS) {
      const cut = text.length - MAX_CHARS;
      text = text.slice(cut);
      readUpTo = Math.max(0, readUpTo - cut);
    }
  };
  const read = (all: boolean) => {
    const out = all ? text : text.slice(readUpTo);
    readUpTo = text.length;
    return out;
  };
  return { add, read };
}

export const serialLog = createSerialLog();
onSimSerial(serialLog.add);
if (isDesktop) onSerialData(serialLog.add);

type Request = { id: number; method: string; params?: Record<string, unknown> };

/** Serves MCP tool calls while the app is open. `control` is read fresh for every call. */
export function useMcpBridge(control: AppControl) {
  const ref = useRef(control);
  ref.current = control;
  useEffect(() => {
    if (!isDesktop) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    (async () => {
      const [{ listen }, { invoke }] = await Promise.all([import('@tauri-apps/api/event'), import('@tauri-apps/api/core')]);
      const stop = await listen<Request>('mcp-request', async ({ payload }) => {
        try {
          const result = await handleRequest(payload.method, payload.params, ref.current);
          await invoke('mcp_respond', { id: payload.id, result });
        } catch (e) {
          await invoke('mcp_respond', { id: payload.id, error: e instanceof Error ? e.message : String(e) });
        }
      });
      if (cancelled) return stop();
      unlisten = stop;
      await invoke('mcp_ready');
    })();
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);
}
