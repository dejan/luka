import { CheckCircle2, ChevronDown, ChevronUp, Loader2, X, XCircle } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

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
          initial={{ y: 40, opacity: 0, scale: 0.96 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={{ y: 40, opacity: 0, scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 400, damping: 30 }}
          className="pointer-events-auto absolute bottom-5 left-1/2 z-40 w-[min(640px,calc(100%-2rem))] -translate-x-1/2 overflow-hidden rounded-2xl border bg-card shadow-2xl"
        >
          <div
            className={cn(
              'flex items-center gap-3 px-4 py-3',
              status.kind === 'success' && 'bg-success/10',
              status.kind === 'error' && 'bg-destructive/10',
            )}
          >
            <motion.div
              key={status.kind}
              initial={{ scale: 0.4, rotate: -30 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: 'spring', stiffness: 500, damping: 15 }}
            >
              {status.kind === 'busy' && <Loader2 className="size-6 animate-spin text-primary" />}
              {status.kind === 'success' && <CheckCircle2 className="size-6 text-success" />}
              {status.kind === 'error' && <XCircle className="size-6 text-destructive" />}
            </motion.div>
            <p className="flex-1 text-[15px] font-bold">{status.message}</p>
            {log.length > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setShowLog(!showLog)}>
                {showLog ? <ChevronDown /> : <ChevronUp />}
                Details
              </Button>
            )}
            {status.kind !== 'busy' && (
              <Button variant="ghost" size="icon" className="size-8" onClick={onDismiss} aria-label="Close">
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
                  className="h-full overflow-auto bg-muted/50 p-3 font-mono text-xs whitespace-pre-wrap select-text"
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
