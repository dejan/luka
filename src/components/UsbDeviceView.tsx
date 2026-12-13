import { Check, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Uno, VIEW_TURN, viewBox } from '@/sim/draw';

type Props = {
  /** "Arduino Uno", or null when nothing is plugged in. */
  boardName: string | null;
  port: string | null;
  scanning: boolean;
  rescan: () => void;
  disabled?: boolean;
  /** The program is being checked (compiled), before it is sent. */
  checking?: boolean;
  /** The program is on its way to the board: pulses run along the cable. */
  uploading?: boolean;
  /**
   * The board didn't answer as the first kind tried, and the upload is going again as this
   * kind: a clone board, on its way to being found out. Null on a first try.
   */
  trying?: string | null;
  /** The upload just finished: said here for a few seconds. */
  uploaded?: boolean;
  /** The Upload button, shown under the board. */
  action?: React.ReactNode;
};

/**
 * A real Arduino, drawn with its USB cable plugged in or pulled out. Like the
 * virtual one it stands upright, USB socket at the top, to suit the tall panel.
 */
export function UsbDeviceView({ boardName, port, scanning, rescan, disabled, checking, uploading, trying, uploaded, action }: Props) {
  const plugged = !!port;
  // Drawn in the Uno's own coordinates (board lying on its side, USB socket on
  // the left) and turned upright as a whole. The plug's end sits in the socket
  // (x −0.62) when plugged in; the cable leaves towards the top of the panel.
  const plugX = plugged ? -0.62 : -2.2;
  const cable = `M${plugX - 1.3} 1.575 C ${plugX - 3} 1.575, ${plugX - 3.4} 3.6, -8 3.9`;
  const area = viewBox({ x: -7.4, y: -0.6, w: 14.8, h: 6.6 });
  const sending = plugged && uploading;
  const done = plugged && uploaded && !sending && !checking;
  return (
    <div className="flex h-full min-h-0 flex-col items-center justify-center gap-4 p-6">
      <svg viewBox={`${area.x} ${area.y} ${area.w} ${area.h}`} className="min-h-0 w-full max-w-xs flex-1" style={{ maxHeight: 460 }} aria-hidden>
        <g transform={VIEW_TURN}>
        <g opacity={plugged ? 1 : 0.55}>
          <Uno led13={sending ? 1 : 0} power={plugged} blink={sending} />
        </g>
        <g className={cn(plugged ? 'text-foreground' : 'text-muted-foreground')}>
          <path
            d={cable}
            fill="none"
            stroke="currentColor"
            strokeWidth={0.32}
            strokeLinecap="round"
            opacity={0.75}
          />
          {/* While uploading, bits of the program run along the cable into the board. */}
          {sending && (
            <g className="usb-upload" strokeDasharray="0.7 0.9" fill="none" strokeLinecap="round">
              {/* a soft glow under bright pulses, so they read on a dark or light cable */}
              <path d={cable} stroke="#22ff6e" strokeWidth={0.7} opacity={0.35} />
              <path d={cable} stroke="#2bff74" strokeWidth={0.3} />
              <path d={cable} stroke="#eafff1" strokeWidth={0.1} />
            </g>
          )}
          <rect x={plugX - 1.35} y={1.2} width={1.0} height={0.75} rx={0.12} fill="currentColor" />
          <rect x={plugX - 0.4} y={1.27} width={0.4} height={0.61} fill="#b8bcc2" />
        </g>
        {!plugged && (
          <g stroke="var(--muted-foreground)" strokeWidth={0.07} strokeLinecap="round">
            <line x1={-1.55} y1={1.0} x2={-1.25} y2={0.7} />
            <line x1={-1.4} y1={1.575} x2={-1.0} y2={1.575} />
            <line x1={-1.55} y1={2.15} x2={-1.25} y2={2.45} />
          </g>
        )}
        </g>
      </svg>
      <div className="flex flex-col items-center gap-1 text-center">
        <div className="flex items-center gap-1.5 text-[13px] font-medium">
          {done ? <Check className="size-3.5 text-success" strokeWidth={3} /> : <span className={cn('size-1.5 rounded-full', plugged ? 'bg-success' : 'bg-muted-foreground/40')} />}
          <span role="status">
            {disabled
              ? 'Real boards need the desktop app'
              : sending
                ? trying
                  ? `Uploading as an ${trying}…`
                  : `Uploading to the ${boardName ?? 'Arduino'}…`
                : plugged && checking
                  ? trying
                    ? `No answer yet. Trying as an ${trying}…`
                    : 'Checking your program…'
                : done
                  ? 'Uploaded. Your program is running.'
                  : plugged
                    ? `${boardName ?? 'Arduino'} connected`
                    : 'No Arduino plugged in'}
          </span>
        </div>
        <div className="text-xs text-muted-foreground">{plugged ? port : 'Plug it in with the USB cable.'}</div>
        {action && <div className="mt-3">{action}</div>}
        {!plugged && !disabled && (
          <Button variant="ghost" size="sm" className="mt-1 h-7 text-xs" onClick={rescan}>
            <RefreshCw className={cn(scanning && 'animate-spin')} /> Look again
          </Button>
        )}
      </div>
    </div>
  );
}
