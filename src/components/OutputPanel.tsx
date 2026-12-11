import { Trash2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';

/** Messages from the last Run: what arduino-cli said while checking and uploading. */
export function OutputPanel({ lines, clear }: { lines: string[]; clear: () => void }) {
  const scroller = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

  return (
    <div className="flex h-full flex-col gap-2 p-3 pt-1">
      <div className="flex items-center">
        <Button size="sm" variant="ghost" className="ml-auto" onClick={clear} disabled={!lines.length}>
          <Trash2 /> Clear
        </Button>
      </div>
      <pre
        ref={scroller}
        className="min-h-0 flex-1 overflow-auto rounded-lg border bg-muted/30 p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-muted-foreground select-text"
      >
        {lines.length ? (
          lines.join('\n')
        ) : (
          <span className="font-sans text-xs">Press Run. Messages from checking and uploading your program show up here.</span>
        )}
      </pre>
    </div>
  );
}
