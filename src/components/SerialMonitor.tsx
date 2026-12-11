import { Plug, PlugZap, Send, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { isDesktop, onSerialClosed, onSerialData, serialClose, serialOpen, serialWrite } from '@/lib/backend';

const BAUDS = [300, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200];
const MAX_CHARS = 100_000;

type Props = {
  port: string | null;
  connected: boolean;
  setConnected: (v: boolean) => void;
  /** In Live mode the app owns the USB connection and shows its own messages. */
  live?: { text: string; clear: () => void };
};

export function SerialMonitor({ port, connected, setConnected, live }: Props) {
  const [baud, setBaud] = useState(9600);
  const [text, setText] = useState('');
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLPreElement>(null);

  useEffect(() => {
    const data = onSerialData((chunk) =>
      setText((t) => (t + chunk).slice(-MAX_CHARS)),
    );
    const closed = onSerialClosed((reason) => {
      setConnected(false);
      if (reason) setError(reason);
    });
    return () => {
      data.then((u) => u());
      closed.then((u) => u());
    };
  }, [setConnected]);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [text]);

  if (live) return <LiveMessages {...live} />;

  async function toggle() {
    setError(null);
    try {
      if (connected) {
        await serialClose();
        setConnected(false);
      } else if (port) {
        await serialOpen(port, baud);
        setConnected(true);
      }
    } catch (e) {
      setError(String(e));
    }
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!input) return;
    await serialWrite(input + '\n');
    setInput('');
  }

  return (
    <div className="flex h-full flex-col gap-2 p-3 pt-1">
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant={connected ? 'secondary' : 'default'}
          onClick={toggle}
          disabled={!isDesktop || (!port && !connected)}
        >
          {connected ? <PlugZap /> : <Plug />}
          {connected ? 'Disconnect' : 'Connect'}
        </Button>
        <Select value={String(baud)} onValueChange={(v) => setBaud(Number(v))} disabled={connected}>
          <SelectTrigger className="h-7 text-xs">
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
        <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setText('')}>
          <Trash2 /> Clear
        </Button>
      </div>
      {error && <p className="text-[13px] text-destructive">{error}</p>}
      {!port && !connected && (
        <p className="text-xs text-muted-foreground">Plug in your Arduino and pick its port at the top.</p>
      )}
      <pre
        ref={scroller}
        className="min-h-0 flex-1 overflow-auto rounded-lg border bg-muted/30 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap select-text"
      >
        {text || <span className="font-sans text-muted-foreground">Messages from “send to computer” blocks show up here.</span>}
      </pre>
      <form onSubmit={send} className="flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={!connected}
          placeholder="Send a message to the Arduino…"
          className="h-8 min-w-0 flex-1 rounded-lg border border-input bg-transparent px-3 text-[13px] outline-none placeholder:text-muted-foreground dark:bg-input/30 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50"
        />
        <Button type="submit" size="icon" variant="outline" disabled={!connected}>
          <Send />
        </Button>
      </form>
    </div>
  );
}

function LiveMessages({ text, clear }: { text: string; clear: () => void }) {
  const scroller = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [text]);
  return (
    <div className="flex h-full flex-col gap-2 p-3 pt-1">
      <div className="flex items-center gap-2">
        <p className="text-xs text-muted-foreground">Live mode messages</p>
        <Button size="sm" variant="ghost" className="ml-auto" onClick={clear}>
          <Trash2 /> Clear
        </Button>
      </div>
      <pre
        ref={scroller}
        className="min-h-0 flex-1 overflow-auto rounded-lg border bg-muted/30 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap select-text"
      >
        {text || <span className="font-sans text-muted-foreground">Messages from “send to computer” blocks show up here.</span>}
      </pre>
    </div>
  );
}
