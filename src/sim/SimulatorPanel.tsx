import { Cable, ChevronUp, Hand, Link2, Moon, MousePointer2, RotateCw, Sparkles, Sun, Trash2, TriangleAlert } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { confirmDialog } from '@/lib/backend';
import { cn } from '@/lib/utils';
import { autoCircuitReport, chainAnother, WIRE } from './autowire';
import { Board2D, type Board2DHandle, type Tool } from './Board2D';
import type { SimBoard } from './board';
import { type Circuit, type CircuitPart, describeEnd, DISTANCE, MAX_PIXELS, padRef, partName, pixelCount, STRIP_COUNT, TURNABLE } from './circuit';
import { hex, PartShape, partBounds } from './draw';
import { type Part, REMOTES, SENSOR_DEFAULTS, withPixelChains } from './parts';

type EditorProps = {
  board: SimBoard;
  circuit: Circuit;
  setCircuit: (c: Circuit) => void;
  /** The parts the program uses, for "Assemble it for me". */
  blockParts: Part[];
};

type ViewProps = {
  ed: SimEditor;
  dark: boolean;
};

const VIEW_KEY = 'luka.sim.view';

// three.js is big: load the 3D view only when it's first shown.
import { Loading } from '@/components/Loading';
const View3D = lazy(() => import('./View3D'));

/** TMP36: 10 mV per °C with 500 mV at 0 °C, read by a 10-bit, 5 V converter. */
const celsiusFromRaw = (raw: number) => Math.round(((raw * 5) / 1024 - 0.5) * 100);
const rawFromCelsius = (c: number) => Math.round(((c / 100 + 0.5) * 1024) / 5);

const DEFAULT_VALUES: Partial<Record<CircuitPart['kind'], number>> = {
  pot: SENSOR_DEFAULTS.POT,
  ldr: SENSOR_DEFAULTS.LIGHT,
  tmp36: SENSOR_DEFAULTS.TMP36,
  ultrasonic: DISTANCE.start,
};

type TrayItem = { label: string; short: string; tool: Tool; preview: CircuitPart };
const at = { c: 10, r: 4 };
const place = (label: string, short: string, kind: Exclude<CircuitPart['kind'], 'led' | 'resistor' | 'servo' | 'lcd' | 'pixels' | 'ultrasonic' | 'motor'>): TrayItem => ({
  label,
  short,
  tool: { kind: 'place', part: { kind } },
  preview: { id: 'p', kind, at: kind === 'button' ? { c: 10, r: 6 } : at },
});
/** A part that sits on the desk, wired by its pads. */
const desk = (label: string, short: string, kind: 'servo' | 'lcd' | 'ultrasonic' | 'motor'): TrayItem => ({
  label,
  short,
  tool: { kind: 'place', part: { kind } },
  preview: { id: 'p', kind, pos: { x: 0, z: 0 } },
});
const resistor = (label: string, short: string, ohms: number): TrayItem => ({
  label,
  short,
  tool: { kind: 'resistor', ohms },
  preview: { id: 'p', kind: 'resistor', ohms, at, to: { c: 13, r: 4 } },
});
/** The parts tray, in the groups it's shown in. */
const TRAY: { name: string; items: TrayItem[] }[] = [
  {
    name: 'LEDs',
    items: [
      ...(['red', 'yellow', 'green', 'blue'] as const).map((color): TrayItem => {
        const name = `${color[0].toUpperCase()}${color.slice(1)}`;
        return { label: `${name} LED`, short: name, tool: { kind: 'place', part: { kind: 'led', color } }, preview: { id: 'p', kind: 'led', color, at } };
      }),
      place('RGB LED', 'RGB', 'rgb'),
    ],
  },
  { name: 'Resistors', items: [resistor('220 Ω resistor', '220 Ω', 220), resistor('10k resistor', '10 kΩ', 10000)] },
  {
    name: 'Inputs',
    items: [
      place('Button', 'Button', 'button'),
      place('Tilt switch', 'Tilt', 'tilt'),
      place('Knob', 'Knob', 'pot'),
      place('Light sensor', 'Light', 'ldr'),
      place('Temperature', 'Temp', 'tmp36'),
      place('IR receiver', 'IR', 'ir'),
      desk('Distance sensor (ultrasonic, HC-SR04)', 'Distance', 'ultrasonic'),
    ],
  },
  {
    name: 'Outputs',
    items: [
      place('Buzzer', 'Buzzer', 'buzzer'),
      desk('Servo', 'Servo', 'servo'),
      desk('Motor with its driver board', 'Motor', 'motor'),
      desk('LCD screen', 'LCD', 'lcd'),
      { label: 'LED stick (8 WS2812 LEDs)', short: 'LED stick', tool: { kind: 'place', part: { kind: 'pixels' } }, preview: { id: 'p', kind: 'pixels', pos: { x: 0, z: 0 } } },
      { label: 'LED ring (8 WS2812 LEDs)', short: 'LED ring', tool: { kind: 'place', part: { kind: 'pixels', shape: 'ring' } }, preview: { id: 'p', kind: 'pixels', shape: 'ring', pos: { x: 0, z: 0 } } },
      {
        label: 'LED strip (WS2812 LEDs)',
        short: 'LED strip',
        tool: { kind: 'place', part: { kind: 'pixels', shape: 'strip', count: STRIP_COUNT } },
        preview: { id: 'p', kind: 'pixels', shape: 'strip', count: 8, pos: { x: 0, z: 0 } },
      },
    ],
  },
];
const WIRE_COLORS: [number, string][] = [
  [WIRE.red, 'Red'],
  [WIRE.black, 'Black'],
  [WIRE.signal[0], 'Orange'],
  [WIRE.signal[1], 'Green'],
  [WIRE.signal[2], 'Blue'],
  [WIRE.signal[3], 'Yellow'],
  [WIRE.signal[4], 'Purple'],
  [WIRE.signal[5], 'Cyan'],
];

const sameTool = (a: Tool, b: Tool) => JSON.stringify(a) === JSON.stringify(b);


export type SimEditor = ReturnType<typeof useSimEditor>;

/**
 * What the board view and the Parts and Controls tabs share: the tool in hand, the picked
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
  /** The board is shown in isometric 3D, not flat from above. */
  const [mode3d, setMode3d] = useState(() => localStorage.getItem(VIEW_KEY) === '3d');
  useEffect(() => localStorage.setItem(VIEW_KEY, mode3d ? '3d' : '2d'), [mode3d]);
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

  /** An LED strip's length. */
  const setCount = (id: string, count: number) => {
    const c = circuitRef.current;
    const n = Math.max(1, Math.min(MAX_PIXELS, Math.round(count) || 1));
    setCircuit({ ...c, parts: c.parts.map((p) => (p.id === id ? { ...p, count: n } : p)) });
  };

  /** Another ring (stick, strip) wired on after the end of this one's chain, sharing its pin. */
  const chain = (id: string) => {
    const next = chainAnother(circuitRef.current, id);
    if (!next) return;
    setCircuit(next.circuit);
    setSelected(next.added);
    // the new one may be past the edge of the view
    setTimeout(() => view.current?.fit(next.circuit));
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
    if (circuit.parts.length + circuit.wires.length > 0 && !(await confirmDialog('Replace your circuit with one built from your program?'))) return;
    // Parts there is no room for are left out; the hints under the board name their pins.
    const built = autoCircuitReport(withPixelChains(blockParts, circuit), board.analogOffset).circuit;
    setCircuit(built);
    setSelected(null);
    setTimeout(() => view.current?.fit(built));
  }
  async function clearAll() {
    if (!(await confirmDialog('Take every part and wire off the breadboard?'))) return;
    setCircuit({ parts: [], wires: [] });
    setSelected(null);
  }

  const parts = circuit.parts;
  const buttons = parts.filter((p) => p.kind === 'button');
  const tilts = parts.filter((p) => p.kind === 'tilt');
  const sensors = parts.filter((p) => p.kind === 'pot' || p.kind === 'ldr' || p.kind === 'tmp36' || p.kind === 'ultrasonic');
  const ir = parts.find((p) => p.kind === 'ir');
  /** Something on the board can be pressed, tipped, turned or set by hand. */
  const hasControls = buttons.length + tilts.length + sensors.length > 0 || !!ir;
  const remote = blockParts.find((p) => p.kind === 'ir');
  const issues = snap.electrics.issues;
  const selectedPart = parts.find((p) => p.id === selected);
  const selectedWire = circuit.wires.find((w) => w.id === selected);
  const numbered = (p: CircuitPart) => {
    const same = parts.filter((x) => x.kind === p.kind);
    return same.length > 1 ? `${partName(p)} ${same.indexOf(p) + 1}` : partName(p);
  };

  return {
    board, circuit, setCircuit, blockParts, view, snap, tool, setTool, wireColor, setWireColor,
    selected, hover, setHover, setSelected, setPending, remove, turn, setCount, chain, wireForMe, clearAll, mode3d, setMode3d,
    parts, buttons, tilts, sensors, ir, hasControls, remote, issues, selectedPart, selectedWire, numbered,
  };
}

export function SimulatorView({ ed, dark }: ViewProps) {
  const { board, circuit, setCircuit, view, snap, tool, selected, hover, setHover, setSelected, setPending, mode3d, setMode3d } = ed;
  const [made3d, setMade3d] = useState(mode3d);
  useEffect(() => {
    if (mode3d) setMade3d(true);
  }, [mode3d]);
  return (
    <div className="flex h-full min-h-0 flex-col bg-canvas">
      {/* Double-clicking the empty desk brings the whole board back into view. */}
      <div className="relative min-h-0 flex-1 overflow-hidden" data-testid="sim-view" onDoubleClick={() => !hover && view.current?.fit()}>
        {/* Once 3D has been shown it stays, hidden under the 2D view, so turning it back on is instant. */}
        {(mode3d || made3d) && (
          <Suspense fallback={mode3d ? <Loading label="Loading 3D…" className="bg-canvas" /> : null}>
            <View3D
              ref={mode3d ? view : undefined}
              active={mode3d}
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
        )}
        {!mode3d && (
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


        {/* The one control over the board: flat or in 3D. Its axes show which it is now. */}
        <Button
          variant="ghost"
          size="icon"
          aria-pressed={mode3d}
          aria-label={mode3d ? 'Shown in 3D. Show in 2D' : 'Shown in 2D. Show in 3D'}
          className="absolute right-2 bottom-2 size-7 text-muted-foreground"
          onClick={() => setMode3d(!mode3d)}
        >
          <Axes three={mode3d} />
        </Button>
        <Picked ed={ed} />
        {hover && (
          <div className="pointer-events-none absolute bottom-2 left-2 rounded bg-background/85 px-1.5 py-0.5 text-[11px] text-muted-foreground">
            {describeEnd(hover, circuit)}
          </div>
        )}
      </div>

    </div>
  );
}

/** The Parts tab: wires and the tray of parts, in groups, and the wiring hints. */
export function PartsPanel({ ed }: { ed: SimEditor }) {
  const { tool, setTool, wireColor, setWireColor, issues } = ed;
  return (
    <div className="flex min-h-full flex-col">
      {/* One category per line, never two side by side; a long one wraps within its own rows. */}
      <div className="flex flex-1 flex-col gap-3 p-3">
        {/* Each wire colour is its own tool: picking one takes a wire of that colour in hand. */}
        <Group name="Wires">
          {WIRE_COLORS.map(([c, colorName]) => (
            <Tile
              key={c}
              label={colorName}
              name={`${colorName} wire`}
              active={tool.kind === 'wire' && wireColor === c}
              onClick={() => {
                setWireColor(c);
                setTool({ kind: 'wire', color: c });
              }}
            >
              {/* A black wire would vanish on the dark card, so there it is drawn mid grey. */}
              <Cable
                className={cn('size-5', c === WIRE.black && 'text-[#1b1b1b] dark:text-neutral-400')}
                strokeWidth={2}
                style={c === WIRE.black ? undefined : { color: hex(c) }}
              />
            </Tile>
          ))}
        </Group>
        {TRAY.map((group) => (
          <Group key={group.name} name={group.name}>
            {group.items.map((item) => (
              <Tile key={item.label} label={item.short} name={item.label} active={sameTool(tool, item.tool)} onClick={() => setTool(item.tool)}>
                <PartIcon part={item.preview} />
              </Tile>
            ))}
          </Group>
        ))}
      </div>
      <Issues issues={issues} />
    </div>
  );
}

/** What goes at the right of the tab bar while the Parts tab is open. */
export function PartsActions({ ed }: { ed: SimEditor }) {
  const { circuit, blockParts, parts, wireForMe, clearAll, tool, setTool } = ed;
  return (
    <>
      {/* Pick is always here: strong while picking, subtle while a part or wire is
          in hand, and clicking it then puts that down. */}
      <Tip label="Pick">
        <Button
          size="icon"
          variant="ghost"
          className={cn('size-7', tool.kind === 'select' ? 'text-foreground' : 'text-muted-foreground')}
          aria-label="Pick"
          aria-pressed={tool.kind === 'select'}
          onClick={() => setTool({ kind: 'select' })}
        >
          <MousePointer2 />
        </Button>
      </Tip>
      <Tip label="Assemble it for me">
        <Button size="icon" variant="ghost" className="size-7 text-muted-foreground" onClick={wireForMe} disabled={blockParts.length === 0} aria-label="Assemble it for me">
          <Sparkles />
        </Button>
      </Tip>
      <Tip label="Clear all">
        <Button size="icon" variant="ghost" className="size-7 text-muted-foreground" aria-label="Clear all" onClick={clearAll} disabled={parts.length + circuit.wires.length === 0}>
          <Trash2 />
        </Button>
      </Tip>
    </>
  );
}

/** The Controls tab: what your hands would do to the real parts. One row for each. */
export function ControlsPanel({ ed }: { ed: SimEditor }) {
  const { board, snap, buttons, tilts, sensors, ir, remote, numbered } = ed;
  const title = (p: CircuitPart) => {
    const name = numbered(p);
    return `${name[0].toUpperCase()}${name.slice(1)}`;
  };
  return (
    <div className="grid grid-cols-[minmax(5.5rem,auto)_1fr] px-3 py-1 text-xs [&>*]:border-b [&>*]:py-2.5 [&>*:nth-last-child(-n+2)]:border-b-0">
      {buttons.map((b) => (
        <Row key={b.id} name={title(b)}>
          <button
            aria-label={`Hold ${numbered(b)}`}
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
              'flex h-7 select-none items-center gap-1.5 rounded-md border px-2.5 font-medium',
              snap.pressed.has(b.id) ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-accent',
            )}
          >
            <Hand className="size-3.5" /> Hold to press
          </button>
        </Row>
      ))}
      {tilts.map((t) => {
        const tilted = snap.pressed.has(t.id);
        return (
          <Row key={t.id} name={title(t)}>
            <button
              aria-label={`Tilt ${numbered(t)}`}
              aria-pressed={tilted}
              onClick={() => board.setPressed(t.id, !tilted)}
              className={cn(
                'flex h-7 select-none items-center gap-1.5 rounded-md border px-2.5 font-medium',
                tilted ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-accent',
              )}
            >
              <RotateCw className="size-3.5" /> {tilted ? 'Tilted. Stand it up' : 'Tilt it'}
            </button>
          </Row>
        );
      })}
      {sensors.map((s) => {
        const raw = snap.values.get(s.id) ?? 0;
        const temp = s.kind === 'tmp36';
        const distance = s.kind === 'ultrasonic';
        const value = temp ? celsiusFromRaw(raw) : raw;
        return (
          <Row key={s.id} name={title(s)}>
            {s.kind === 'ldr' && <Moon className="size-3.5 shrink-0 text-muted-foreground" aria-label="dark" />}
            <input
              type="range"
              aria-label={numbered(s)}
              className="min-w-0 flex-1 accent-[var(--primary)]"
              min={temp ? -10 : distance ? DISTANCE.min : 0}
              max={temp ? 50 : distance ? DISTANCE.max : 1023}
              value={value}
              onChange={(e) => {
                const v = Number(e.target.value);
                board.setValue(s.id, temp ? rawFromCelsius(v) : v);
              }}
            />
            {s.kind === 'ldr' && <Sun className="size-3.5 shrink-0 text-muted-foreground" aria-label="bright" />}
            <span className="w-12 shrink-0 text-right font-mono whitespace-nowrap text-muted-foreground">{temp ? `${value} °C` : distance ? `${value} cm` : value}</span>
          </Row>
        );
      })}
      {ir && (
        <Row name="Remote" top>
          <div className={cn('grid flex-1 gap-1', remote?.kind === 'ir' && remote.remote === 'kit' ? 'grid-cols-7' : 'grid-cols-5')}>
            {REMOTES[remote?.kind === 'ir' ? remote.remote : 'mini'].map((btn) => (
              <button
                key={btn.label}
                onClick={() => board.pressRemote(btn.code)}
                className="h-7 rounded-md border bg-card font-medium whitespace-nowrap hover:bg-accent active:scale-95"
                title={`Code ${btn.code}`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        </Row>
      )}
    </div>
  );
}

/** One control: its name, then the thing to press or slide. */
function Row({ name, top, children }: { name: string; top?: boolean; children: React.ReactNode }) {
  return (
    <>
      <div className="flex pr-4 font-medium">
        <span className={top ? 'mt-1.5' : 'self-center'}>{name}</span>
      </div>
      <div className="flex min-w-0 items-center gap-2">{children}</div>
    </>
  );
}

/** The picked part or wire, and what can be done with it. Floats over the board, where the part is. */
function Picked({ ed }: { ed: SimEditor }) {
  const { circuit, selected, selectedPart, selectedWire, turn, remove, setCount, chain } = ed;
  if (!selectedPart && !selectedWire) return null;
  let name: string;
  if (selectedPart) {
    const kind = partName(selectedPart);
    const ohms = selectedPart.ohms ?? 0;
    name =
      selectedPart.kind === 'led'
        ? `${selectedPart.color} ${kind}`
        : selectedPart.kind === 'resistor'
          ? `${ohms >= 1000 ? `${ohms / 1000} kΩ` : `${ohms} Ω`} ${kind}`
          : kind;
    name = `${name[0].toUpperCase()}${name.slice(1)}`;
  } else name = `Wire from ${describeEnd(selectedWire!.a, circuit)} to ${describeEnd(selectedWire!.b, circuit)}`;
  return (
    <div
      role="toolbar"
      aria-label="Picked"
      className="absolute top-2 left-1/2 flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-0.5 rounded-md border bg-background/95 p-0.5 pl-2.5 text-xs font-medium shadow-sm"
    >
      <span className="min-w-0 truncate pr-1.5">{name}</span>
      {selectedPart && TURNABLE.includes(selectedPart.kind) && (
        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => turn(selectedPart.id)}>
          <RotateCw /> Turn
        </Button>
      )}
      {selectedPart?.kind === 'pixels' && selectedPart.shape === 'strip' && (
        <label className="flex items-center gap-1 px-1.5 text-muted-foreground">
          <input
            key={selectedPart.id}
            type="number"
            min={1}
            max={MAX_PIXELS}
            defaultValue={pixelCount(selectedPart)}
            aria-label="How many LEDs"
            className="h-6 w-12 rounded border bg-background px-1 text-xs text-foreground tabular-nums"
            onChange={(e) => e.target.value && setCount(selectedPart.id, Number(e.target.value))}
          />
          LEDs
        </label>
      )}
      {selectedPart?.kind === 'pixels' && selectedPart.pos && (
        <Tip label={`Add another ${partName(selectedPart).replace('LED ', '')} after this one, on the same data pin`}>
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => chain(selectedPart.id)}>
            <Link2 /> Chain {partName(selectedPart).replace('LED ', 'a ')}
          </Button>
        </Tip>
      )}
      <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => remove(selected!)}>
        <Trash2 /> Remove
      </Button>
    </div>
  );
}

/** A named cluster of tiles in the tray. */
function Group({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={name}>
      <div className="mb-1.5 text-[11px] leading-none font-medium text-muted-foreground">{name}</div>
      <div className="flex flex-wrap gap-1">{children}</div>
    </div>
  );
}

/** Something to take in hand: a drawing over a short name. */
function Tile({ label, name, active, onClick, children }: { label: string; name?: string; active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      aria-label={name ?? label}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'flex h-13 w-13 shrink-0 flex-col items-center justify-center gap-1 rounded-lg border bg-card text-[11px] leading-none font-medium outline-none focus-visible:border-ring',
        active ? 'border-foreground ring-1 ring-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
      )}
    >
      <span className="flex size-6 items-center justify-center">{children}</span>
      {label}
    </button>
  );
}

/** Two axes for the flat view, three for the 3D one, drawn like the app's other icons. */
function Axes({ three }: { three: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {three ? (
        <>
          <path d="M12 13V3" />
          <path d="m9 6 3-3 3 3" />
          <path d="m12 13 8.5 5" />
          <path d="M19.4 14.7 20.5 18l-3.5.5" />
          <path d="m12 13-8.5 5" />
          <path d="M4.6 14.7 3.5 18l3.5.5" />
        </>
      ) : (
        <>
          <path d="M5 3v16h16" />
          <path d="m2 6 3-3 3 3" />
          <path d="m18 16 3 3-3 3" />
        </>
      )}
    </svg>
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
  // An RGB LED is clear until it is lit, which says nothing at this size: show its three colors instead.
  if (part.kind === 'rgb')
    return (
      <svg viewBox="0 0 24 24" className="size-6 shrink-0">
        <circle cx={12} cy={8.5} r={5.5} fill="#e5484d" opacity={0.9} />
        <circle cx={8} cy={15} r={5.5} fill="#30a46c" opacity={0.85} />
        <circle cx={16} cy={15} r={5.5} fill="#3e7bfa" opacity={0.85} />
      </svg>
    );
  const b = partBounds(part)!;
  const size = Math.max(b.w, b.h);
  return (
    <svg viewBox={`${b.x + b.w / 2 - size / 2} ${b.y + b.h / 2 - size / 2} ${size} ${size}`} className="size-6 shrink-0 dark:drop-shadow-[0_0_1px_rgb(255_255_255/0.75)]">
      {/* turned like the board view, around the part's middle */}
      <g transform={`rotate(90 ${b.x + b.w / 2} ${b.y + b.h / 2})`}>
        <PartShape part={part} />
      </g>
    </svg>
  );
}

/** Wiring hints: one line pinned under the tray, which opens to show them all. */
function Issues({ issues }: { issues: { level: 'error' | 'warn'; text: string }[] }) {
  const [open, setOpen] = useState(false);
  if (issues.length === 0) return null;
  const many = issues.length > 1;
  const tone = (level: 'error' | 'warn') => (level === 'error' ? 'text-red-600 dark:text-red-300' : undefined);
  return (
    <div className="sticky bottom-0 bg-background" role="status" aria-label="Wiring hints">
      <div className="border-t border-amber-300/60 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
        <button
          className={cn('flex w-full items-center gap-2 text-left', !many && 'cursor-default')}
          aria-expanded={many ? open : undefined}
          onClick={() => many && setOpen(!open)}
        >
          <TriangleAlert className="size-3.5 shrink-0" />
          <span className={cn('min-w-0 flex-1', !(open && many) && 'truncate', tone(issues[0].level))}>{issues[0].text}</span>
          {many && (
            <span className="flex shrink-0 items-center gap-0.5 font-medium">
              {open ? 'Less' : `+${issues.length - 1} more`}
              <ChevronUp className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
            </span>
          )}
        </button>
        {open && many && (
          <ul className="mt-1.5 max-h-36 space-y-1 overflow-y-auto pl-5.5">
            {issues.slice(1).map((i, n) => (
              <li key={n} className={tone(i.level)}>
                {i.text}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
