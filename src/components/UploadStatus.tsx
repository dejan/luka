import { CheckCircle2, ChevronDown, ChevronUp, Loader2, X, XCircle } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';

export type Status =
  | { kind: 'idle' }
  | { kind: 'busy'; message: string }
  | { kind: 'success'; message: string }
  | { kind: 'error'; message: string };

type Props = {
  status: Status;
  log: string[];
  showLog: boolean;
  setShowLog: (v: boolean) => void;
  onDismiss: () => void;
};

export function UploadStatus({ status, log, showLog, setShowLog, onDismiss }: Props) {
  const logRef = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [log, showLog]);

  const visible = status.kind !== 'idle';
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
              {status.kind === 'busy' && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
              {status.kind === 'success' && <CheckCircle2 className="size-4 text-success" />}
              {status.kind === 'error' && <XCircle className="size-4 text-destructive" />}
            </div>
            <p className="flex-1 text-[13px]">{status.message}</p>
            {log.length > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setShowLog(!showLog)}>
                {showLog ? <ChevronDown /> : <ChevronUp />}
                Details
              </Button>
            )}
            {status.kind !== 'busy' && (
              <Button variant="ghost" size="icon" className="size-7" onClick={onDismiss} aria-label="Close">
                <X />
              </Button>
            )}
          </div>
          <AnimatePresence initial={false}>
            {showLog && (
              <motion.div
                initial={{ height: 0 }}
                animate={{ height: 220 }}
                exit={{ height: 0 }}
                transition={{ duration: 0.2 }}
                className="border-t"
              >
                <pre
                  ref={logRef}
                  className="h-full overflow-auto bg-muted/40 p-3 font-mono text-[11px] leading-relaxed text-muted-foreground whitespace-pre-wrap select-text"
                >
                  {log.join('\n')}
                </pre>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
