import { Cable, Hand, MousePointer2, Play, RotateCcw, RotateCw, Sparkles, Trash2, Volume2, VolumeX, Wrench } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { confirmDialog } from '@/lib/backend';
import { cn } from '@/lib/utils';
import { autoCircuit, WIRE } from './autowire';
import type { SimBoard } from './board';
import { type Circuit, type CircuitPart, describeEnd, PART_NAMES, padRef, TURNABLE } from './circuit';
import { type Part, REMOTES, SENSOR_DEFAULTS } from './parts';
import { SimScene, type Tool } from './scene';

type Props = {
  board: SimBoard;
  circuit: Circuit;
  setCircuit: (c: Circuit) => void;
  /** The parts the blocks use, for "Wire it for me". */
  blockParts: Part[];
  dark: boolean;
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

type TrayItem = { label: string; emoji: string; tool: Tool };
const TRAY: TrayItem[] = [
  { label: 'Red LED', emoji: '🔴', tool: { kind: 'place', part: { kind: 'led', color: 'red' } } },
  { label: 'Yellow LED', emoji: '🟡', tool: { kind: 'place', part: { kind: 'led', color: 'yellow' } } },
  { label: 'Green LED', emoji: '🟢', tool: { kind: 'place', part: { kind: 'led', color: 'green' } } },
  { label: 'Blue LED', emoji: '🔵', tool: { kind: 'place', part: { kind: 'led', color: 'blue' } } },
  { label: '220 Ω resistor', emoji: '〰️', tool: { kind: 'resistor', ohms: 220 } },
  { label: '10k resistor', emoji: '〰️', tool: { kind: 'resistor', ohms: 10000 } },
  { label: 'Button', emoji: '🔘', tool: { kind: 'place', part: { kind: 'button' } } },
  { label: 'Knob', emoji: '🎛️', tool: { kind: 'place', part: { kind: 'pot' } } },
  { label: 'Light sensor', emoji: '☀️', tool: { kind: 'place', part: { kind: 'ldr' } } },
  { label: 'Temperature', emoji: '🌡️', tool: { kind: 'place', part: { kind: 'tmp36' } } },
  { label: 'Buzzer', emoji: '🎵', tool: { kind: 'place', part: { kind: 'buzzer' } } },
  { label: 'IR receiver', emoji: '📡', tool: { kind: 'place', part: { kind: 'ir' } } },
  { label: 'Servo', emoji: '⚙️', tool: { kind: 'place', part: { kind: 'servo' } } },
  { label: 'LCD screen', emoji: '🖥️', tool: { kind: 'place', part: { kind: 'lcd' } } },
];
const WIRE_COLORS = [WIRE.red, WIRE.black, ...WIRE.signal.slice(0, 6)];
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

const sameTool = (a: Tool, b: Tool) => JSON.stringify(a) === JSON.stringify(b);

function toolHint(tool: Tool, pending: boolean) {
  switch (tool.kind) {
    case 'select':
      return 'Click a part or wire to pick it. Drag parts to move them. Delete removes, R turns an LED.';
    case 'place':
      return tool.part.kind === 'servo' || tool.part.kind === 'lcd'
        ? `Click on the table to put the ${PART_NAMES[tool.part.kind]} down.`
        : `Click a breadboard hole to push the ${PART_NAMES[tool.part.kind]} in.`;
    case 'wire':
      return pending ? 'Now click where the other end goes. Right-click or Esc to cancel.' : 'Click a hole, an Arduino pin or a pad to start a wire.';
    case 'resistor':
      return pending ? 'Click the hole for the other leg.' : 'Click the hole for the first leg of the resistor.';
  }
}

export function SimulatorPanel({ board, circuit, setCircuit, blockParts, dark, sound, setSound }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<SimScene | null>(null);
  const snap = useSyncExternalStore(board.subscribe, board.snapshot);
  const [mode, setMode] = useState<'play' | 'edit'>('play');
  const [tool, setTool] = useState<Tool>({ kind: 'select' });
  const [wireColor, setWireColor] = useState<number>(WIRE.signal[0]);
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const circuitRef = useRef(circuit);
  circuitRef.current = circuit;

  useEffect(() => {
    if (!host.current) return;
    const s = new SimScene(host.current, {
      onPress: (id, down) => board.setPressed(id, down),
      onTurn: (id, value) => board.setValue(id, value),
      getValue: (id) => board.getValue(id),
      onChange: (c) => setCircuit(c),
      onSelect: setSelected,
      onHover: setHover,
      onPending: setPending,
    });
    scene.current = s;
    return () => {
      s.dispose();
      scene.current = null;
    };
  }, [board, setCircuit]);

  useEffect(() => scene.current?.setCircuit(circuit), [circuit, board]);
  useEffect(() => scene.current?.setDark(dark), [dark, board]);
  useEffect(() => scene.current?.update(snap), [snap]);
  useEffect(() => scene.current?.setMode(mode), [mode, board]);
  useEffect(() => scene.current?.setTool(tool), [tool, board]);
  useEffect(() => scene.current?.setSelected(mode === 'edit' ? selected : null), [selected, mode, board]);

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
      if (target.closest('input, textarea, [contenteditable], .blocklyWidgetDiv')) return;
      if (e.key === 'Escape') {
        if (pending) scene.current?.cancelPending();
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

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="relative min-h-0 flex-1 overflow-hidden" data-testid="sim-view">
        <div ref={host} className="absolute inset-0" />

        <div className="absolute top-2 left-2 flex rounded-lg border bg-card/95 p-[3px] shadow-sm" role="radiogroup" aria-label="Simulator mode">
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
                'flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-bold text-muted-foreground transition-colors',
                mode === m && 'bg-primary text-primary-foreground',
              )}
            >
              {m === 'play' ? <Play className="size-4" /> : <Wrench className="size-4" />}
              {m === 'play' ? 'Play' : 'Build circuit'}
            </button>
          ))}
        </div>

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

        {parts.length === 0 && mode === 'play' && (
          <div className="absolute inset-x-3 bottom-9 flex flex-wrap items-center gap-2 rounded-xl border bg-card/95 px-3 py-2 text-sm font-semibold shadow-sm">
            <span className="flex-1 text-muted-foreground">The breadboard is empty. Build the circuit yourself, or let me wire it from your blocks.</span>
            <Button size="sm" variant="outline" onClick={() => setMode('edit')}>
              <Wrench /> Build circuit
            </Button>
            <Button size="sm" onClick={wireForMe} disabled={blockParts.length === 0}>
              <Sparkles /> Wire it for me
            </Button>
          </div>
        )}

        <div className="pointer-events-none absolute bottom-2 left-2 max-w-[calc(100%-1rem)] truncate rounded-md bg-card/85 px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
          {mode === 'edit'
            ? `${hover ? `${describeEnd(hover, circuit)} · ` : ''}${toolHint(tool, pending)}`
            : 'Drag to look around · scroll to zoom · click buttons and turn knobs'}
        </div>
      </div>

      {mode === 'edit' ? (
        // a fixed height, so the 3D view doesn't jump when something is picked
        <div className="h-[15.5rem] max-h-[50%] shrink-0 space-y-2 overflow-y-auto border-t p-2.5">
          <div className="flex flex-wrap gap-1.5">
            <TrayButton active={tool.kind === 'select'} onClick={() => setTool({ kind: 'select' })}>
              <MousePointer2 className="size-4" /> Pick
            </TrayButton>
            <TrayButton active={tool.kind === 'wire'} onClick={() => setTool({ kind: 'wire', color: wireColor })}>
              <Cable className="size-4" /> Wire
            </TrayButton>
            {tool.kind === 'wire' && (
              <div className="flex items-center gap-1 rounded-lg border px-1.5">
                {WIRE_COLORS.map((c) => (
                  <button
                    key={c}
                    aria-label={`Wire colour ${hex(c)}`}
                    onClick={() => {
                      setWireColor(c);
                      setTool({ kind: 'wire', color: c });
                    }}
                    className={cn('size-5 rounded-full border-2', wireColor === c ? 'border-foreground' : 'border-transparent')}
                    style={{ background: hex(c) }}
                  />
                ))}
              </div>
            )}
            <div className="flex-1" />
            <Button size="sm" variant="outline" onClick={wireForMe} disabled={blockParts.length === 0}>
              <Sparkles /> Wire it for me
            </Button>
            <Button size="sm" variant="ghost" onClick={clearAll} disabled={parts.length + circuit.wires.length === 0}>
              Clear all
            </Button>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-1.5">
            {TRAY.map((item) => (
              <TrayButton key={item.label} active={sameTool(tool, item.tool)} onClick={() => setTool(item.tool)}>
                <span className="text-base leading-none">{item.emoji}</span>
                <span className="truncate">{item.label}</span>
              </TrayButton>
            ))}
          </div>
          {!selectedPart && !selectedWire && (
            <div className="flex h-11 items-center rounded-lg border border-dashed px-2.5 text-sm font-semibold text-muted-foreground">
              Pick a part from the tray, or click one on the board to move, turn or remove it.
            </div>
          )}
          {(selectedPart || selectedWire) && (
            <div className="flex h-11 items-center gap-2 rounded-lg bg-muted px-2.5 text-sm font-bold">
              <span className="flex-1 truncate">
                {selectedPart
                  ? `${selectedPart.kind === 'led' ? `${selectedPart.color} ` : ''}${PART_NAMES[selectedPart.kind]}${selectedPart.kind === 'resistor' ? ` (${selectedPart.ohms! >= 1000 ? `${selectedPart.ohms! / 1000}k` : `${selectedPart.ohms} Ω`})` : ''}`
                  : `Wire from ${describeEnd(selectedWire!.a, circuit)} to ${describeEnd(selectedWire!.b, circuit)}`}
              </span>
              {selectedPart && TURNABLE.includes(selectedPart.kind) && (
                <Button size="sm" variant="outline" onClick={() => turn(selectedPart.id)}>
                  <RotateCw /> Turn
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => remove(selected!)}>
                <Trash2 /> Remove
              </Button>
            </div>
          )}
          <Issues issues={issues} />
        </div>
      ) : (
        (buttons.length + sensors.length > 0 || ir || issues.length > 0) && (
          <div className="max-h-[45%] shrink-0 space-y-3 overflow-y-auto border-t p-3">
            <Issues issues={issues} />
            {buttons.length > 0 && (
              <div className="flex flex-wrap gap-2">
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
                      'flex h-9 select-none items-center gap-1.5 rounded-lg border px-3 text-sm font-bold transition-colors',
                      snap.pressed.has(b.id) ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-accent',
                    )}
                  >
                    <Hand className="size-4" /> Hold {numbered(b)}
                  </button>
                ))}
              </div>
            )}
            {sensors.map((s) => {
              const raw = snap.values.get(s.id) ?? 0;
              const temp = s.kind === 'tmp36';
              const value = temp ? celsiusFromRaw(raw) : raw;
              return (
                <label key={s.id} className="block">
                  <span className="mb-1 flex justify-between text-sm font-bold">
                    <span>
                      {s.kind === 'pot' ? '🎛️' : s.kind === 'ldr' ? '☀️' : '🌡️'} {numbered(s)}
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
                      board.setValue(s.id, temp ? rawFromCelsius(v) : v);
                    }}
                  />
                  {s.kind === 'ldr' && (
                    <span className="flex justify-between text-xs text-muted-foreground">
                      <span>dark</span>
                      <span>bright</span>
                    </span>
                  )}
                </label>
              );
            })}
            {ir && (
              <div>
                <div className="mb-1 text-sm font-bold">📡 Remote control</div>
                <div className={cn('grid gap-1.5', remote?.kind === 'ir' && remote.remote === 'kit' ? 'grid-cols-7' : 'grid-cols-5')}>
                  {REMOTES[remote?.kind === 'ir' ? remote.remote : 'mini'].map((btn) => (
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
        )
      )}
    </div>
  );
}

function TrayButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition-colors',
        active ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-accent',
      )}
    >
      {children}
    </button>
  );
}

function Issues({ issues }: { issues: { level: 'error' | 'warn'; text: string }[] }) {
  if (issues.length === 0) return null;
  return (
    <ul className="space-y-1 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
      {issues.slice(0, 6).map((i, n) => (
        <li key={n} className={cn(i.level === 'error' && 'text-red-600 dark:text-red-300')}>
          {i.level === 'error' ? '⛔' : '⚠️'} {i.text}
        </li>
      ))}
      {issues.length > 6 && <li className="text-xs opacity-75">…and {issues.length - 6} more</li>}
    </ul>
  );
}
