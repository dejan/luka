import { ChevronDown, ChevronUp, ListTree, Terminal, Trash2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type DrawerTab = 'output' | 'serial';

type Props = {
  open: boolean;
  setOpen: (open: boolean) => void;
  tab: DrawerTab;
  setTab: (tab: DrawerTab) => void;
  height: number;
  setHeight: (height: number) => void;
  /** Lines from the last Run (arduino-cli: compiler and upload messages). */
  output: string[];
  clearOutput: () => void;
  /** Shows a dot on the Serial Monitor tab while it is connected. */
  serialConnected: boolean;
  /** The Serial Monitor. Kept mounted while hidden so it keeps its connection and text. */
  serial: React.ReactNode;
};

/**
 * The drawer under the blocks: Output (what the app did: checking and
 * uploading) and Serial Monitor (what the board sends). The tab bar is always
 * visible; clicking a tab opens the drawer on it, clicking it again closes it.
 */
export function BottomDrawer({
  open,
  setOpen,
  tab,
  setTab,
  height,
  setHeight,
  output,
  clearOutput,
  serialConnected,
  serial,
}: Props) {
  const outputRef = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const el = outputRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [output, open, tab]);

  function pick(next: DrawerTab) {
    if (open && tab === next) setOpen(false);
    else {
      setTab(next);
      setOpen(true);
    }
  }

  function startResize(e: React.PointerEvent) {
    const startY = e.clientY;
    const startHeight = height;
    const move = (ev: PointerEvent) =>
      setHeight(Math.min(Math.max(startHeight - (ev.clientY - startY), 120), window.innerHeight * 0.7));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  return (
    <section className="relative flex shrink-0 flex-col border-t bg-background" aria-label="Messages">
      {open && (
        <div
          onPointerDown={startResize}
          className="absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize transition-colors hover:bg-ring/40"
        />
      )}
      <div className="flex h-9 shrink-0 items-center gap-1 px-2" role="tablist">
        <DrawerTabButton active={open && tab === 'output'} onClick={() => pick('output')}>
          <ListTree /> Output
        </DrawerTabButton>
        <DrawerTabButton active={open && tab === 'serial'} onClick={() => pick('serial')}>
          <Terminal /> Serial Monitor
          {serialConnected && <span className="size-1.5 rounded-full bg-success" />}
        </DrawerTabButton>
        <div className="ml-auto flex items-center gap-1">
          {open && tab === 'output' && (
            <Button size="sm" variant="ghost" onClick={clearOutput}>
              <Trash2 /> Clear
            </Button>
          )}
          <Button
            size="icon"
            variant="ghost"
            className="size-7"
            onClick={() => setOpen(!open)}
            aria-label={open ? 'Hide messages' : 'Show messages'}
          >
            {open ? <ChevronDown /> : <ChevronUp />}
          </Button>
        </div>
      </div>
      <div hidden={!open} style={{ height }} className="min-h-0">
        <pre
          ref={outputRef}
          hidden={tab !== 'output'}
          className="h-full overflow-auto px-3 pb-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-muted-foreground select-text"
        >
          {output.length ? (
            output.join('\n')
          ) : (
            <span className="font-sans text-xs">Press Run. Messages from checking and uploading your program show up here.</span>
          )}
        </pre>
        <div hidden={tab !== 'serial'} className="h-full">
          {serial}
        </div>
      </div>
    </section>
  );
}

function DrawerTabButton({ active, children, onClick }: { active: boolean; children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        'flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground [&_svg]:size-3.5',
        active && 'bg-muted text-foreground',
      )}
    >
      {children}
    </button>
  );
}
