import { Cable, CircuitBoard, Hand, Maximize, MousePointer2, Power, RotateCw, Sparkles, Trash2, Volume2, VolumeX } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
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
import SchematicView from './SchematicView';

type EditorProps = {
  board: SimBoard;
  circuit: Circuit;
  setCircuit: (c: Circuit) => void;
  /** The parts the blocks use, for "Wire it for me". */
  blockParts: Part[];
};

type ViewProps = {
  ed: SimEditor;
  /** The program is running: the board is switched on. */
  running: boolean;
  /** Switch the board on (runs the program from the start) or off. */
  onPower: (on: boolean) => void;
  sound: boolean;
  setSound: (on: boolean) => void;
  dark: boolean;
};

// three.js is big: load the 3D view only when it's first shown.
const View3D = lazy(() => import('./View3D'));
const VIEW_KEY = 'diagrammatic.sim.view';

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


export type SimEditor = ReturnType<typeof useSimEditor>;

type ViewMode = '2d' | '3d' | 'schematic';
const VIEWS: { mode: ViewMode; label: string; icon: React.ReactNode }[] = [
  { mode: '2d', label: 'Show in 2D', icon: '2D' },
  { mode: '3d', label: 'Show in 3D', icon: '3D' },
  { mode: 'schematic', label: 'Show schematic', icon: <CircuitBoard /> },
];

/**
 * What the board view and the Parts tab share: the tool in hand, the picked
 * part or wire, and the actions on the circuit.
 */
export function useSimEditor({ board, circuit, setCircuit, blockParts }: EditorProps) {
  const view = useRef<Board2DHandle>(null);
  const snap = useSyncExternalStore(board.subscribe, board.snapshot);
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
  }, [selected, pending]);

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

  return {
    board, circuit, setCircuit, blockParts, view, snap, tool, setTool, wireColor, setWireColor,
    selected, hover, setHover, setSelected, setPending, remove, turn, wireForMe, clearAll,
    parts, buttons, sensors, ir, remote, issues, selectedPart, selectedWire, numbered,
  };
}

export function SimulatorView({ ed, running, onPower, sound, setSound, dark }: ViewProps) {
  const [mode, setMode] = useState<ViewMode>(() => {
    const saved = localStorage.getItem(VIEW_KEY);
    return saved === '3d' || saved === 'schematic' ? saved : '2d';
  });
  useEffect(() => localStorage.setItem(VIEW_KEY, mode), [mode]);
  const { board, circuit, setCircuit, view, snap, tool, selected, hover, setHover, setSelected, setPending } = ed;
  return (
    <div className="flex h-full min-h-0 flex-col bg-canvas">
      <div className="relative min-h-0 flex-1 overflow-hidden" data-testid="sim-view">
        {mode === 'schematic' ? (
          <SchematicView ref={view} circuit={circuit} snap={snap} />
        ) : mode === '3d' ? (
          <Suspense fallback={null}>
          <View3D
            ref={view}
            board={board}
            snap={snap}
            circuit={circuit}
            dark={dark}
            tool={tool}
            selected={selected}
            onChange={setCircuit}
            onSelect={setSelected}
            onHover={setHover}
            onPending={setPending}
          />
          </Suspense>
        ) : (
          <Board2D
            ref={view}
            board={board}
            snap={snap}
            circuit={circuit}
            tool={tool}
            selected={selected}
            onChange={setCircuit}
            onSelect={setSelected}
            onHover={setHover}
            onPending={setPending}
          />
        )}


        {/* Power, sound and fit float over the bottom-left corner of the board. */}
        <div className="absolute bottom-2 left-2 flex flex-col gap-1 rounded-md border bg-background/90 p-0.5 shadow-sm">
          <Tip label={running ? 'Switch off' : 'Switch on'} side="right">
            <Button
              variant="ghost"
              size="icon"
              role="switch"
              aria-checked={running}
              aria-label="Power"
              className={cn('size-7', running ? 'text-success hover:text-success' : 'text-muted-foreground')}
              onClick={() => onPower(!running)}
            >
              <Power />
            </Button>
          </Tip>
          <Tip label={sound ? 'Mute the buzzer' : 'Turn the buzzer sound on'} side="right">
            <Button variant="ghost" size="icon" className="size-7 text-muted-foreground" aria-label={sound ? 'Mute' : 'Sound on'} onClick={() => setSound(!sound)}>
              {sound ? <Volume2 /> : <VolumeX />}
            </Button>
          </Tip>
          {/* The same circuit three ways: from above, in 3D, and as a schematic. */}
          <div role="radiogroup" aria-label="View" className="flex flex-col gap-0.5 border-y py-1">
            {VIEWS.map((v) => (
              <Tip key={v.mode} label={v.label} side="right">
                <Button
                  variant="ghost"
                  size="icon"
                  role="radio"
                  aria-checked={mode === v.mode}
                  aria-label={v.label}
                  className={cn('size-7 text-[11px] font-semibold', mode === v.mode ? 'bg-muted text-foreground' : 'text-muted-foreground')}
                  onClick={() => setMode(v.mode)}
                >
                  {v.icon}
                </Button>
              </Tip>
            ))}
          </div>
          <Tip label="Fit to view" side="right">
            <Button variant="ghost" size="icon" className="size-7 text-muted-foreground" aria-label="Fit to view" onClick={() => view.current?.fit()}>
              <Maximize />
            </Button>
          </Tip>
        </div>
        {hover && (
          <div className="pointer-events-none absolute right-2 bottom-2 rounded bg-background/85 px-1.5 py-0.5 text-[11px] text-muted-foreground">
            {describeEnd(hover, circuit)}
          </div>
        )}
      </div>

    </div>
  );
}

/** The Parts tab: the tray of parts and tools, the picked part, wiring hints and the controls. */
export function PartsPanel({ ed }: { ed: SimEditor }) {
  const {
    board, circuit, blockParts, snap, tool, setTool, wireColor, setWireColor, selected, remove, turn, wireForMe, clearAll,
    parts, buttons, sensors, ir, remote, issues, selectedPart, selectedWire, numbered,
  } = ed;
  return (
    <div className="space-y-2 p-2 pt-0">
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
          ) : null}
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
  );
}

function Tip({ label, side, children }: { label: string; side?: 'top' | 'right'; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  );
}

/** A small drawing of a part, for the tray. */
function PartIcon({ part }: { part: CircuitPart }) {
  const b = partBounds(part)!;
  const size = Math.max(b.w, b.h);
  return (
    <svg viewBox={`${b.x + b.w / 2 - size / 2} ${b.y + b.h / 2 - size / 2} ${size} ${size}`} className="size-4 shrink-0">
      {/* turned like the board view, around the part's middle */}
      <g transform={`rotate(90 ${b.x + b.w / 2} ${b.y + b.h / 2})`}>
        <PartShape part={part} />
      </g>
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
