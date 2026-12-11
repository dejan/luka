import { ChevronDown, ChevronUp, Code2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CodePanel } from '@/components/CodePanel';
import { cn } from '@/lib/utils';

const OPEN_KEY = 'diagrammatic.code.open';
const HEIGHT_KEY = 'diagrammatic.code.height';

/** The Arduino code the blocks make, in a drawer under the canvas. */
export function CodeDrawer({ code }: { code: string }) {
  const [open, setOpen] = useState(() => localStorage.getItem(OPEN_KEY) === 'true');
  const [height, setHeight] = useState(() => Number(localStorage.getItem(HEIGHT_KEY)) || 260);
  useEffect(() => localStorage.setItem(OPEN_KEY, String(open)), [open]);
  useEffect(() => localStorage.setItem(HEIGHT_KEY, String(height)), [height]);

  function startResize(e: React.PointerEvent) {
    e.preventDefault();
    const startY = e.clientY;
    const start = height;
    const move = (ev: PointerEvent) => setHeight(Math.min(Math.max(start - (ev.clientY - startY), 120), window.innerHeight * 0.7));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  return (
    <div className="relative flex shrink-0 flex-col border-t bg-background">
      {open && (
        <div
          onPointerDown={startResize}
          className="absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize"
          aria-hidden
        />
      )}
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex h-8 shrink-0 items-center gap-1.5 px-3 text-xs font-medium text-muted-foreground hover:text-foreground [&_svg]:size-3.5"
      >
        <Code2 />
        Code
        <span className="flex-1" />
        {open ? <ChevronDown /> : <ChevronUp />}
      </button>
      <div className={cn('min-h-0', !open && 'hidden')} style={{ height }}>
        <CodePanel code={code} />
      </div>
    </div>
  );
}
