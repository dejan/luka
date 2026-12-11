import { Cable, Hand, Maximize, MousePointer2, Play, RotateCw, Sparkles, Square, Trash2, Volume2, VolumeX, Wrench } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { confirmDialog } from '@/lib/backend';
import { cn } from '@/lib/utils';
import { autoCircuit, WIRE } from './autowire';
import { Board2D, type Board2DHandle, type Tool } from './Board2D';
import type { SimBoard } from './board';
import { type Circuit, type CircuitPart, describeEnd, PART_NAMES, padRef, TURNABLE } from './circuit';
import { hex, PartShape, partBounds } from './draw';
import { type Part, REMOTES, SENSOR_DEFAULTS } from './parts';

type Props = {
  board: SimBoard;
  circuit: Circuit;
  setCircuit: (c: Circuit) => void;
  /** The parts the blocks use, for "Wire it for me". */
  blockParts: Part[];
  running: boolean;
  onStop: () => void;
  sound: boolean;
  setSound: (on: boolean) => void;
};

/** TMP36: 10 mV per °C with 500 mV at 0 °C, read by a 10-bit, 5 V converter. */
const celsiusFromRaw = (raw: number) => Math.round(((raw * 5) / 1024 - 0.5) * 100);
const rawFromCelsius = (c: number) => Math.round(((c / 100 + 0.5) * 1024) / 5);

const DEFAULT_VALUES: Partial<Record<CircuitPart['kind'], number>> = {
  pot: SENSOR_DEFAULTS.POT,
  ldr: SENSOR_DEFAULTS.LIGHT,
  tmp36: SENSOR_DEFAULTS.TMP36,
};

type TrayItem = { label: string; tool: Tool; preview: CircuitPart };
const at = { c: 10, r: 4 };
const TRAY: TrayItem[] = [
  ...(['red', 'yellow', 'green', 'blue'] as const).map((color) => ({
    label: `${color[0].toUpperCase()}${color.slice(1)} LED`,
    tool: { kind: 'place', part: { kind: 'led', color } } as Tool,
    preview: { id: 'p', kind: 'led', color, at } as CircuitPart,
  })),
  { label: '220 Ω resistor', tool: { kind: 'resistor', ohms: 220 }, preview: { id: 'p', kind: 'resistor', ohms: 220, at, to: { c: 13, r: 4 } } },
  { label: '10k resistor', tool: { kind: 'resistor', ohms: 10000 }, preview: { id: 'p', kind: 'resistor', ohms: 10000, at, to: { c: 13, r: 4 } } },
  ...(
    [
      ['Button', 'button'],
      ['Knob', 'pot'],
      ['Light sensor', 'ldr'],
      ['Temperature', 'tmp36'],
      ['Buzzer', 'buzzer'],
      ['IR receiver', 'ir'],
    ] as const
  ).map(([label, kind]) => ({
    label,
    tool: { kind: 'place', part: { kind } } as Tool,
    preview: { id: 'p', kind, at: kind === 'button' ? { c: 10, r: 6 } : at } as CircuitPart,
  })),
  { label: 'Servo', tool: { kind: 'place', part: { kind: 'servo' } }, preview: { id: 'p', kind: 'servo', pos: { x: 0, z: 0 } } },
  { label: 'LCD screen', tool: { kind: 'place', part: { kind: 'lcd' } }, preview: { id: 'p', kind: 'lcd', pos: { x: 0, z: 0 } } },
];
const WIRE_COLORS = [WIRE.red, WIRE.black, ...WIRE.signal.slice(0, 6)];

const sameTool = (a: Tool, b: Tool) => JSON.stringify(a) === JSON.stringify(b);

function toolHint(tool: Tool, pending: boolean) {
  switch (tool.kind) {
    case 'select':
      return 'Click a part or wire to pick it. Drag parts to move them. Delete removes, R turns an LED.';
    case 'place':
      return tool.part.kind === 'servo' || tool.part.kind === 'lcd'
        ? `Click on the desk to put the ${PART_NAMES[tool.part.kind]} down.`
        : `Click a breadboard hole to push the ${PART_NAMES[tool.part.kind]} in.`;
    case 'wire':
      return pending ? 'Now click where the other end goes. Right-click or Esc to cancel.' : 'Click a hole, an Arduino pin or a pad to start a wire.';
    case 'resistor':
      return pending ? 'Click the hole for the other leg.' : 'Click the hole for the first leg of the resistor.';
  }
}

export function SimulatorPanel({ board, circuit, setCircuit, blockParts, running, onStop, sound, setSound }: Props) {
  const view = useRef<Board2DHandle>(null);
  const snap = useSyncExternalStore(board.subscribe, board.snapshot);
  const [mode, setMode] = useState<'play' | 'edit'>('play');
  const [tool, setTool] = useState<Tool>({ kind: 'select' });
  const [wireColor, setWireColor] = useState<number>(WIRE.signal[0]);
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const circuitRef = useRef(circuit);
  circuitRef.current = circuit;

  useEffect(() => board.setCircuit(circuit), [board, circuit]);

  // Knobs and sensors start at a sensible reading: middle, a lit room, 22 °C.
  useEffect(() => {
    for (const p of circuit.parts) {
      const v = DEFAULT_VALUES[p.kind];
      if (v !== undefined && !board.hasValue(p.id)) board.setValue(p.id, v);
    }
  }, [circuit, board]);

  const remove = (id: string) => {
    const c = circuitRef.current;
    setCircuit({
      parts: c.parts.filter((p) => p.id !== id),
      wires: c.wires.filter((w) => w.id !== id && !w.a.startsWith(padRef(id, '')) && !w.b.startsWith(padRef(id, ''))),
    });
    setSelected(null);
  };
  const turn = (id: string) => {
    const c = circuitRef.current;
    const part = c.parts.find((p) => p.id === id);
    if (!part || !TURNABLE.includes(part.kind)) return;
    setCircuit({ ...c, parts: c.parts.map((p) => (p.id === id ? { ...p, turned: !p.turned } : p)) });
  };

  useEffect(() => {
    if (mode !== 'edit') return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('input, textarea, [contenteditable], .blocklyWidgetDiv, .injectionDiv')) return;
      if (e.key === 'Escape') {
        if (pending) view.current?.cancelPending();
        else setTool({ kind: 'select' });
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) {
        e.preventDefault();
        remove(selected);
      } else if (e.key.toLowerCase() === 'r' && selected) {
        turn(selected);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, selected, pending]);

  async function wireForMe() {
    if (blockParts.length === 0) return;
    if (circuit.parts.length + circuit.wires.length > 0 && !(await confirmDialog('Replace your circuit with one built from your blocks?'))) return;
    setCircuit(autoCircuit(blockParts, board.analogOffset));
    setSelected(null);
    setTimeout(() => view.current?.fit());
  }
  async function clearAll() {
    if (!(await confirmDialog('Take every part and wire off the breadboard?'))) return;
    setCircuit({ parts: [], wires: [] });
    setSelected(null);
  }

  const parts = circuit.parts;
  const buttons = parts.filter((p) => p.kind === 'button');
  const sensors = parts.filter((p) => p.kind === 'pot' || p.kind === 'ldr' || p.kind === 'tmp36');
  const ir = parts.find((p) => p.kind === 'ir');
  const remote = blockParts.find((p) => p.kind === 'ir');
  const issues = snap.electrics.issues;
  const selectedPart = parts.find((p) => p.id === selected);
  const selectedWire = circuit.wires.find((w) => w.id === selected);
  const numbered = (p: CircuitPart) => {
    const same = parts.filter((x) => x.kind === p.kind);
    return same.length > 1 ? `${PART_NAMES[p.kind]} ${same.indexOf(p) + 1}` : PART_NAMES[p.kind];
  };
  const hasControls = buttons.length + sensors.length > 0 || !!ir || issues.length > 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-canvas">
      <div className="flex h-10 shrink-0 items-center gap-1.5 border-b bg-background px-2 text-[13px]">
        <div className="flex rounded-md bg-muted p-0.5" role="radiogroup" aria-label="Virtual Arduino mode">
          {(['play', 'edit'] as const).map((m) => (
            <button
              key={m}
              role="radio"
              aria-checked={mode === m}
              onClick={() => {
                setMode(m);
                setTool({ kind: 'select' });
              }}
              className={cn(
                'flex h-6 items-center gap-1 rounded px-2 text-xs font-medium text-muted-foreground [&_svg]:size-3.5',
                mode === m && 'bg-background text-foreground shadow-sm',
              )}
            >
              {m === 'play' ? <Play /> : <Wrench />}
              {m === 'play' ? 'Play' : 'Build'}
            </button>
          ))}
        </div>
        {running && (
          <span className="ml-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="size-1.5 animate-pulse rounded-full bg-success" /> Running
          </span>
        )}
        <div className="flex-1" />
        {running && (
          <Tip label="Stop the program">
            <Button variant="ghost" size="icon" className="size-7" aria-label="Stop" onClick={onStop}>
              <Square className="fill-current" />
            </Button>
          </Tip>
        )}
        <Tip label={sound ? 'Mute the buzzer' : 'Turn the buzzer sound on'}>
          <Button variant="ghost" size="icon" className="size-7" aria-label={sound ? 'Mute' : 'Sound on'} onClick={() => setSound(!sound)}>
            {sound ? <Volume2 /> : <VolumeX />}
          </Button>
        </Tip>
        <Tip label="Fit to view">
          <Button variant="ghost" size="icon" className="size-7" aria-label="Fit to view" onClick={() => view.current?.fit()}>
            <Maximize />
          </Button>
        </Tip>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden" data-testid="sim-view">
        <Board2D
          ref={view}
          board={board}
          snap={snap}
          circuit={circuit}
          mode={mode}
          tool={tool}
          selected={selected}
          onChange={setCircuit}
          onSelect={setSelected}
          onHover={setHover}
          onPending={setPending}
        />

        {parts.length === 0 && mode === 'play' && (
          <div className="absolute inset-x-3 bottom-9 flex flex-wrap items-center gap-2 rounded-md border bg-popover px-3 py-2 text-[13px] shadow-sm">
            <span className="flex-1 text-muted-foreground">The breadboard is empty. Build the circuit yourself, or let me wire it from your blocks.</span>
            <Button size="sm" variant="outline" className="h-7" onClick={() => setMode('edit')}>
              <Wrench /> Build
            </Button>
            <Button size="sm" className="h-7" onClick={wireForMe} disabled={blockParts.length === 0}>
              <Sparkles /> Wire it for me
            </Button>
          </div>
        )}

        <div className="pointer-events-none absolute bottom-2 left-2 max-w-[calc(100%-1rem)] truncate rounded bg-background/85 px-1.5 py-0.5 text-[11px] text-muted-foreground">
          {mode === 'edit'
            ? `${hover ? `${describeEnd(hover, circuit)} · ` : ''}${toolHint(tool, pending)}`
            : 'Scroll to zoom · drag to move · press buttons and drag knobs up and down'}
        </div>
      </div>

      {mode === 'edit' ? (
        <div className="max-h-[45%] shrink-0 space-y-2 overflow-y-auto border-t bg-background p-2">
          <div className="flex flex-wrap items-center gap-1">
            <TrayButton active={tool.kind === 'select'} onClick={() => setTool({ kind: 'select' })}>
              <MousePointer2 className="size-3.5" /> Pick
            </TrayButton>
            <TrayButton active={tool.kind === 'wire'} onClick={() => setTool({ kind: 'wire', color: wireColor })}>
              <Cable className="size-3.5" /> Wire
            </TrayButton>
            {tool.kind === 'wire' && (
              <div className="flex h-7 items-center gap-1 px-1">
                {WIRE_COLORS.map((c) => (
                  <button
                    key={c}
                    aria-label={`Wire colour ${hex(c)}`}
                    onClick={() => {
                      setWireColor(c);
                      setTool({ kind: 'wire', color: c });
                    }}
                    className={cn('size-4 rounded-full ring-offset-1 ring-offset-background', wireColor === c && 'ring-2 ring-foreground')}
                    style={{ background: hex(c) }}
                  />
                ))}
              </div>
            )}
            <div className="flex-1" />
            <Button size="sm" variant="outline" className="h-7" onClick={wireForMe} disabled={blockParts.length === 0}>
              <Sparkles /> Wire it for me
            </Button>
            <Button size="sm" variant="ghost" className="h-7" onClick={clearAll} disabled={parts.length + circuit.wires.length === 0}>
              Clear all
            </Button>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-1">
            {TRAY.map((item) => (
              <TrayButton key={item.label} active={sameTool(tool, item.tool)} onClick={() => setTool(item.tool)}>
                <PartIcon part={item.preview} />
                <span className="truncate">{item.label}</span>
              </TrayButton>
            ))}
          </div>
          {selectedPart || selectedWire ? (
            <div className="flex h-9 items-center gap-2 rounded-md bg-muted px-2.5 text-xs font-medium">
              <span className="flex-1 truncate">
                {selectedPart
                  ? `${selectedPart.kind === 'led' ? `${selectedPart.color} ` : ''}${PART_NAMES[selectedPart.kind]}${selectedPart.kind === 'resistor' ? ` (${selectedPart.ohms! >= 1000 ? `${selectedPart.ohms! / 1000}k` : `${selectedPart.ohms} Ω`})` : ''}`
                  : `Wire from ${describeEnd(selectedWire!.a, circuit)} to ${describeEnd(selectedWire!.b, circuit)}`}
              </span>
              {selectedPart && TURNABLE.includes(selectedPart.kind) && (
                <Button size="sm" variant="outline" className="h-7" onClick={() => turn(selectedPart.id)}>
                  <RotateCw /> Turn
                </Button>
              )}
              <Button size="sm" variant="outline" className="h-7" onClick={() => remove(selected!)}>
                <Trash2 /> Remove
              </Button>
            </div>
          ) : (
            <div className="flex h-9 items-center rounded-md border border-dashed px-2.5 text-xs text-muted-foreground">
              Pick a part, then click the breadboard. Click a part on the board to move, turn or remove it.
            </div>
          )}
          <Issues issues={issues} />
        </div>
      ) : (
        hasControls && (
          <div className="max-h-[45%] shrink-0 space-y-3 overflow-y-auto border-t bg-background p-3">
            <Issues issues={issues} />
            {buttons.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {buttons.map((b) => (
                  <button
                    key={b.id}
                    onPointerDown={(e) => {
                      try {
                        e.currentTarget.setPointerCapture(e.pointerId);
                      } catch {
                        /* not a real pointer */
                      }
                      board.setPressed(b.id, true);
                    }}
                    onPointerUp={() => board.setPressed(b.id, false)}
                    onPointerCancel={() => board.setPressed(b.id, false)}
                    className={cn(
                      'flex h-7 select-none items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium',
                      snap.pressed.has(b.id) ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-accent',
                    )}
                  >
                    <Hand className="size-3.5" /> Hold {numbered(b)}
                  </button>
                ))}
              </div>
            )}
            {sensors.map((s) => {
              const raw = snap.values.get(s.id) ?? 0;
              const temp = s.kind === 'tmp36';
              const value = temp ? celsiusFromRaw(raw) : raw;
              return (
                <label key={s.id} className="block text-xs">
                  <span className="mb-1 flex justify-between font-medium">
                    <span>{numbered(s)}</span>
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
                      board.setValue(s.id, temp ? rawFromCelsius(v) : v);
                    }}
                  />
                  {s.kind === 'ldr' && (
                    <span className="flex justify-between text-muted-foreground">
                      <span>dark</span>
                      <span>bright</span>
                    </span>
                  )}
                </label>
              );
            })}
            {ir && (
              <div>
                <div className="mb-1 text-xs font-medium">Remote control</div>
                <div className={cn('grid gap-1', remote?.kind === 'ir' && remote.remote === 'kit' ? 'grid-cols-7' : 'grid-cols-5')}>
                  {REMOTES[remote?.kind === 'ir' ? remote.remote : 'mini'].map((btn) => (
                    <button
                      key={btn.label}
                      onClick={() => board.pressRemote(btn.code)}
                      className="h-7 rounded-md border bg-card text-xs font-medium whitespace-nowrap hover:bg-accent active:scale-95"
                      title={`Code ${btn.code}`}
                    >
                      {btn.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )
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

/** A small drawing of a part, for the tray. */
function PartIcon({ part }: { part: CircuitPart }) {
  const b = partBounds(part)!;
  const size = Math.max(b.w, b.h);
  return (
    <svg viewBox={`${b.x + b.w / 2 - size / 2} ${b.y + b.h / 2 - size / 2} ${size} ${size}`} className="size-4 shrink-0">
      <PartShape part={part} />
    </svg>
  );
}

function TrayButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium',
        active ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted',
      )}
    >
      {children}
    </button>
  );
}

function Issues({ issues }: { issues: { level: 'error' | 'warn'; text: string }[] }) {
  if (issues.length === 0) return null;
  return (
    <ul className="space-y-1 rounded-md border border-amber-300/60 bg-amber-50 px-2.5 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
      {issues.slice(0, 6).map((i, n) => (
        <li key={n} className={cn(i.level === 'error' && 'text-red-600 dark:text-red-300')}>
          {i.text}
        </li>
      ))}
      {issues.length > 6 && <li className="opacity-75">…and {issues.length - 6} more</li>}
    </ul>
  );
}
