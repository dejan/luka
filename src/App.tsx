import {
  BookOpen,
  Check,
  ChevronDown,
  Code2,
  FilePlus2,
  FolderOpen,
  ListTree,
  Loader2,
  Cpu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  Save,
  Sun,
  Terminal,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { arduinoGenerator, Blockly, defaultWorkspace, emptyWorkspace, examples } from '@/blockly';
import { BlocklyEditor, type BlocklyEditorHandle } from '@/components/BlocklyEditor';
import { CodePanel } from '@/components/CodePanel';
import { OutputPanel } from '@/components/OutputPanel';
import { SerialMonitor } from '@/components/SerialMonitor';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { type Status, UploadStatus } from '@/components/UploadStatus';
import { useTheme } from '@/hooks';
import {
  BOARDS,
  compileSketch,
  confirmDialog,
  isDesktop,
  listPorts,
  openFile,
  type Port,
  saveFile,
  serialClose,
  serialOpen,
} from '@/lib/backend';
import { explainFailure } from '@/lib/messages';
import { fileNameFor, nameFromPath, parseProject, serializeProject } from '@/lib/project';
import { SimBoard } from '@/sim/board';
import { type Circuit, emptyCircuit } from '@/sim/circuit';
import { BlockRunner } from '@/sim/interpreter';
import { type Part, partsFromWorkspace, partsKey } from '@/sim/parts';
import { sendSimSerial } from '@/sim/serial';
import { SimulatorPanel } from '@/sim/SimulatorPanel';
import { useSimSound } from '@/sim/sound';

const AUTOSAVE_KEY = 'diagrammatic.autosave';
const PANEL_KEY = 'diagrammatic.panel';
const SIDEBAR_HIDDEN_KEY = 'diagrammatic.sidebar.hidden';
const DEVICE_KEY = 'diagrammatic.device';
const SIM_SPLIT_KEY = 'diagrammatic.sim.split';
const SIM_SOUND_KEY = 'diagrammatic.sim.sound';
/** Width of the icon ribbon on the far left. */
const RIBBON = 44;
/** On macOS the window's title bar is hidden and its controls sit over our window bar. */
const isMacDesktop = isDesktop && navigator.userAgent.includes('Mac');

type View = 'code' | 'output' | 'serial';
const VIEWS: { id: View; label: string; icon: React.ReactNode }[] = [
  { id: 'code', label: 'Code', icon: <Code2 /> },
  { id: 'output', label: 'Output', icon: <ListTree /> },
  { id: 'serial', label: 'Serial Monitor', icon: <Terminal /> },
];

function loadAutosave() {
  try {
    const text = localStorage.getItem(AUTOSAVE_KEY);
    if (text) return parseProject(text);
  } catch {
    /* ignore a broken autosave */
  }
  return null;
}

export default function App() {
  const { dark, toggle: toggleTheme } = useTheme();
  const editor = useRef<BlocklyEditorHandle>(null);
  const [autosave] = useState(loadAutosave);

  const [code, setCode] = useState('');
  const [name, setName] = useState(autosave?.name ?? 'My project');
  const [filePath, setFilePath] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [board, setBoard] = useState(autosave?.board ?? BOARDS[0].fqbn);
  /** While true, the board follows whatever Arduino is plugged in. Picking one by hand turns it off. */
  const [boardAuto, setBoardAuto] = useState(true);
  const boardAutoRef = useRef(boardAuto);
  boardAutoRef.current = boardAuto;

  const [ports, setPorts] = useState<Port[]>([]);
  const [port, setPort] = useState<string | null>(null);
  const portRef = useRef(port);
  portRef.current = port;
  const [scanning, setScanning] = useState(false);

  // ── The virtual Arduino ───────────────────────────────────────────
  /** Upload goes to the virtual Arduino next to the blocks instead of a USB board. */
  const [virtual, setVirtual] = useState(() => {
    const saved = localStorage.getItem(DEVICE_KEY);
    return saved ? saved === 'virtual' : !isDesktop;
  });
  useEffect(() => localStorage.setItem(DEVICE_KEY, virtual ? 'virtual' : 'usb'), [virtual]);
  const [simBoard] = useState(() => new SimBoard());
  const [circuit, setCircuit] = useState<Circuit>(() => autosave?.circuit ?? emptyCircuit());
  const circuitBaseline = useRef(JSON.stringify(circuit));
  const [blockParts, setBlockParts] = useState<Part[]>([]);
  const runner = useRef<BlockRunner | null>(null);
  const [running, setRunning] = useState(false);
  const [simSplit, setSimSplit] = useState(() => Number(localStorage.getItem(SIM_SPLIT_KEY)) || 0.5);
  useEffect(() => localStorage.setItem(SIM_SPLIT_KEY, String(simSplit)), [simSplit]);
  const [simSound, setSimSound] = useState(() => localStorage.getItem(SIM_SOUND_KEY) !== 'off');
  useEffect(() => localStorage.setItem(SIM_SOUND_KEY, simSound ? 'on' : 'off'), [simSound]);
  useSimSound(simBoard, virtual && simSound);
  const splitHost = useRef<HTMLDivElement>(null);

  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [log, setLog] = useState<string[]>([]);
  // The panel on the right: Code, Output and Serial Monitor. Collapsed until opened.
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem(PANEL_KEY) === 'open');
  useEffect(() => localStorage.setItem(PANEL_KEY, panelOpen ? 'open' : 'closed'), [panelOpen]);
  const [view, setView] = useState<View>('code');
  function showView(next: View) {
    setView(next);
    setPanelOpen(true);
  }
  /** Opens the panel on `next`, or closes it when that view is already showing. */
  function toggleView(next: View) {
    if (panelOpen && view === next) setPanelOpen(false);
    else showView(next);
  }
  const [serialConnected, setSerialConnected] = useState(false);
  const [panelWidth, setPanelWidth] = useState(440);
  // The block sidebar: hidden or shown (toggle in the window bar), and its width.
  const [sidebarHidden, setSidebarHidden] = useState(() => localStorage.getItem(SIDEBAR_HIDDEN_KEY) === 'true');
  useEffect(() => localStorage.setItem(SIDEBAR_HIDDEN_KEY, String(sidebarHidden)), [sidebarHidden]);
  const [sidebarWidth, setSidebarWidth] = useState(0);
  const busy = status.kind === 'busy';

  // ── Code generation + autosave ────────────────────────────────────
  // The workspace as last loaded or saved; "dirty" means it differs from this.
  const baseline = useRef<string | null>(null);
  const [blocksDirty, setBlocksDirty] = useState(false);
  const handleChange = useCallback((ws: Blockly.WorkspaceSvg) => {
    setCode(arduinoGenerator.generateSketch(ws));
    const current = JSON.stringify(Blockly.serialization.workspaces.save(ws));
    if (baseline.current === null) baseline.current = current;
    setBlocksDirty(current !== baseline.current);
    // The parts the blocks use: for "Wire it for me" and the virtual Arduino's hints.
    const parts = partsFromWorkspace(ws);
    setBlockParts((prev) => (partsKey(prev) === partsKey(parts) ? prev : parts));
    simBoard.setUsedPins(parts.flatMap((p) => ('pin' in p ? [p.pin] : [])));
  }, [simBoard]);
  useEffect(() => setDirty(blocksDirty || JSON.stringify(circuit) !== circuitBaseline.current), [blocksDirty, circuit]);

  useEffect(() => {
    const id = setTimeout(() => {
      const ws = editor.current?.save();
      if (ws) localStorage.setItem(AUTOSAVE_KEY, serializeProject(name, board, ws, circuit));
    }, 500);
    return () => clearTimeout(id);
  }, [code, name, board, circuit]);

  // ── Ports ─────────────────────────────────────────────────────────
  /** Looks for USB boards, picks a port and (unless the user chose one) the board. Returns the chosen port. */
  const refreshPorts = useCallback(async (): Promise<string | null> => {
    if (!isDesktop) return null;
    setScanning(true);
    try {
      const found = await listPorts();
      setPorts(found);
      const current = portRef.current;
      const chosen =
        current && found.some((p) => p.address === current)
          ? current
          : ((found.find((p) => p.boardName) ?? found[0])?.address ?? null);
      setPort(chosen);
      const detected = found.find((p) => p.address === chosen)?.fqbn;
      if (boardAutoRef.current && detected && BOARDS.some((b) => b.fqbn === detected)) setBoard(detected);
      return chosen;
    } catch (e) {
      console.error(e);
      return null;
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    refreshPorts();
    const id = setInterval(() => {
      if (!document.hidden) refreshPorts();
    }, 4000);
    return () => clearInterval(id);
  }, [refreshPorts]);

  // ── Project files ─────────────────────────────────────────────────
  function loadProject(projectName: string, workspace: object, path: string | null, fqbn?: string, nextCircuit?: Circuit) {
    stopVirtual();
    baseline.current = null;
    editor.current?.load(workspace);
    const c = nextCircuit ?? emptyCircuit();
    circuitBaseline.current = JSON.stringify(c);
    setCircuit(c);
    setName(projectName);
    setFilePath(path);
    if (fqbn) setBoard(fqbn);
    setBlocksDirty(false);
  }

  async function confirmDiscard() {
    return !dirty || (await confirmDialog('Your changes are not saved. Continue anyway?'));
  }

  async function newProject() {
    if (!(await confirmDiscard())) return;
    loadProject('My project', emptyWorkspace, null);
  }

  async function open() {
    if (!(await confirmDiscard())) return;
    try {
      const file = await openFile();
      if (!file) return;
      const project = parseProject(file.contents);
      loadProject(isDesktop ? nameFromPath(file.path) : project.name, project.workspace, isDesktop ? file.path : null, project.board, project.circuit);
    } catch (e) {
      setStatus({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }

  const save = useCallback(async () => {
    const ws = editor.current?.save();
    if (!ws) return;
    try {
      const path = await saveFile(serializeProject(name, board, ws, circuit), fileNameFor(name), filePath);
      if (!path) return;
      if (isDesktop) {
        setFilePath(path);
        setName(nameFromPath(path));
      }
      baseline.current = JSON.stringify(ws);
      circuitBaseline.current = JSON.stringify(circuit);
      setBlocksDirty(false);
      setDirty(false);
      setStatus({ kind: 'success', message: 'Saved' });
      setTimeout(() => setStatus((s) => (s.kind === 'success' ? { kind: 'idle' } : s)), 1500);
    } catch (e) {
      setStatus({ kind: 'error', message: `Could not save: ${e}` });
    }
  }, [name, board, filePath, circuit]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save]);

  // ── Upload: compile and upload in one go, or run on the virtual Arduino ──
  const boardName = BOARDS.find((b) => b.fqbn === board)?.name ?? 'Arduino';

  function stopVirtual() {
    runner.current?.stop();
    runner.current = null;
    setRunning(false);
    simBoard.reset();
  }

  /** Runs the blocks on the virtual Arduino, from the start, like a fresh upload. */
  function runVirtual() {
    const ws = editor.current?.workspace();
    if (!ws) return;
    stopVirtual();
    const r = new BlockRunner(simBoard, {
      highlight: (id) => ws.highlightBlock(id),
      print: sendSimSerial,
    });
    runner.current = r;
    setRunning(true);
    setStatus({ kind: 'success', message: 'Your program is running on the virtual Arduino.' });
    setTimeout(() => setStatus((s) => (s.kind === 'success' ? { kind: 'idle' } : s)), 2000);
    r.runProgram(ws)
      .catch((e) => {
        if (runner.current === r) setStatus({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
      })
      .finally(() => {
        if (runner.current === r) {
          runner.current = null;
          setRunning(false);
        }
      });
  }
  useEffect(() => () => runner.current?.stop(), []);

  async function run() {
    if (busy) return;
    if (virtual) return runVirtual();
    if (!isDesktop) {
      setStatus({ kind: 'error', message: 'Running on a board needs the Diagrammatic desktop app.' });
      return;
    }
    setLog([]);
    setStatus({ kind: 'busy', step: 'check', message: 'Checking your program…' });

    // Look again right before uploading, in case the board was just plugged in.
    const target = await refreshPorts();
    if (!target) setStatus({ kind: 'busy', message: 'Checking your program…' });
    const reopenSerial = !!target && serialConnected;
    if (reopenSerial) {
      await serialClose();
      setSerialConnected(false);
    }
    try {
      const result = await compileSketch(code, board, target, (line) => {
        setLog((l) => [...l, line]);
        // arduino-cli prints the size summary when compiling is done and uploading starts.
        if (target && /^Sketch uses|^Global variables use/.test(line)) {
          setStatus({ kind: 'busy', step: 'upload', message: `Sending it to the ${boardName}…` });
        }
      });
      if (!result.success) {
        setStatus({ kind: 'error', message: explainFailure(result.output) });
        showView('output');
      } else if (!target) {
        setStatus({
          kind: 'notice',
          message: 'Your program looks good. Plug in your Arduino with the USB cable and press Upload again, or pick the virtual Arduino at the top.',
        });
      } else {
        setStatus({ kind: 'success', message: `Done. Your program is running on the ${boardName}.` });
      }
    } catch (e) {
      setStatus({ kind: 'error', message: String(e) });
    } finally {
      if (reopenSerial && target) {
        // Give the board a moment to restart after uploading.
        setTimeout(() => {
          serialOpen(target, 9600)
            .then(() => setSerialConnected(true))
            .catch(() => {});
        }, 1500);
      }
    }
  }

  const runRef = useRef(run);
  runRef.current = run;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        runRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ── Resizable side panel ──────────────────────────────────────────
  function startResize(e: React.PointerEvent) {
    const startX = e.clientX;
    const startWidth = panelWidth;
    const move = (ev: PointerEvent) =>
      setPanelWidth(Math.min(Math.max(startWidth - (ev.clientX - startX), 280), window.innerWidth * 0.6));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function startSplitResize(e: React.PointerEvent) {
    e.preventDefault();
    const host = splitHost.current;
    if (!host) return;
    const rect = host.getBoundingClientRect();
    const move = (ev: PointerEvent) =>
      setSimSplit(Math.min(0.75, Math.max(0.25, (rect.right - ev.clientX) / rect.width)));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function chooseVirtual(on: boolean) {
    if (!on) stopVirtual();
    setVirtual(on);
  }

  const selectedPort = ports.find((p) => p.address === port);

  return (
    <TooltipProvider delayDuration={400}>
      <div className="flex h-full flex-col">
        {/* ── Top bar ─────────────────────────────────────────────── */}
        {/* ── Window bar. On macOS the window controls sit in its left end (titleBarStyle Overlay). */}
        <header data-tauri-drag-region className="relative z-10 flex h-10 shrink-0 items-stretch border-b bg-background">
          <div
            data-tauri-drag-region
            className={cn('flex shrink-0 items-center justify-end border-r px-1.5', isMacDesktop && 'pl-20')}
            style={{ width: Math.max(RIBBON + (sidebarHidden ? 0 : sidebarWidth), isMacDesktop ? 120 : 0) }}
          >
            <IconButton
              label={sidebarHidden ? 'Show blocks' : 'Hide blocks'}
              className="size-7"
              onClick={() => setSidebarHidden(!sidebarHidden)}
            >
              {sidebarHidden ? <PanelLeftOpen /> : <PanelLeftClose />}
            </IconButton>
          </div>
          {/* The project, as a tab. */}
          <div className="flex items-end pl-1.5">
            <div className="relative top-px z-10 flex h-8 items-center gap-1 rounded-t-md border border-b-0 bg-canvas px-2">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                style={{ width: `${Math.max(name.length, 6) + 1}ch` }}
                className="h-6 max-w-64 rounded bg-transparent px-1 text-[13px] outline-none focus:bg-muted"
                aria-label="Project name"
              />
              <span
                className={cn('size-1.5 rounded-full', dirty ? 'bg-muted-foreground' : 'bg-transparent')}
                title={dirty ? 'Not saved' : undefined}
              />
            </div>
          </div>
          <div data-tauri-drag-region className="flex flex-1 items-center justify-end gap-1 pr-1.5">
              <DropdownMenu>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <button className="flex h-7 max-w-72 items-center gap-1.5 rounded-md px-2 text-[13px] text-muted-foreground hover:bg-muted hover:text-foreground">
                        {virtual ? (
                          <Cpu className="size-3.5 shrink-0" />
                        ) : (
                          <span
                            className={cn('size-1.5 shrink-0 rounded-full', selectedPort ? 'bg-success' : 'bg-muted-foreground/40')}
                          />
                        )}
                        <span className="truncate">
                          {virtual
                            ? 'Virtual Arduino Uno'
                            : !isDesktop
                              ? 'Desktop app only'
                              : selectedPort
                                ? `${boardName} · ${shortPort(selectedPort.address)}`
                                : 'No Arduino plugged in'}
                        </span>
                        <ChevronDown className="size-3 opacity-60" />
                      </button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  <TooltipContent>
                    {virtual
                      ? 'A pretend Arduino on a breadboard, next to your blocks'
                      : selectedPort
                        ? boardAuto
                          ? 'Found automatically. Click to change.'
                          : 'Board and USB port'
                        : 'Plug in your Arduino with the USB cable'}
                  </TooltipContent>
                </Tooltip>
                <DropdownMenuContent align="end" className="w-72">
                  <DropdownMenuLabel>Virtual</DropdownMenuLabel>
                  <MenuChoice checked={virtual} onSelect={() => chooseVirtual(true)}>
                    Virtual Arduino Uno
                  </MenuChoice>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>Board</DropdownMenuLabel>
                  {!isDesktop && (
                    <p className="px-2 pb-1.5 text-xs text-muted-foreground">Real boards need the desktop app.</p>
                  )}
                  <MenuChoice disabled={!isDesktop} checked={!virtual && boardAuto} onSelect={() => {
                    chooseVirtual(false);
                    setBoardAuto(true);
                    const detected = selectedPort?.fqbn;
                    if (detected && BOARDS.some((b) => b.fqbn === detected)) setBoard(detected);
                  }}>
                    Find automatically
                  </MenuChoice>
                  {BOARDS.map((b) => (
                    <MenuChoice
                      key={b.fqbn}
                      disabled={!isDesktop}
                      checked={!virtual && !boardAuto && board === b.fqbn}
                      onSelect={() => {
                        chooseVirtual(false);
                        setBoardAuto(false);
                        setBoard(b.fqbn);
                      }}
                    >
                      {b.name}
                    </MenuChoice>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>USB port</DropdownMenuLabel>
                  {ports.length === 0 && (
                    <p className="px-2 pb-1.5 text-xs text-muted-foreground">Nothing plugged in yet.</p>
                  )}
                  {ports.map((p) => (
                    <MenuChoice
                      key={p.address}
                      checked={!virtual && p.address === port}
                      onSelect={() => {
                        chooseVirtual(false);
                        setPort(p.address);
                      }}
                    >
                      {p.boardName ? `${p.boardName} (${p.address})` : p.label || p.address}
                    </MenuChoice>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    disabled={!isDesktop}
                    onSelect={(e) => {
                      e.preventDefault();
                      refreshPorts();
                    }}
                  >
                    <RefreshCw className={cn('size-3.5', scanning && 'animate-spin')} />
                    Look for boards again
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button onClick={run} disabled={busy} size="sm" className="h-7 min-w-20">
                  {busy ? <Loader2 className="animate-spin" /> : <Upload className="size-3.5" />}
                  {status.kind === 'busy' ? (status.step === 'upload' ? 'Uploading…' : 'Checking…') : 'Upload'}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {virtual
                  ? running
                    ? 'Start the program again on the virtual Arduino'
                    : 'Run the program on the virtual Arduino'
                  : selectedPort
                    ? `Check the program and put it on the ${boardName}`
                    : 'Check the program'}{' '}
                (Ctrl+Enter)
              </TooltipContent>
            </Tooltip>
            <IconButton
              label={panelOpen ? 'Hide side panel' : 'Show side panel'}
              className="size-7"
              onClick={() => (panelOpen ? setPanelOpen(false) : showView(view))}
            >
              {panelOpen ? <PanelRightClose /> : <PanelRightOpen />}
            </IconButton>
          </div>
        </header>

        <div className="flex min-h-0 flex-1">
          {/* ── Ribbon: project actions down the left edge, as in Obsidian. */}
          <nav className="flex w-11 shrink-0 flex-col items-center gap-0.5 border-r bg-background py-1.5" aria-label="Project">
            <IconButton label="New project" side="right" className="size-8" onClick={newProject}>
              <FilePlus2 />
            </IconButton>
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="size-8" aria-label="Examples">
                      <BookOpen />
                    </Button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent side="right">Examples</TooltipContent>
              </Tooltip>
              <DropdownMenuContent side="right" align="start" className="w-72">
                <DropdownMenuLabel>Start from an example</DropdownMenuLabel>
                {examples.map((ex) => (
                  <DropdownMenuItem
                    key={ex.id}
                    onSelect={async () => (await confirmDiscard()) && loadProject(ex.name, ex.workspace, null)}
                  >
                    <span className="flex flex-col gap-0.5 py-0.5">
                      <span className="font-medium">{ex.name}</span>
                      <span className="text-xs text-muted-foreground">{ex.description}</span>
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <IconButton label="Open project" side="right" className="size-8" onClick={open}>
              <FolderOpen />
            </IconButton>
            <IconButton label="Save project (Ctrl+S)" side="right" className="size-8" onClick={save}>
              <Save />
            </IconButton>
            <div className="mt-auto" />
            <IconButton label={dark ? 'Dark mode (click for light)' : 'Light mode (click for dark)'} side="right" className="size-8" onClick={toggleTheme}>
              {dark ? <Moon /> : <Sun />}
            </IconButton>
          </nav>

        {/* ── Workspace + side panel ───────────────────────────────── */}
        <main className="relative flex min-h-0 flex-1">
          <div ref={splitHost} className="flex min-w-0 flex-1">
          <div className="relative min-w-0 flex-1">
            <BlocklyEditor
              ref={editor}
              initial={autosave?.workspace ?? defaultWorkspace}
              dark={dark}
              onChange={handleChange}
              sidebarHidden={sidebarHidden}
              onSidebarWidth={setSidebarWidth}
            />
            <UploadStatus
              status={status}
              onDetails={log.length ? () => showView('output') : undefined}
              onDismiss={() => setStatus({ kind: 'idle' })}
            />
          </div>
          {virtual && (
            <>
              <div
                onPointerDown={startSplitResize}
                className="relative w-px shrink-0 cursor-col-resize bg-border transition-colors before:absolute before:inset-y-0 before:-mx-1 before:w-2 hover:bg-ring"
              />
              <section className="min-w-0 shrink-0" style={{ width: `${simSplit * 100}%` }} aria-label="Virtual Arduino">
                <SimulatorPanel
                  board={simBoard}
                  circuit={circuit}
                  setCircuit={setCircuit}
                  blockParts={blockParts}
                  running={running}
                  onStop={stopVirtual}
                  sound={simSound}
                  setSound={setSimSound}
                />
              </section>
            </>
          )}
          </div>
          {/* Kept mounted while collapsed so the Serial Monitor keeps its connection and text. */}
          <div
            hidden={!panelOpen}
            onPointerDown={startResize}
            className="relative w-px shrink-0 cursor-col-resize bg-border transition-colors before:absolute before:inset-y-0 before:-mx-1 before:w-2 hover:bg-ring"
          />
          <aside hidden={!panelOpen} style={{ width: panelWidth }} className="flex shrink-0 flex-col bg-background">
            <div className="flex h-10 shrink-0 items-center gap-2 border-b px-3 text-[13px] font-medium [&_svg]:size-4">
              {VIEWS.find((v) => v.id === view)!.icon}
              {VIEWS.find((v) => v.id === view)!.label}
              <IconButton label="Hide panel" className="ml-auto size-7" onClick={() => setPanelOpen(false)}>
                <PanelRightClose />
              </IconButton>
            </div>
            <div className="min-h-0 flex-1" hidden={view !== 'code'}>
              <CodePanel code={code} />
            </div>
            <div className="min-h-0 flex-1" hidden={view !== 'output'}>
              <OutputPanel lines={log} clear={() => setLog([])} />
            </div>
            <div className="min-h-0 flex-1" hidden={view !== 'serial'}>
              <SerialMonitor port={port} connected={serialConnected} setConnected={setSerialConnected} virtual={virtual} />
            </div>
          </aside>
          <nav className="flex w-11 shrink-0 flex-col items-center gap-1 border-l bg-background py-2" aria-label="Side panel">
            {VIEWS.map((v) => (
              <RailButton key={v.id} label={v.label} active={panelOpen && view === v.id} onClick={() => toggleView(v.id)}>
                {v.icon}
                {v.id === 'serial' && serialConnected && (
                  <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-success" />
                )}
              </RailButton>
            ))}
          </nav>
        </main>
        </div>
      </div>
    </TooltipProvider>
  );
}

function IconButton({
  label,
  side,
  children,
  ...props
}: { label: string; side?: 'top' | 'right' | 'bottom' | 'left'; children: React.ReactNode } & React.ComponentProps<typeof Button>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={label} {...props}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  );
}

/** A menu item with a check mark when it's the current choice. */
function MenuChoice({
  checked,
  children,
  ...props
}: { checked: boolean; children: React.ReactNode } & React.ComponentProps<typeof DropdownMenuItem>) {
  return (
    <DropdownMenuItem {...props}>
      <Check className={cn('size-3.5', !checked && 'invisible')} />
      <span className="truncate">{children}</span>
    </DropdownMenuItem>
  );
}

/** "/dev/cu.usbmodem14101" → "usbmodem14101"; "COM3" stays "COM3". */
function shortPort(address: string) {
  return address.replace(/^\/dev\/(cu\.|tty\.?)?/, '');
}

/** An icon button on the right-hand rail that opens a panel view. */
function RailButton({ label, active, children, ...props }: { label: string; active: boolean; children: React.ReactNode } & React.ComponentProps<typeof Button>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={label}
          aria-pressed={active}
          className={cn('relative', active ? 'bg-muted text-foreground' : 'text-muted-foreground')}
          {...props}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="left">{label}</TooltipContent>
    </Tooltip>
  );
}
