import {
  BookOpen,
  Check,
  ChevronDown,
  FilePlus2,
  FolderOpen,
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
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { arduinoGenerator, Blockly, defaultWorkspace, emptyWorkspace, examples } from '@/blockly';
import { BlocklyEditor, type BlocklyEditorHandle } from '@/components/BlocklyEditor';
import { CodeDrawer } from '@/components/CodeDrawer';
import { BoardInfo } from '@/components/BoardInfo';
import { Messages } from '@/components/Messages';
import { PanelBar, PanelTabs } from '@/components/PanelTabs';
import { UsbDeviceView } from '@/components/UsbDeviceView';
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
  serialWrite,
} from '@/lib/backend';
import { type MemoryUse, parseMemoryUse } from '@/lib/boards';
import { explainFailure } from '@/lib/messages';
import { fileNameFor, nameFromPath, parseProject, serializeProject } from '@/lib/project';
import { SimBoard } from '@/sim/board';
import { type Circuit, emptyCircuit } from '@/sim/circuit';
import { BlockRunner } from '@/sim/interpreter';
import { type Part, partsFromWorkspace, partsKey } from '@/sim/parts';
import { onSimInput, sendSimSerial, sendToSim } from '@/sim/serial';
import { autoCircuit } from '@/sim/autowire';
import { serialLog, useMcpBridge } from '@/mcp/bridge';
import type { UploadOutcome } from '@/mcp/tools';
import { ControlsPanel, PartsActions, PartsPanel, SimulatorView, useSimEditor } from '@/sim/SimulatorPanel';
import { useSimSound } from '@/sim/sound';

const AUTOSAVE_KEY = 'diagrammatic.autosave';
const PANEL_KEY = 'diagrammatic.device.panel';
const SIDEBAR_HIDDEN_KEY = 'diagrammatic.sidebar.hidden';
const DEVICE_KEY = 'diagrammatic.device';
const DEVICE_SPLIT_KEY = 'diagrammatic.device.split';
const PANEL_WIDTH_KEY = 'diagrammatic.device.width';
const SIM_SOUND_KEY = 'diagrammatic.sim.sound';
/** Width of the icon ribbon on the far left. */
const RIBBON = 44;
/** On macOS the window's title bar is hidden and its controls sit over our window bar. */
const isMacDesktop = isDesktop && navigator.userAgent.includes('Mac');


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
  /** How much of the device panel's height the device view takes; messages get the rest. */
  const [deviceSplit, setDeviceSplit] = useState(() => Number(localStorage.getItem(DEVICE_SPLIT_KEY)) || 0.62);
  useEffect(() => localStorage.setItem(DEVICE_SPLIT_KEY, String(deviceSplit)), [deviceSplit]);
  const [simSound, setSimSound] = useState(() => localStorage.getItem(SIM_SOUND_KEY) !== 'off');
  useEffect(() => localStorage.setItem(SIM_SOUND_KEY, simSound ? 'on' : 'off'), [simSound]);
  useSimSound(simBoard, virtual && simSound);
  const splitHost = useRef<HTMLDivElement>(null);
  /** The tab under the device view. Parts (virtual Arduino only) comes first. */
  const [bottomTab, setBottomTab] = useState<'parts' | 'controls' | 'serial' | 'board'>(() => (virtual ? 'parts' : 'serial'));
  /** How much of the real board's memory the last compiled program took. */
  const [memory, setMemory] = useState<(MemoryUse & { fqbn: string }) | null>(null);


  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [log, setLog] = useState<string[]>([]);
  // The device panel on the right: the board, then its messages. Open unless closed.
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem(PANEL_KEY) !== 'closed');
  useEffect(() => localStorage.setItem(PANEL_KEY, panelOpen ? 'open' : 'closed'), [panelOpen]);
  const [serialConnected, setSerialConnected] = useState(false);
  const [panelWidth, setPanelWidth] = useState(() => Number(localStorage.getItem(PANEL_WIDTH_KEY)) || 520);
  useEffect(() => localStorage.setItem(PANEL_WIDTH_KEY, String(panelWidth)), [panelWidth]);
  // The block sidebar: hidden or shown (toggle in the window bar), and its width.
  const [sidebarHidden, setSidebarHidden] = useState(() => localStorage.getItem(SIDEBAR_HIDDEN_KEY) === 'true');
  useEffect(() => localStorage.setItem(SIDEBAR_HIDDEN_KEY, String(sidebarHidden)), [sidebarHidden]);
  const [sidebarWidth, setSidebarWidth] = useState(0);
  const busy = status.kind === 'busy';
  /** Set while an upload runs, so a second one (from a click or an agent) waits its turn. */
  const busyRef = useRef(false);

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
  // Messages typed in the message box go to the virtual Arduino.
  useEffect(() => onSimInput((text) => simBoard.sendSerial(text)), [simBoard]);

  async function run(): Promise<UploadOutcome> {
    if (busyRef.current) return { ok: false, message: 'An upload is already going on. Try again when it is done.' };
    if (virtual) {
      runVirtual();
      return { ok: true, message: 'The program is running on the virtual Arduino.' };
    }
    if (!isDesktop) {
      const message = 'Running on a board needs the Diagrammatic desktop app.';
      setStatus({ kind: 'error', message });
      return { ok: false, message };
    }
    busyRef.current = true;
    setLog([]);
    const lines: string[] = [];
    let outcome: UploadOutcome;
    const ws = editor.current?.workspace();
    const sketch = ws ? arduinoGenerator.generateSketch(ws) : code;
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
      const result = await compileSketch(sketch, board, target, (line) => {
        lines.push(line);
        setLog((l) => [...l, line]);
        // arduino-cli prints the size summary when compiling is done and uploading starts.
        if (target && /^Sketch uses|^Global variables use/.test(line)) {
          setStatus({ kind: 'busy', step: 'upload', message: `Sending it to the ${boardName}…` });
        }
      });
      const use = result.success ? parseMemoryUse(`${result.output}\n${lines.join('\n')}`) : null;
      if (use) setMemory({ ...use, fqbn: board });
      if (!result.success) {
        const message = explainFailure(result.output);
        setStatus({ kind: 'error', message });
        outcome = { ok: false, message, log: result.output ? result.output.split('\n') : lines };
      } else if (!target) {
        const message = 'Your program looks good. Plug in your Arduino with the USB cable and press Upload again, or pick the virtual Arduino at the top.';
        setStatus({ kind: 'notice', message });
        outcome = { ok: true, message: 'The program compiled, but no board is plugged in, so nothing was uploaded.', log: lines };
      } else {
        const message = `Done. Your program is running on the ${boardName}.`;
        setStatus({ kind: 'success', message });
        outcome = { ok: true, message, log: lines };
      }
    } catch (e) {
      setStatus({ kind: 'error', message: String(e) });
      outcome = { ok: false, message: String(e), log: lines };
    } finally {
      busyRef.current = false;
      if (reopenSerial && target) {
        // Give the board a moment to restart after uploading.
        setTimeout(() => {
          serialOpen(target, 9600)
            .then(() => setSerialConnected(true))
            .catch(() => {});
        }, 1500);
      }
    }
    return outcome;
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
      setPanelWidth(Math.min(Math.max(startWidth - (ev.clientX - startX), 320), window.innerWidth * 0.65));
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
      setDeviceSplit(Math.min(0.85, Math.max(0.2, (ev.clientY - rect.top) / rect.height)));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }


  function chooseVirtual(on: boolean) {
    if (!on) stopVirtual();
    else if (!virtual) setBottomTab('parts');
    setVirtual(on);
  }

  const selectedPort = ports.find((p) => p.address === port);
  const simEditor = useSimEditor({ board: simBoard, circuit, setCircuit, blockParts });

  // ── MCP: an AI agent such as Claude drives the app (see src/mcp) ──
  // Refs, so a tool call sees a change an earlier step of the same call made.
  const circuitNow = useRef(circuit);
  circuitNow.current = circuit;
  const serialNow = useRef(serialConnected);
  serialNow.current = serialConnected;
  const runningNow = useRef(running);
  runningNow.current = running;
  const virtualNow = useRef(virtual);
  virtualNow.current = virtual;
  const agentSetCircuit = (c: Circuit) => {
    circuitNow.current = c;
    simBoard.setCircuit(c);
    setCircuit(c);
  };
  const listenToBoard = async () => {
    if (virtualNow.current || serialNow.current || !portRef.current) return;
    await serialOpen(portRef.current, 9600);
    serialNow.current = true;
    setSerialConnected(true);
  };
  useMcpBridge({
    project: () => ({
      name,
      board,
      boardName,
      virtual: virtualNow.current,
      port: portRef.current,
      unsaved: dirty,
      running: runningNow.current,
    }),
    workspace: () => editor.current?.workspace() ?? null,
    loadBlocks: (workspace, newName, nextCircuit) => {
      stopVirtual();
      editor.current?.load(workspace);
      if (newName) setName(newName);
      if (nextCircuit) agentSetCircuit(nextCircuit);
    },
    ports: async () => {
      if (!isDesktop) return [];
      const found = await listPorts();
      refreshPorts();
      return found;
    },
    selectDevice: ({ virtual: on, board: fqbn, port: address }) => {
      chooseVirtual(on);
      virtualNow.current = on;
      if (on) return;
      if (fqbn === 'auto') {
        setBoardAuto(true);
        refreshPorts();
      } else if (fqbn) {
        setBoardAuto(false);
        setBoard(fqbn);
      }
      if (address) {
        portRef.current = address;
        setPort(address);
      }
    },
    upload: () => runRef.current(),
    stopVirtual,
    circuit: () => circuitNow.current,
    setCircuit: agentSetCircuit,
    wireForMe: () => {
      const ws = editor.current?.workspace();
      const c = autoCircuit(ws ? partsFromWorkspace(ws) : blockParts, simBoard.analogOffset);
      agentSetCircuit(c);
      return c;
    },
    simBoard,
    serial: {
      read: serialLog.read,
      listen: listenToBoard,
      send: async (text) => {
        if (virtualNow.current) return sendToSim(text);
        if (!portRef.current) throw new Error('No Arduino is plugged in. See list_devices.');
        await listenToBoard();
        await serialWrite(text + '\n');
      },
    },
  });
  /** The messages area needs a board to talk to: the virtual one, or a plugged-in one. */
  const showMessages = virtual || !!selectedPort || serialConnected;
  /** The open tab. A real board has Serial and Board; Controls is there while the circuit has something to press or turn. */
  const tab = bottomTab === 'board' ? 'board' : !virtual ? 'serial' : bottomTab === 'controls' && !simEditor.hasControls ? 'parts' : bottomTab;

  const bottomTabs = (
    <PanelTabs
      value={tab}
      onChange={setBottomTab}
      tabs={[
        ...(virtual ? [{ id: 'parts' as const, label: 'Parts', dot: simEditor.issues.length > 0 }] : []),
        ...(virtual && simEditor.hasControls ? [{ id: 'controls' as const, label: 'Controls' }] : []),
        { id: 'serial', label: 'Serial' },
        { id: 'board', label: 'Board' },
      ]}
    />
  );

  // The device picker: at the top of the device panel, or in the window bar while the panel is hidden.
  const devicePicker = (
              <DropdownMenu>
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
  );

  // Upload: always at the right end of the window bar, above the blocks and code.
  const uploadButton = (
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
  );

  return (
    <TooltipProvider delayDuration={400}>
      <div className="flex h-full">
      <div className="flex min-w-0 flex-1 flex-col">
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
          {/* The project name. */}
          <div data-tauri-drag-region className="flex items-center pl-2">
            <div className="flex h-7 items-center gap-1">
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
            {!panelOpen && devicePicker}
            {uploadButton}
            {!panelOpen && (
              <IconButton label="Show device panel" className="size-7" onClick={() => setPanelOpen(true)}>
                <PanelRightOpen />
              </IconButton>
            )}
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

          {/* ── Blocks, with the code drawer underneath ─────────────── */}
          <main className="relative flex min-w-0 flex-1 flex-col">
            <div className="relative min-h-0 flex-1">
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
                details={log}
                onDismiss={() => setStatus({ kind: 'idle' })}
              />
            </div>
            <CodeDrawer code={code} />
          </main>
        </div>
      </div>

      {/* ── Device panel, full height: the board on top, its messages below.
          Kept mounted while hidden so the serial connection and text stay. */}
      <div
        hidden={!panelOpen}
        onPointerDown={startResize}
        className="relative z-20 w-px shrink-0 cursor-col-resize bg-border transition-colors before:absolute before:inset-y-0 before:-mx-1 before:w-2 hover:bg-ring"
      />
      <aside hidden={!panelOpen} style={{ width: panelWidth }} className="flex shrink-0 flex-col bg-background" aria-label="Device">
        <div data-tauri-drag-region className="flex h-10 shrink-0 items-center gap-1 border-b px-1.5">
          <div data-tauri-drag-region className="flex min-w-0 flex-1 items-center gap-1">
            {devicePicker}
          </div>
          <IconButton label="Hide device panel" className="size-7" onClick={() => setPanelOpen(false)}>
            <PanelRightClose />
          </IconButton>
        </div>
        <div ref={splitHost} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 shrink-0" style={{ height: showMessages ? `${deviceSplit * 100}%` : '100%' }}>
            {virtual ? (
              <SimulatorView
                ed={simEditor}
                dark={dark}
                running={running}
                onPower={(on) => (on ? runVirtual() : stopVirtual())}
                sound={simSound}
                setSound={setSimSound}
              />
            ) : (
              <UsbDeviceView
                boardName={selectedPort ? boardName : null}
                port={selectedPort?.address ?? null}
                scanning={scanning}
                rescan={refreshPorts}
                disabled={!isDesktop}
                uploading={status.kind === 'busy' && status.step === 'upload'}
              />
            )}
          </div>
          <div
            hidden={!showMessages}
            onPointerDown={startSplitResize}
            className="relative h-px shrink-0 cursor-row-resize bg-border transition-colors before:absolute before:inset-x-0 before:-my-1 before:h-2 hover:bg-ring"
          />
          {showMessages && tab !== 'serial' && (
            <div className="flex min-h-0 flex-1 flex-col">
              <PanelBar>
                {bottomTabs}
                <div className="flex-1" />
                {tab === 'parts' && <PartsActions ed={simEditor} />}
              </PanelBar>
              <div className="min-h-0 flex-1 overflow-y-auto" role="tabpanel">
                {tab === 'parts' ? (
                  <PartsPanel ed={simEditor} />
                ) : tab === 'controls' ? (
                  <ControlsPanel ed={simEditor} />
                ) : (
                  <BoardInfo
                    name={virtual ? 'Virtual Arduino Uno' : boardName}
                    fqbn={virtual ? BOARDS[0].fqbn : board}
                    usage={!virtual && memory?.fqbn === board ? memory : null}
                    real={!virtual}
                  />
                )}
              </div>
            </div>
          )}
          {/* Only with a board to talk to; kept mounted so the text stays. */}
          <div className="min-h-0 flex-1" hidden={!showMessages || tab !== 'serial'}>
            <Messages
              tabs={bottomTabs}
              port={port}
              connected={serialConnected}
              setConnected={setSerialConnected}
              virtual={virtual}
            />
          </div>
        </div>
      </aside>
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
