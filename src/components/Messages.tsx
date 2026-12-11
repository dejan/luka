import { ArrowUp, Plug, PlugZap, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { isDesktop, onSerialClosed, onSerialData, serialClose, serialOpen, serialWrite } from '@/lib/backend';
import { cn } from '@/lib/utils';
import { onSimSerial } from '@/sim/serial';

const BAUDS = [300, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200];
const MAX_CHARS = 100_000;

export type MessagesView = 'serial' | 'output';

type Props = {
  view: MessagesView;
  setView: (v: MessagesView) => void;
  /** The USB port of the real board, if one is plugged in. */
  port: string | null;
  connected: boolean;
  setConnected: (v: boolean) => void;
  /** The virtual Arduino is the device: its "send to computer" text shows here. */
  virtual: boolean;
  /** What arduino-cli said during the last Upload. */
  log: string[];
  clearLog: () => void;
};

/**
 * The bottom of the device panel: what the board sends (Serial), what
 * checking and uploading said (Output), and a box to send the board a message.
 */
export function Messages({ view, setView, port, connected, setConnected, virtual, log, clearLog }: Props) {
  const [baud, setBaud] = useState(9600);
  const [text, setText] = useState('');
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLPreElement>(null);

  useEffect(() => {
    const data = onSerialData((chunk) => setText((t) => (t + chunk).slice(-MAX_CHARS)));
    const closed = onSerialClosed((reason) => {
      setConnected(false);
      if (reason) setError(reason);
    });
    return () => {
      data.then((u) => u());
      closed.then((u) => u());
    };
  }, [setConnected]);
  useEffect(() => onSimSerial((chunk) => setText((t) => (t + chunk).slice(-MAX_CHARS))), []);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [text, log, view]);

  async function connect() {
    if (!port) return false;
    setError(null);
    try {
      await serialOpen(port, baud);
      setConnected(true);
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    }
  }
  async function toggle() {
    if (connected) {
      setError(null);
      await serialClose().catch(() => {});
      setConnected(false);
    } else await connect();
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!input) return;
    // Sending connects first, so there's no separate step to remember.
    if (!connected && !(await connect())) return;
    try {
      await serialWrite(input + '\n');
      setText((t) => (t + `› ${input}\n`).slice(-MAX_CHARS));
      setInput('');
    } catch (err) {
      setError(String(err));
    }
  }

  const canTalk = !virtual && isDesktop && (!!port || connected);
  const empty =
    view === 'output'
      ? 'Messages from checking and uploading your program.'
      : virtual
        ? 'What the virtual Arduino sends with “send to computer”.'
        : 'What the Arduino sends with “send to computer”.';

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 px-2">
        <div className="flex rounded-md bg-muted p-0.5" role="radiogroup" aria-label="Messages">
          {(['serial', 'output'] as const).map((v) => (
            <button
              key={v}
              role="radio"
              aria-checked={view === v}
              onClick={() => setView(v)}
              className={cn(
                'h-6 rounded px-2 text-xs font-medium text-muted-foreground',
                view === v && 'bg-background text-foreground shadow-sm',
              )}
            >
              {v === 'serial' ? 'Serial' : 'Output'}
            </button>
          ))}
        </div>
        <div className="flex-1" />
        {view === 'serial' && !virtual && (
          <>
            <Select value={String(baud)} onValueChange={(v) => setBaud(Number(v))} disabled={connected}>
              <SelectTrigger className="h-7 border-0 px-2 text-xs shadow-none" aria-label="Speed">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BAUDS.map((b) => (
                  <SelectItem key={b} value={String(b)}>
                    {b} baud
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Tip label={connected ? 'Listening. Click to stop.' : 'Listen to the Arduino'}>
              <Button
                variant="ghost"
                size="icon"
                className={cn('size-7', connected && 'text-success')}
                aria-label={connected ? 'Disconnect' : 'Connect'}
                aria-pressed={connected}
                onClick={toggle}
                disabled={!canTalk}
              >
                {connected ? <PlugZap /> : <Plug />}
              </Button>
            </Tip>
          </>
        )}
        <Tip label="Clear">
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="Clear"
            onClick={() => (view === 'output' ? clearLog() : setText(''))}
          >
            <Trash2 />
          </Button>
        </Tip>
      </div>
      {error && view === 'serial' && <p className="px-3 pb-1 text-xs text-destructive">{error}</p>}
      <pre
        ref={scroller}
        className={cn(
          'min-h-0 flex-1 overflow-auto px-3 pb-2 font-mono leading-relaxed whitespace-pre-wrap select-text',
          view === 'output' ? 'text-[11px] text-muted-foreground' : 'text-xs',
        )}
      >
        {(view === 'output' ? log.join('\n') : text) || <span className="font-sans text-xs text-muted-foreground">{empty}</span>}
      </pre>
      {view === 'serial' && !virtual && (
        <form onSubmit={send} className="shrink-0 p-2 pt-0">
          <div className="flex items-center gap-1 rounded-lg border bg-background py-1 pr-1 pl-3 focus-within:border-ring">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={!canTalk}
              placeholder={canTalk ? 'Message to the Arduino' : 'Plug in your Arduino to send it messages'}
              className="h-7 min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted-foreground disabled:opacity-60"
            />
            <Button type="submit" size="icon" className="size-7 rounded-md" disabled={!canTalk || !input} aria-label="Send">
              <ArrowUp />
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

function Tip({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
