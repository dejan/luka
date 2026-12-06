import { Hand, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import type { SimBoard } from './board';
import { type Part, partsKey, REMOTES } from './parts';
import { SimScene } from './scene';

type Props = {
  board: SimBoard;
  parts: Part[];
  dark: boolean;
  sound: boolean;
  setSound: (on: boolean) => void;
};

/** TMP36: 10 mV per °C with 500 mV at 0 °C, read by a 10-bit, 5 V converter. */
const celsiusFromRaw = (raw: number) => Math.round(((raw * 5) / 1024 - 0.5) * 100);
const rawFromCelsius = (c: number) => Math.round(((c / 100 + 0.5) * 1024) / 5);

export function SimulatorPanel({ board, parts, dark, sound, setSound }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<SimScene | null>(null);
  const snap = useSyncExternalStore(board.subscribe, board.snapshot);
  const key = partsKey(parts);

  useEffect(() => {
    if (!host.current) return;
    const s = new SimScene(host.current, {
      onPress: (pin, down) => board.setPressed(pin, down),
      onTurn: (pin, value) => board.setAnalog(pin, value),
      getAnalog: (pin) => board.getAnalog(pin),
    });
    scene.current = s;
    return () => {
      s.dispose();
      scene.current = null;
    };
  }, [board]);

  useEffect(() => {
    scene.current?.setParts(parts);
    scene.current?.resetView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, board]);
  useEffect(() => scene.current?.setDark(dark), [dark, board]);
  useEffect(() => scene.current?.update(snap), [snap]);

  const buttons = parts.filter((p) => p.kind === 'button');
  const sensors = parts.filter((p) => p.kind === 'sensor');
  const ir = parts.find((p) => p.kind === 'ir');
  const hasControls = buttons.length + sensors.length > 0 || ir;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="relative min-h-0 flex-1 overflow-hidden" data-testid="sim-view">
        <div ref={host} className="absolute inset-0" />
        <div className="absolute top-2 right-2 flex gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline" size="icon" aria-label="Reset view" onClick={() => scene.current?.resetView()}>
                <RotateCcw />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Reset view</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline" size="icon" aria-label={sound ? 'Mute' : 'Sound on'} onClick={() => setSound(!sound)}>
                {sound ? <Volume2 /> : <VolumeX />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{sound ? 'Mute the buzzer' : 'Turn the buzzer sound on'}</TooltipContent>
          </Tooltip>
        </div>
        {parts.length === 0 && (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-xl border bg-card/90 px-3 py-2 text-sm font-semibold text-muted-foreground shadow-sm">
            Add LED, button, sensor, servo, LCD, sound or remote blocks, and the parts appear on the breadboard,
            already wired up.
          </div>
        )}
        <div className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-card/80 px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
          Drag to look around · scroll to zoom · click buttons and turn knobs
        </div>
      </div>

      {hasControls && (
        <div className="max-h-[45%] shrink-0 space-y-3 overflow-y-auto border-t p-3">
          {buttons.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {buttons.map((b) => (
                <button
                  key={b.pin}
                  onPointerDown={(e) => {
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch {
                      /* not a real pointer */
                    }
                    board.setPressed(b.pin, true);
                  }}
                  onPointerUp={() => board.setPressed(b.pin, false)}
                  onPointerCancel={() => board.setPressed(b.pin, false)}
                  className={cn(
                    'flex h-9 select-none items-center gap-1.5 rounded-lg border px-3 text-sm font-bold transition-colors',
                    snap.pressed.has(b.pin) ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-accent',
                  )}
                >
                  <Hand className="size-4" /> Hold button on pin {b.pin}
                </button>
              ))}
            </div>
          )}

          {sensors.map((s) => {
            const raw = snap.analog.get(s.pin) ?? 0;
            const temp = s.sensor === 'TMP36';
            const value = temp ? celsiusFromRaw(raw) : raw;
            return (
              <label key={s.pin} className="block">
                <span className="mb-1 flex justify-between text-sm font-bold">
                  <span>
                    {s.sensor === 'POT' ? '🎛️ Knob' : s.sensor === 'LIGHT' ? '☀️ Light sensor' : '🌡️ Temperature'} on {s.label}
                  </span>
                  <span className="font-mono text-muted-foreground">{temp ? `${value} °C` : value}</span>
                </span>
                <input
                  type="range"
                  className="w-full accent-[var(--primary)]"
                  min={temp ? -10 : 0}
                  max={temp ? 50 : 1023}
                  value={value}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    board.setAnalog(s.pin, temp ? rawFromCelsius(v) : v);
                  }}
                />
                {s.sensor === 'LIGHT' && (
                  <span className="flex justify-between text-xs text-muted-foreground">
                    <span>dark</span>
                    <span>bright</span>
                  </span>
                )}
              </label>
            );
          })}

          {ir && ir.kind === 'ir' && (
            <div>
              <div className="mb-1 text-sm font-bold">📡 Remote control</div>
              <div className={cn('grid gap-1.5', ir.remote === 'mini' ? 'grid-cols-5' : 'grid-cols-7')}>
                {REMOTES[ir.remote].map((btn) => (
                  <button
                    key={btn.label}
                    onClick={() => board.pressRemote(btn.code)}
                    className="h-8 rounded-md border bg-card text-xs font-bold whitespace-nowrap hover:bg-accent active:scale-95"
                    title={`Code ${btn.code}`}
                  >
                    {btn.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
