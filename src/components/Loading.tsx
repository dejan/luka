import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * A spinner and a word over whatever is being got ready, so a slow step reads as
 * work going on rather than a stuck window. The spinner turns by CSS transform,
 * which keeps turning even while the page's script is busy.
 */
export function Loading({ label, className }: { label: string; className?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn('absolute inset-0 z-10 flex items-center justify-center gap-2 text-[13px] text-muted-foreground', className)}
    >
      <Loader2 className="size-4 animate-spin" />
      {label}
    </div>
  );
}

/** Waits until what's on screen now has been painted: then a long step after it can't hide it. */
export function afterPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}
