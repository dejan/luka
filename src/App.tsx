import {
  Box,
  BookOpen,
  CheckCheck,
  Code2,
  FilePlus2,
  FolderOpen,
  Play,
  Square,
  Unplug,
  Zap,
  RefreshCw,
  Save,
  Terminal,
  Upload,
  Usb,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { arduinoGenerator, Blockly, defaultWorkspace, emptyWorkspace, examples } from '@/blockly';
import { BlocklyEditor, type BlocklyEditorHandle } from '@/components/BlocklyEditor';
import { CodePanel } from '@/components/CodePanel';
import { SerialMonitor } from '@/components/SerialMonitor';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { type Status, UploadStatus } from '@/components/UploadStatus';
import { useDarkMode } from '@/hooks';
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
  uploadFirmata,
} from '@/lib/backend';
import { LiveRunner, LiveUnsupported } from '@/live/interpreter';
import { LiveSession, NeedsFirmata } from '@/live/session';
import type { LiveBoard } from '@/live/board';
import { SimBoard } from '@/sim/board';
import { type Part, partsFromWorkspace, partsKey } from '@/sim/parts';
import { autoCircuit } from '@/sim/autowire';
import type { Circuit } from '@/sim/circuit';
import { useSimSound } from '@/sim/sound';
import { explainFailure } from '@/lib/messages';
import { fileNameFor, nameFromPath, parseProject, serializeProject } from '@/lib/project';

const AUTOSAVE_KEY = 'diagrammatic.autosave';

// three.js is big, so the 3D view only loads when the Simulator is opened.
const SimulatorPanel = lazy(() => import('@/sim/SimulatorPanel').then((m) => ({ default: m.SimulatorPanel })));

/** For a project saved before the Simulator had circuits: wire up what its blocks use. */
function circuitFor(workspace: object, fqbn: string): Circuit {
  const ws = new Blockly.Workspace();
  try {
    Blockly.serialization.workspaces.load(workspace, ws);
    return autoCircuit(partsFromWorkspace(ws, fqbn), fqbn.includes(':mega') ? 54 : fqbn.includes(':leonardo') ? 18 : 14);
  } catch {
    return { parts: [], wires: [] };
  } finally {
    ws.dispose();
  }
}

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
  const dark = useDarkMode();
  const editor = useRef<BlocklyEditorHandle>(null);
  const [autosave] = useState(loadAutosave);

  const [code, setCode] = useState('');
  const [name, setName] = useState(autosave?.name ?? 'My project');
  const [filePath, setFilePath] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [board, setBoard] = useState(autosave?.board ?? BOARDS[0].fqbn);

  const [ports, setPorts] = useState<Port[]>([]);
  const [port, setPort] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [log, setLog] = useState<string[]>([]);
  const [showLog, setShowLog] = useState(false);
  const [tab, setTab] = useState('code');
  const [serialConnected, setSerialConnected] = useState(false);
  const [panelWidth, setPanelWidth] = useState(440);
  const busy = status.kind === 'busy';

  // Live mode: the board runs StandardFirmata and blocks run from the computer.
  // Simulator: the same, but against a pretend board drawn in 3D.
  const [mode, setMode] = useState<Mode>('upload');
  const [live, setLive] = useState<LiveSession | null>(null);
  const [running, setRunning] = useState(false);
  const [liveText, setLiveText] = useState('');
  const runner = useRef<{ runner: LiveRunner; rootId: string | null } | null>(null);

  const sim = useMemo(() => new SimBoard(board), [board]);
  const [simParts, setSimParts] = useState<Part[]>([]);
  const [simSound, setSimSound] = useState(true);
  const [circuit, setCircuit] = useState<Circuit>(
    () => autosave?.circuit ?? circuitFor(autosave?.workspace ?? defaultWorkspace, autosave?.board ?? BOARDS[0].fqbn),
  );
  useEffect(() => sim.setCircuit(circuit), [sim, circuit]);
  const editCircuit = useCallback((c: Circuit) => {
    setCircuit(c);
    setDirty(true);
  }, []);
  useEffect(() => {
    sim.setUsedPins(simParts.flatMap((p) => ('pin' in p ? [p.pin] : [])));
  }, [sim, simParts]);
  useSimSound(sim, simSound && mode === 'sim');
  const updateSimParts = useCallback(
    (ws: Blockly.Workspace) => {
      const next = partsFromWorkspace(ws, board);
      setSimParts((current) => (partsKey(current) === partsKey(next) ? current : next));
    },
    [board],
  );
  useEffect(() => {
    const ws = editor.current?.workspace();
    if (ws) updateSimParts(ws);
  }, [updateSimParts]);

  // ── Code generation + autosave ────────────────────────────────────
  // The workspace as last loaded or saved; "dirty" means it differs from this.
  const baseline = useRef<string | null>(null);
  const handleChange = useCallback((ws: Blockly.WorkspaceSvg) => {
    setCode(arduinoGenerator.generateSketch(ws));
    updateSimParts(ws);
    const current = JSON.stringify(Blockly.serialization.workspaces.save(ws));
    if (baseline.current === null) baseline.current = current;
    setDirty(current !== baseline.current);
  }, [updateSimParts]);

  useEffect(() => {
    const id = setTimeout(() => {
      const ws = editor.current?.save();
      if (ws) localStorage.setItem(AUTOSAVE_KEY, serializeProject(name, board, ws, circuit));
    }, 500);
    return () => clearTimeout(id);
  }, [code, name, board, circuit]);

  // ── Ports ─────────────────────────────────────────────────────────
  const refreshPorts = useCallback(async () => {
    if (!isDesktop) return;
    setScanning(true);
    try {
      const found = await listPorts();
      setPorts(found);
      setPort((current) => {
        if (current && found.some((p) => p.address === current)) return current;
        return (found.find((p) => p.boardName) ?? found[0])?.address ?? null;
      });
      // If arduino-cli recognised the board, pick it for the user.
      const known = found.find((p) => p.fqbn);
      if (known?.fqbn && BOARDS.some((b) => b.fqbn === known.fqbn)) setBoard(known.fqbn);
    } catch (e) {
      console.error(e);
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
  function loadProject(projectName: string, workspace: object, path: string | null, fqbn?: string, saved?: Circuit) {
    baseline.current = null;
    editor.current?.load(workspace);
    setCircuit(saved ?? circuitFor(workspace, fqbn ?? board));
    setName(projectName);
    setFilePath(path);
    if (fqbn) setBoard(fqbn);
    setDirty(false);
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
      setDirty(false);
      setStatus({ kind: 'success', message: 'Saved! 💾' });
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

  // ── Compile / upload ──────────────────────────────────────────────
  async function run(upload: boolean) {
    if (!isDesktop) {
      setStatus({ kind: 'error', message: 'Uploading needs the Diagrammatic desktop app.' });
      return;
    }
    if (upload && !port) {
      setStatus({ kind: 'error', message: 'Plug in your Arduino with the USB cable, then pick its port. 🔌' });
      return;
    }
    const reopenSerial = upload && serialConnected;
    if (reopenSerial) {
      await serialClose();
      setSerialConnected(false);
    }
    setLog([]);
    setShowLog(false);
    setStatus({ kind: 'busy', message: upload ? 'Sending your program to the Arduino…' : 'Checking your program…' });
    try {
      const result = await compileSketch(code, board, upload ? port : null, (line) =>
        setLog((l) => [...l, line]),
      );
      if (result.success) {
        setStatus({
          kind: 'success',
          message: upload ? 'Your program is running on the Arduino! 🎉' : 'Looks good! Your program is ready to upload. ✅',
        });
      } else {
        setStatus({ kind: 'error', message: explainFailure(result.output) });
      }
    } catch (e) {
      setStatus({ kind: 'error', message: String(e) });
    } finally {
      if (reopenSerial && port) {
        // Give the board a moment to restart after uploading.
        setTimeout(() => {
          serialOpen(port, 9600)
            .then(() => setSerialConnected(true))
            .catch(() => {});
        }, 1500);
      }
    }
  }

  // ── Live mode ─────────────────────────────────────────────────────
  async function connectLive() {
    if (!isDesktop) {
      setStatus({ kind: 'error', message: 'Live mode needs the Diagrammatic desktop app.' });
      return;
    }
    if (!port) {
      setStatus({ kind: 'error', message: 'Plug in your Arduino with the USB cable, then pick its port. 🔌' });
      return;
    }
    setSerialConnected(false);
    setLog([]);
    setShowLog(false);
    setStatus({ kind: 'busy', message: 'Connecting to the Arduino…' });
    try {
      let session: LiveSession;
      try {
        session = await LiveSession.connect(port, board);
      } catch (e) {
        if (!(e instanceof NeedsFirmata)) throw e;
        setStatus({ kind: 'idle' });
        const ok = await confirmDialog(
          'Live mode needs a small helper program on your Arduino. Put it on the board now? It takes about 10 seconds.',
        );
        if (!ok) return;
        setStatus({ kind: 'busy', message: 'Getting your Arduino ready for Live mode…' });
        const result = await uploadFirmata(board, port, (line) => setLog((l) => [...l, line]));
        if (!result.success) {
          setStatus({ kind: 'error', message: explainFailure(result.output) });
          return;
        }
        session = await LiveSession.connect(port, board);
      }
      setLive(session);
      setStatus({ kind: 'success', message: 'Live mode is on! Click any block to run it. ⚡' });
      setTimeout(() => setStatus((s) => (s.kind === 'success' ? { kind: 'idle' } : s)), 2500);
    } catch (e) {
      setStatus({
        kind: 'error',
        message: e instanceof NeedsFirmata ? "The Arduino didn't answer. Unplug it, plug it back in and try again." : String(e),
      });
    }
  }

  async function stopRunning() {
    runner.current?.runner.stop();
    runner.current = null;
    setRunning(false);
    if (mode === 'sim') sim.reset();
    else await live?.resetPins();
  }

  async function disconnectLive() {
    runner.current?.runner.stop();
    runner.current = null;
    setRunning(false);
    await live?.disconnect();
    setLive(null);
  }

  async function switchMode(next: Mode) {
    if (next === mode) return;
    if (mode === 'live') await disconnectLive();
    if (mode === 'sim') {
      runner.current?.runner.stop();
      runner.current = null;
      setRunning(false);
      sim.reset();
      if (tab === 'sim') setTab('code');
    }
    if (next === 'live' && serialConnected) {
      await serialClose();
      setSerialConnected(false);
    }
    if (next === 'sim') {
      setTab('sim');
      setPanelWidth((w) => Math.max(w, window.innerWidth * 0.5));
    }
    setMode(next);
  }

  /** The board blocks run against: the simulator, or the real one in Live mode. */
  const activeBoard: LiveBoard | null = mode === 'sim' ? sim : (live?.firmata ?? null);

  /** Starts a run; any run already going is stopped first. */
  async function startRun(rootId: string | null, run: (r: LiveRunner) => Promise<unknown>) {
    if (!activeBoard) return;
    runner.current?.runner.stop();
    if (!rootId && mode === 'sim') sim.reset(); // Run starts the pretend board fresh, like a real restart
    const ws = editor.current?.workspace();
    const r = new LiveRunner(activeBoard, {
      highlight: (id) => ws?.highlightBlock(id),
      print: (text) => setLiveText((t) => (t + text).slice(-100_000)),
    });
    runner.current = { runner: r, rootId };
    setRunning(true);
    try {
      await run(r);
    } catch (e) {
      setStatus({ kind: 'error', message: e instanceof LiveUnsupported ? e.message : `Live mode stopped: ${e}` });
    } finally {
      if (runner.current?.runner === r) {
        runner.current = null;
        setRunning(false);
      }
    }
  }

  function runWholeProgram() {
    const ws = editor.current?.workspace();
    if (ws) startRun(null, (r) => r.runProgram(ws));
  }

  function handleBlockClick(block: Blockly.BlockSvg) {
    if (mode === 'upload' || !activeBoard) return;
    const root = block.getRootBlock();
    // Clicking the stack that is running stops it, like Scratch.
    if (runner.current && runner.current.rootId === root.id) {
      stopRunning();
      return;
    }
    startRun(root.id, async (r) => {
      const value = await r.runClicked(block);
      if (value !== undefined) {
        setStatus({ kind: 'success', message: `${root.toString()} → ${typeof value === 'boolean' ? (value ? 'yes' : 'no') : value}` });
      }
    });
  }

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

  const selectedPort = ports.find((p) => p.address === port);

  return (
    <TooltipProvider delayDuration={400}>
      <div className="flex h-full flex-col">
        {/* ── Top bar ─────────────────────────────────────────────── */}
        <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-card px-3">
          <img src="/icon.svg" alt="" className="size-8" />
          <span className="mr-1 hidden text-lg font-black tracking-tight lg:inline">Diagrammatic</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-9 w-44 rounded-lg border border-transparent bg-transparent px-2 text-[15px] font-bold outline-none hover:border-input focus:border-input focus:bg-background"
            aria-label="Project name"
          />
          {dirty && <span className="size-2 rounded-full bg-amber-400" title="Not saved" />}

          <div className="ml-2 flex items-center gap-1">
            <IconButton label="New project" onClick={newProject}>
              <FilePlus2 />
            </IconButton>
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label="Examples">
                      <BookOpen />
                    </Button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent>Examples</TooltipContent>
              </Tooltip>
              <DropdownMenuContent align="start" className="w-72">
                <DropdownMenuLabel>Start from an example</DropdownMenuLabel>
                {examples.map((ex) => (
                  <DropdownMenuItem
                    key={ex.id}
                    onSelect={async () => (await confirmDiscard()) && loadProject(ex.name, ex.workspace, null)}
                  >
                    <span className="text-xl">{ex.emoji}</span>
                    <span className="flex flex-col">
                      <span>{ex.name}</span>
                      <span className="text-xs font-normal text-muted-foreground">{ex.description}</span>
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <IconButton label="Open project" onClick={open}>
              <FolderOpen />
            </IconButton>
            <IconButton label="Save project (Ctrl+S)" onClick={save}>
              <Save />
            </IconButton>
          </div>

          <div className="ml-auto flex items-center gap-2">
            <Select value={board} onValueChange={setBoard}>
              <SelectTrigger className="w-44" aria-label="Board">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BOARDS.map((b) => (
                  <SelectItem key={b.fqbn} value={b.fqbn}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={port ?? ''} onValueChange={setPort} disabled={!isDesktop}>
              <SelectTrigger className="w-52" aria-label="USB port">
                <Usb className="size-4 opacity-60" />
                <SelectValue placeholder={isDesktop ? 'No Arduino found' : 'Desktop app only'}>
                  {selectedPort ? selectedPort.boardName ?? selectedPort.address : undefined}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {ports.map((p) => (
                  <SelectItem key={p.address} value={p.address}>
                    {p.boardName ? `${p.boardName} (${p.address})` : p.label || p.address}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <IconButton label="Look for boards again" onClick={refreshPorts} disabled={!isDesktop}>
              <RefreshCw className={scanning ? 'animate-spin' : ''} />
            </IconButton>

            <div className="flex rounded-lg bg-muted p-[3px]" role="radiogroup" aria-label="Mode">
              {(['upload', 'live', 'sim'] as const).map((m) => (
                <button
                  key={m}
                  role="radio"
                  aria-checked={mode === m}
                  onClick={() => switchMode(m)}
                  disabled={busy}
                  className={cn(
                    'relative flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-bold text-muted-foreground transition-colors',
                    mode === m && 'text-foreground',
                  )}
                >
                  {mode === m && (
                    <motion.span
                      layoutId="mode-pill"
                      className="absolute inset-0 rounded-md bg-card shadow-sm"
                      transition={{ type: 'spring', stiffness: 500, damping: 35 }}
                    />
                  )}
                  <span className="relative flex items-center gap-1.5">
                    {MODE_ICONS[m]}
                    {MODE_LABELS[m]}
                  </span>
                </button>
              ))}
            </div>

            {mode === 'upload' ? (
              <>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="outline" onClick={() => run(false)} disabled={busy}>
                      <CheckCheck />
                      Check
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Check the program without uploading</TooltipContent>
                </Tooltip>
                <motion.div whileHover={{ scale: busy ? 1 : 1.04 }} whileTap={{ scale: 0.95 }}>
                  <Button variant="success" size="lg" onClick={() => run(true)} disabled={busy}>
                    <Upload className="size-5" />
                    Upload
                  </Button>
                </motion.div>
              </>
            ) : mode === 'live' && !live ? (
              <motion.div whileHover={{ scale: busy ? 1 : 1.04 }} whileTap={{ scale: 0.95 }}>
                <Button size="lg" onClick={connectLive} disabled={busy}>
                  <Zap className="size-5" />
                  Connect
                </Button>
              </motion.div>
            ) : (
              <>
                {mode === 'live' && (
                  <IconButton label="Disconnect" onClick={disconnectLive}>
                    <Unplug />
                  </IconButton>
                )}
                {running ? (
                  <Button variant="destructive" size="lg" onClick={stopRunning}>
                    <Square className="size-5 fill-current" />
                    Stop
                  </Button>
                ) : (
                  <motion.div whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.95 }}>
                    <Button variant="success" size="lg" onClick={runWholeProgram}>
                      <Play className="size-5 fill-current" />
                      Run
                    </Button>
                  </motion.div>
                )}
              </>
            )}
          </div>
        </header>

        {/* ── Workspace + side panel ───────────────────────────────── */}
        <main className="relative flex min-h-0 flex-1">
          <div className="relative min-w-0 flex-1">
            <BlocklyEditor
              ref={editor}
              initial={autosave?.workspace ?? defaultWorkspace}
              dark={dark}
              onChange={handleChange}
              onBlockClick={handleBlockClick}
            />
            <AnimatePresence>
              {mode !== 'upload' && (
                <motion.div
                  initial={{ y: -20, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: -20, opacity: 0 }}
                  className="pointer-events-none absolute top-3 left-1/2 z-10 -translate-x-1/2 rounded-full border bg-card/95 px-4 py-1.5 text-sm font-bold shadow-md"
                >
                  {mode === 'sim'
                    ? running
                      ? '🧊 Running in the simulator… click the block again or press Stop to stop'
                      : '🧊 Simulator: click any block or press Run, no Arduino needed'
                    : live
                    ? running
                      ? '⚡ Running on the Arduino… click the block again or press Stop to stop'
                      : '⚡ Live: click any block to run it on the Arduino right now'
                    : '⚡ Live mode: press Connect to drive the Arduino from here'}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <div
            onPointerDown={startResize}
            className="w-1.5 shrink-0 cursor-col-resize bg-border/60 transition-colors hover:bg-primary/40"
          />
          <aside style={{ width: panelWidth }} className="flex shrink-0 flex-col bg-card">
            <Tabs value={tab} onValueChange={setTab} className="min-h-0 flex-1 gap-0">
              <TabsList className="m-2 mb-1 self-start">
                {mode === 'sim' && (
                  <TabsTrigger value="sim">
                    <Box /> Simulator
                  </TabsTrigger>
                )}
                <TabsTrigger value="code">
                  <Code2 /> Code
                </TabsTrigger>
                <TabsTrigger value="serial">
                  <Terminal /> Serial Monitor
                  {serialConnected && <span className="size-2 rounded-full bg-success" />}
                </TabsTrigger>
              </TabsList>
              {mode === 'sim' && (
                <TabsContent value="sim" forceMount hidden={tab !== 'sim'} className="min-h-0">
                  <Suspense fallback={<div className="p-4 text-sm font-semibold text-muted-foreground">Building the 3D board…</div>}>
                    <SimulatorPanel
                      board={sim}
                      circuit={circuit}
                      setCircuit={editCircuit}
                      blockParts={simParts}
                      dark={dark}
                      sound={simSound}
                      setSound={setSimSound}
                    />
                  </Suspense>
                </TabsContent>
              )}
              <TabsContent value="code" className="min-h-0">
                <CodePanel code={code} />
              </TabsContent>
              <TabsContent value="serial" forceMount hidden={tab !== 'serial'} className="min-h-0">
                <SerialMonitor
                  port={port}
                  connected={serialConnected}
                  setConnected={setSerialConnected}
                  live={mode !== 'upload' ? { text: liveText, clear: () => setLiveText('') } : undefined}
                />
              </TabsContent>
            </Tabs>
          </aside>

          <UploadStatus
            status={status}
            log={log}
            showLog={showLog}
            setShowLog={setShowLog}
            onDismiss={() => setStatus({ kind: 'idle' })}
          />
        </main>
      </div>
    </TooltipProvider>
  );
}

type Mode = 'upload' | 'live' | 'sim';
const MODE_LABELS: Record<Mode, string> = { upload: 'Upload', live: 'Live', sim: 'Simulator' };
const MODE_ICONS: Record<Mode, React.ReactNode> = {
  upload: <Upload className="size-4" />,
  live: <Zap className="size-4" />,
  sim: <Box className="size-4" />,
};

function IconButton({
  label,
  children,
  ...props
}: { label: string; children: React.ReactNode } & React.ComponentProps<typeof Button>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={label} {...props}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
