import { CheckCircle2, Usb, X, XCircle } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';

/** A button beside the message that fixes what it says, e.g. Allow for a USB port the computer keeps from Luka. The first is the main one. */
export type StatusAction = { label: string; run: () => void };

export type Status =
  | { kind: 'idle' }
  /** `step` says which half of Run is going: checking (compiling) or uploading. */
  | { kind: 'busy'; message: string; step?: 'check' | 'upload' }
  | { kind: 'success'; message: string }
  /** Nothing went wrong, but the user has something to do (e.g. plug in the board). */
  | { kind: 'notice'; message: string; actions?: StatusAction[] }
  | { kind: 'error'; message: string; actions?: StatusAction[] };

type Props = {
  status: Status;
  /** What arduino-cli said, shown when the user presses Details. */
  details?: string[];
  onDismiss: () => void;
};

export function UploadStatus({ status, details, onDismiss }: Props) {
  // Checking and uploading are shown where the board is, in the device panel: here only what needs reading.
  const visible = status.kind !== 'idle' && status.kind !== 'busy';
  const [open, setOpen] = useState(false);
  const scroller = useRef<HTMLPreElement>(null);
  // A new status starts with the details closed.
  useEffect(() => setOpen(false), [status.kind]);
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [open, details]);
  const canShow = status.kind === 'error' && !!details?.length;
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="status"
          initial={{ y: 12, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 12, opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="pointer-events-auto absolute bottom-5 left-1/2 z-40 w-[min(560px,calc(100%-2rem))] -translate-x-1/2 overflow-hidden rounded-xl border bg-popover shadow-lg"
        >
          <div className="flex items-center gap-3 py-2 pr-2 pl-3.5">
            <div className="shrink-0">
              {status.kind === 'success' && <CheckCircle2 className="size-4 text-success" />}
              {status.kind === 'error' && <XCircle className="size-4 text-destructive" />}
              {status.kind === 'notice' && <Usb className="size-4 text-muted-foreground" />}
            </div>
            <p className="flex-1 text-[13px] select-text">{status.message}</p>
            {(status.kind === 'notice' || status.kind === 'error') &&
              status.actions?.map((a, i) => (
                <Button key={a.label} variant={i === 0 ? 'secondary' : 'ghost'} size="sm" className="shrink-0" onClick={a.run}>
                  {a.label}
                </Button>
              ))}
            {canShow && (
              <Button variant="ghost" size="sm" onClick={() => setOpen(!open)} aria-expanded={open}>
                {open ? 'Hide details' : 'Details'}
              </Button>
            )}
            <Button variant="ghost" size="icon" className="size-7" onClick={onDismiss} aria-label="Close">
              <X />
            </Button>
          </div>
          {canShow && open && (
            <pre
              ref={scroller}
              className="max-h-64 overflow-auto border-t px-3.5 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-muted-foreground select-text"
            >
              {details!.join('\n')}
            </pre>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
