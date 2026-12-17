import {
  Blocks,
  Check,
  ChevronDown,
  Code2,
  Loader2,
  Cpu,
  Moon,
  Power,
  PowerOff,
  Settings,
  Sun,
  Usb,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { arduinoGenerator, Blockly, defaultWorkspace, emptyWorkspace, examples, firstProject } from '@/blockly';
import { BlocklyEditor, SIDEBAR_START_WIDTH, type BlocklyEditorHandle } from '@/components/BlocklyEditor';
import { CodePanel } from '@/components/CodePanel';
import { CppEditor } from '@/components/CppEditor';
import { BoardInfo } from '@/components/BoardInfo';
import { Messages } from '@/components/Messages';
import { ProjectMenu } from '@/components/ProjectMenu';
import { SettingsPage } from '@/components/SettingsPage';
import { PanelBar, PanelTabs } from '@/components/PanelTabs';
import { UpdateButton } from '@/components/UpdateButton';
import { UsbDeviceView } from '@/components/UsbDeviceView';
import { drawsWindowControls, WindowControls } from '@/components/WindowControls';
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
import { matchWindowBackground, showWindow } from '@/lib/appWindow';
import { isLinuxDesktop } from '@/lib/linuxWindow';
import {
  BOARDS,
  buildSketch,
  canBuild,
  type CompileResult,
  compileSketch,
  confirmDialog,
  isDesktop,
  listPorts,
  measureSketch,
  grantPortAccess,
  openUrl,
  type Port,
  portAccess,
  serialClose,
  serialOpen,
  serialWrite,
} from '@/lib/backend';
import { type MemoryUse, parseMemoryUse } from '@/lib/boards';
import { boardDidNotAnswer, boardKnown, likelyBoard, loadRemembered, remember, uploadCandidates } from '@/lib/detect';
import { useMemoryUse } from '@/lib/useMemoryUse';
import { explainFailure } from '@/lib/messages';
import { accessMessage, grantFailedMessage, grantedMessage, joinCommand } from '@/lib/portAccess';
import { type Diagnostic, firstError, parseDiagnostics, partsFromCode } from '@/lib/cpp';
import { type Language, parseProject, type Program, programOf, serializeProject } from '@/lib/project';
import { byName, newProjectId, type ProjectMeta, projectStore, uniqueName } from '@/lib/projects';
import { getSettings, setLastProject, setProjectsDir, showProjectsFolder } from '@/lib/settings';
import { appMenu, shortPort } from '@/lib/appMenu';
import { useNativeMenu } from '@/lib/nativeMenu';
import { SimBoard } from '@/sim/board';
import { type Circuit, emptyCircuit } from '@/sim/circuit';
import { AvrRunner } from '@/sim/avr/runner';
import { BlockRunner } from '@/sim/interpreter';
import { type LedColor, type Part, partsFromWorkspace, partsKey, withLedColors, withPixelChains } from '@/sim/parts';
import { onSimInput, sendSimSerial, sendToSim } from '@/sim/serial';
import { autoCircuitReport } from '@/sim/autowire';
import { serialLog, useMcpBridge } from '@/mcp/bridge';
import type { UploadOutcome } from '@/mcp/tools';
import { ControlsPanel, PartsActions, PartsPanel, SimulatorView, useSimEditor } from '@/sim/SimulatorPanel';
import { useSimSound } from '@/sim/sound';

/** The open project as it was a moment ago: what the window starts from. */
const AUTOSAVE_KEY = 'luka.autosave';
/** Which project that is. */
const PROJECT_KEY = 'luka.project';
const VIEW_KEY = 'luka.view';
const DEVICE_KEY = 'luka.device';
/** "0" once a board type was chosen by hand in Settings; unset while the app finds it itself. */
const BOARD_AUTO_KEY = 'luka.board.auto';
/** Where the person dragged the divider under the device view to. Unset until they drag it. */
const DEVICE_SPLIT_KEY = 'luka.device.divider';
/** The bar at the top of the device panel (h-10): the rest of the panel's height is split. */
const DEVICE_BAR = 40;
/**
 * The device view's share of the panel's height until the divider is dragged: the tabs under
 * it (Parts, Board, Serial) start a third of the window's height tall.
 */
const deviceSplitFor = (windowHeight: number) => Math.min(Math.max(1 - windowHeight / 3 / (windowHeight - DEVICE_BAR), 0.2), 0.8);
/** The ribbon down the left edge (w-11): the device panel starts as wide as it and the block list together. */
const RIBBON = 44;
/** The device panel can be dragged this narrow, or to where it started if that was narrower. */
const PANEL_MIN = 320;
/**
 * In a narrow window (snapped into half a screen) the canvas keeps at least this much and the
 * device panel gives way, down to PANEL_FLOOR; below that the canvas gives way instead.
 */
const CANVAS_MIN = 100;
const PANEL_FLOOR = 180;
const SIM_SOUND_KEY = 'luka.sim.sound';
const SIM_POWER_KEY = 'luka.sim.power';
/** A switch in the device bar that is off: fainter than one that is on. */
const OFF = 'text-muted-foreground/50 hover:text-muted-foreground';
/** On macOS the window's title bar is hidden and its controls sit over our window bar. */
const isMacDesktop = isDesktop && navigator.userAgent.includes('Mac');


/**
 * Remembers which project is on screen. The desktop app keeps it in its settings file
 * too: the window's own storage can be lost, and `bun tauri dev` has storage of its own.
 */
function rememberProject(id: string) {
  localStorage.setItem(PROJECT_KEY, id);
  if (isDesktop) setLastProject(id).catch(() => {});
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
  const { dark, toggle: toggleTheme } = useTheme();
  const editor = useRef<BlocklyEditorHandle>(null);
  const [autosave] = useState(loadAutosave);

  /** The Arduino code the blocks make. */
  const [blocksCode, setBlocksCode] = useState('');
  /** Blocks, or C++ typed by hand: chosen when the project is made. */
  const [language, setLanguage] = useState<Language>(autosave?.language ?? 'blocks');
  /** A C++ project's sketch. */
  const [cppCode, setCppCode] = useState(autosave?.code ?? '');
  /** The sketch that is uploaded and run, whichever way it was written. */
  const code = language === 'cpp' ? cppCode : blocksCode;
  /** What the compiler last said about a C++ project's sketch, shown in the editor. */
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  /** A C++ sketch is being compiled for the virtual Arduino. */
  const [building, setBuilding] = useState(false);
  const [name, setName] = useState(autosave?.name ?? firstProject.name);
  /** Every project in the app's folder, and which one is open (null for a moment at the start). */
  const [projects, setProjects] = useState<ProjectMeta[]>([]);
  /** A project is being put on screen from a menu: another pick waits until it's done. */
  const openingNow = useRef(false);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  /** What the middle of the window shows: the blocks, the Arduino code they make, or the settings. */
  const [view, setView] = useState<'blocks' | 'code' | 'settings'>(() => (localStorage.getItem(VIEW_KEY) === 'code' ? 'code' : 'blocks'));
  // The window opens on the program again, never on the settings.
  useEffect(() => {
    if (view !== 'settings') localStorage.setItem(VIEW_KEY, view);
  }, [view]);
  const [board, setBoard] = useState(autosave?.board ?? BOARDS[0].fqbn);
  /** While true, the app works out which Arduino is plugged in. Choosing one in Settings turns it off. */
  const [boardAuto, setBoardAuto] = useState(() => localStorage.getItem(BOARD_AUTO_KEY) !== '0');
  const boardAutoRef = useRef(boardAuto);
  boardAutoRef.current = boardAuto;
  useEffect(() => {
    if (boardAuto) localStorage.removeItem(BOARD_AUTO_KEY);
    else localStorage.setItem(BOARD_AUTO_KEY, '0');
  }, [boardAuto]);
  /** Which board each clone's port turned out to be, from uploads that worked (src/lib/detect.ts). */
  /** During an upload that has gone past its first try: the board it is being tried as now. */
  const [trying, setTrying] = useState<string | null>(null);
  const [remembered, setRemembered] = useState(loadRemembered);
  const rememberedRef = useRef(remembered);
  rememberedRef.current = remembered;

  const [ports, setPorts] = useState<Port[]>([]);
  /** The ports as last found, for code that has just looked and can't wait for a render. */
  const portsRef = useRef<Port[]>([]);
  const [port, setPort] = useState<string | null>(null);
  const portRef = useRef(port);
  portRef.current = port;
  const [scanning, setScanning] = useState(false);

  // ── The virtual Arduino ───────────────────────────────────────────
  /** Upload goes to the virtual Arduino next to the blocks instead of a USB board.
   *  A first start picks the virtual Arduino, so the program runs without any hardware. */
  const [virtual, setVirtual] = useState(() => localStorage.getItem(DEVICE_KEY) !== 'usb');
  useEffect(() => localStorage.setItem(DEVICE_KEY, virtual ? 'virtual' : 'usb'), [virtual]);
  const [simBoard] = useState(() => new SimBoard());
  const [circuit, setCircuit] = useState<Circuit>(() => autosave?.circuit ?? emptyCircuit());
  const [blockParts, setBlockParts] = useState<Part[]>([]);
  /** What runs the program on the virtual board: the block runner, or the emulated chip for C++. */
  const runner = useRef<{ stop(): void } | null>(null);
  /** Counts runs, so a compile that finishes after the next one started is dropped. */
  const runToken = useRef(0);
  const [running, setRunning] = useState(false);
  /** The virtual Arduino's power switch. While it's on, the board runs the blocks as they are, live. */
  const [power, setPower] = useState(() => localStorage.getItem(SIM_POWER_KEY) !== 'off');
  useEffect(() => localStorage.setItem(SIM_POWER_KEY, power ? 'on' : 'off'), [power]);
  // The board's green ON light follows the switch.
  useEffect(() => simBoard.setPower(power), [simBoard, power]);
  /** How much of the device panel's height the device view takes; messages get the rest. */
  const [deviceSplit, setDeviceSplit] = useState(() => Number(localStorage.getItem(DEVICE_SPLIT_KEY)) || deviceSplitFor(window.innerHeight));
  const [simSound, setSimSound] = useState(() => localStorage.getItem(SIM_SOUND_KEY) !== 'off');
  useEffect(() => localStorage.setItem(SIM_SOUND_KEY, simSound ? 'on' : 'off'), [simSound]);
  useSimSound(simBoard, virtual && simSound);
  const splitHost = useRef<HTMLDivElement>(null);
  /** The tab under the device view. Parts (virtual Arduino only) comes first. */
  const [bottomTab, setBottomTab] = useState<'parts' | 'controls' | 'serial' | 'board'>(() => (virtual ? 'parts' : 'board'));
  /** How much of the real board's memory the last compiled program took. */
  const [memory, setMemory] = useState<(MemoryUse & { fqbn: string }) | null>(null);


  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [log, setLog] = useState<string[]>([]);
  // The device panel on the right: the board, then its messages. Open unless closed.
  const [serialConnected, setSerialConnected] = useState(false);
  // The device panel starts as wide as the ribbon and the block list's starting width together,
  // so the two sides match and the canvas gets the rest. From then on the two are independent:
  // dragging the block list's edge doesn't move the panel's, and the panel's width is fixed from
  // the first frame, so it doesn't change as the app starts.
  const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_START_WIDTH);
  const [panelWidth, setPanelWidth] = useState(RIBBON + SIDEBAR_START_WIDTH);
  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const resized = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', resized);
    return () => window.removeEventListener('resize', resized);
  }, []);
  /** On screen: a narrow window can shrink the panel without it forgetting the width asked for. */
  // A window with no width yet (on Linux, until it is shown) squeezes nothing.
  const room = windowWidth ? windowWidth - RIBBON - sidebarWidth - CANVAS_MIN : Infinity;
  const shownPanelWidth = Math.max(Math.min(panelWidth, room), Math.min(PANEL_FLOOR, panelWidth));
  // The page stays blank until the block list has its width and the program sits in the middle
  // of the canvas, so the panels don't visibly settle as the app starts. A second at most.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const giveUp = setTimeout(() => setReady(true), 1000);
    return () => clearTimeout(giveUp);
  }, []);
  // The desktop window stays hidden until then, instead of showing a blank (or white) window.
  // Not on Linux: there a hidden window has no size, so nothing in it can be laid out. Its window
  // is see-through, so it is shown at once with the page hidden in it, and the page is revealed
  // once it is ready (index.css: html.linux-starting).
  useEffect(() => {
    if (isLinuxDesktop) void showWindow();
  }, []);
  useEffect(() => {
    if (ready) void showWindow();
    if (ready) document.documentElement.classList.remove('linux-starting');
  }, [ready]);
  // Behind the page, the window is the page's colour: light or dark.
  useEffect(() => {
    void matchWindowBackground();
  }, [dark]);
  // The block sidebar: hidden or shown (toggle in the window bar), and its width.
  const busy = status.kind === 'busy';
  /** Set while an upload runs, so a second one (from a click or an agent) waits its turn. */
  const busyRef = useRef(false);
  /** The last upload to the real board just finished: said under its drawing for a few seconds. */
  const [uploaded, setUploaded] = useState(false);
  const uploadedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // ── Code generation ───────────────────────────────────────────────
  /** Counts changes to the blocks, so the project is saved after each one. */
  const [revision, setRevision] = useState(0);
  const handleChange = useCallback((ws: Blockly.WorkspaceSvg) => {
    setBlocksCode(arduinoGenerator.generateSketch(ws));
    setRevision((r) => r + 1);
    // A C++ project's parts come from its code (below), not from the empty canvas under it.
    if (projectNow.current.language === 'cpp') return;
    // The parts the blocks use: for "Assemble it for me" and the virtual Arduino's hints.
    const parts = partsFromWorkspace(ws);
    setBlockParts((prev) => (partsKey(prev) === partsKey(parts) ? prev : parts));
    simBoard.setUsedPins(parts.flatMap((p) => ('pin' in p ? [p.pin] : [])));
  }, [simBoard]);

  // ── Ports ─────────────────────────────────────────────────────────
  /** Looks for USB boards, picks a port and (unless the user chose one) the board. Returns the chosen port. */
  const refreshPorts = useCallback(async (): Promise<string | null> => {
    if (!isDesktop) return null;
    setScanning(true);
    try {
      const found = await listPorts();
      portsRef.current = found;
      setPorts(found);
      const current = portRef.current;
      const chosen =
        current && found.some((p) => p.address === current)
          ? current
          : ((found.find((p) => p.boardName) ?? found[0])?.address ?? null);
      setPort(chosen);
      // A genuine board says what it is; for a clone this is the best guess until an upload works.
      const likely = likelyBoard(found.find((p) => p.address === chosen), rememberedRef.current);
      if (boardAutoRef.current && likely) setBoard(likely);
      return chosen;
    } catch (e) {
      console.error(e);
      return null;
    } finally {
      setScanning(false);
    }
  }, []);

  /**
   * Linux opens USB ports only to one group (dialout, or uucp on Arch). When this port is
   * kept from Luka, says so with a button that asks for the password and joins the group,
   * and returns what it said; null when the port can be opened. `quiet`: only if nothing
   * else is being said, for a board that was just plugged in.
   */
  const portProblem = useCallback(async (address: string, quiet = false): Promise<string | null> => {
    const access = await portAccess(address);
    if (access.ok) return null;
    const group = access.group ?? 'dialout';
    const allow = async () => {
      try {
        await grantPortAccess(group);
        setStatus({ kind: 'notice', message: grantedMessage });
      } catch (e) {
        setStatus({ kind: 'error', message: grantFailedMessage(String(e)), command: joinCommand(group) });
      }
    };
    const message = accessMessage(access);
    const next: Status = {
      kind: quiet ? 'notice' : 'error',
      message,
      // The other way, for someone who'd rather not give Luka their password: the same thing by hand.
      command: access.needsRestart ? undefined : joinCommand(group),
      actions: access.needsRestart ? undefined : [{ label: 'Allow…', run: () => void allow() }],
    };
    setStatus((st) => (quiet && st.kind !== 'idle' ? st : next));
    return message;
  }, []);

  useEffect(() => {
    refreshPorts();
    const id = setInterval(() => {
      if (!document.hidden) refreshPorts();
    }, 4000);
    return () => clearInterval(id);
  }, [refreshPorts]);

  // ── Projects ──────────────────────────────────────────────────────
  // There is no Save or Open. Every project is a file in the app's own folder;
  // the open one is written half a second after each change, and the list at
  // the top switches between them.

  /** The open project as of right now, for code that runs outside a render. */
  const projectNow = useRef({ id: projectId, name, board, circuit, language, code: cppCode });
  projectNow.current = { id: projectId, name, board, circuit, language, code: cppCode };

  // The parts a C++ sketch seems to use, read off its code: for "Wire it for me" and the hints.
  useEffect(() => {
    if (language !== 'cpp') return;
    const parts = partsFromCode(cppCode, simBoard.analogOffset);
    setBlockParts((prev) => (partsKey(prev) === partsKey(parts) ? prev : parts));
    simBoard.setUsedPins(parts.flatMap((p) => ('pin' in p ? [p.pin] : [])));
  }, [language, cppCode, simBoard]);
  /** What was last written, so an unchanged project isn't written again. */
  const lastSaved = useRef<string | null>(null);

  const saveNow = useCallback(async () => {
    const { id, name: projectName, board: fqbn, circuit: c, language: lang, code: sketch } = projectNow.current;
    const ws = editor.current?.save();
    if (!id || !ws) return;
    const text = serializeProject(projectName, fqbn, lang === 'cpp' ? { language: 'cpp', code: sketch } : { language: 'blocks', workspace: ws }, c);
    localStorage.setItem(AUTOSAVE_KEY, text);
    if (text === lastSaved.current) return;
    lastSaved.current = text;
    try {
      await projectStore.write(id, text);
      setProjects((list) => [...list.filter((p) => p.id !== id), { id, name: projectName, updated: Date.now(), language: lang }]);
    } catch (e) {
      lastSaved.current = null;
      setStatus({ kind: 'error', message: `Could not save "${projectName}": ${e instanceof Error ? e.message : e}` });
    }
  }, []);

  useEffect(() => {
    if (!projectId) return;
    const id = setTimeout(saveNow, 500);
    return () => clearTimeout(id);
  }, [revision, name, board, circuit, projectId, language, cppCode, saveNow]);

  // Leaving the window, or closing it: don't wait for the half second.
  useEffect(() => {
    const leave = () => void saveNow();
    const hide = () => document.hidden && void saveNow();
    window.addEventListener('beforeunload', leave);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('beforeunload', leave);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [saveNow]);

  /** Puts a project on screen and makes it the open one. */
  function showProject(id: string, projectName: string, program: Program, fqbn: string, nextCircuit?: Circuit) {
    stopVirtual();
    const c = nextCircuit ?? emptyCircuit();
    const sketch = program.language === 'cpp' ? program.code : '';
    // First who it is, then its blocks: a save that lands in between writes the right file.
    projectNow.current = { id, name: projectName, board: fqbn, circuit: c, language: program.language, code: sketch };
    lastSaved.current = null;
    setLanguage(program.language);
    setCppCode(sketch);
    setDiagnostics([]);
    // A C++ project has no blocks: the canvas under its editor is left empty.
    editor.current?.load(program.language === 'cpp' ? emptyWorkspace : program.workspace);
    circuitNow.current = c;
    simBoard.setCircuit(c);
    setCircuit(c);
    setName(projectName);
    setBoard(fqbn);
    setProjectId(id);
    setRenaming(false);
    rememberProject(id);
  }

  async function openProject(id: string) {
    if (id === projectNow.current.id) return;
    try {
      const text = await projectStore.read(id);
      if (!text) throw new Error('It is no longer in the projects folder.');
      const project = parseProject(text);
      await saveNow();
      showProject(id, project.name, programOf(project), project.board, project.circuit);
    } catch (e) {
      setStatus({ kind: 'error', message: `Could not open that project. ${e instanceof Error ? e.message : e}` });
      projectStore.list().then(setProjects, () => {});
    }
  }

  /** Switches project from the menus. A second pick while one is still opening is ignored. */
  function whileOpening(work: () => unknown) {
    return async () => {
      if (openingNow.current) return;
      openingNow.current = true;
      try {
        await work();
      } finally {
        openingNow.current = false;
      }
    };
  }

  function openFromMenu(id: string) {
    if (id !== projectNow.current.id) void whileOpening(() => openProject(id))();
  }

  /** A new project next to the others. The open one is saved first; nothing is replaced. */
  function createProject(baseName: string, program: Program, nextCircuit?: Circuit) {
    void saveNow();
    // A blocks project and a C++ one may share a name: the list marks the C++ one.
    const projectName = uniqueName(baseName, projects.filter((p) => (p.language ?? 'blocks') === program.language).map((p) => p.name));
    const id = newProjectId(projectName, projects.map((p) => p.id));
    setProjects((list) => [...list, { id, name: projectName, updated: Date.now(), language: program.language }]);
    showProject(id, projectName, program, projectNow.current.board, nextCircuit);
    return projectName;
  }

  /** The open project's program as it is right now. */
  function programNow(): Program | null {
    if (projectNow.current.language === 'cpp') return { language: 'cpp', code: projectNow.current.code };
    const ws = editor.current?.save();
    return ws ? { language: 'blocks', workspace: ws } : null;
  }

  /**
   * A blocks project's code as a C++ project of its own, to carry on by hand. One way:
   * the blocks project stays as it is, and C++ can't be turned back into blocks.
   */
  function openAsCpp() {
    const ws = editor.current?.workspace();
    if (projectNow.current.language === 'cpp' || !ws) return;
    // Without the line that says the code can't be changed: now it can.
    const sketch = arduinoGenerator.generateSketch(ws).replace(/^\/\/ Read-only: .*\n+/, '');
    createProject(name, { language: 'cpp', code: sketch }, structuredClone(projectNow.current.circuit));
  }

  /** An empty blocks project, with its name ready to be typed over. */
  function newBlankProject() {
    createProject('My project', { language: 'blocks', workspace: emptyWorkspace });
    setRenaming(true);
  }

  function newFromExample(id: string) {
    const ex = examples.find((e) => e.id === id);
    if (!ex) return;
    // An example comes with its circuit built on the virtual Arduino, so it runs as it is.
    createProject(ex.name, { language: 'blocks', workspace: ex.workspace });
    wireForMe(ex.ledColors);
  }

  /** A copy of the open project, blocks and circuit, under a new name; the copy is what's open after. */
  function duplicateProject() {
    const program = programNow();
    if (!program) return;
    createProject(`${name} copy`, program, structuredClone(projectNow.current.circuit));
  }

  function renameProject(next: string) {
    setRenaming(false);
    const wanted = next.trim();
    if (!wanted || wanted === name) return;
    setName(uniqueName(wanted, projects.filter((p) => p.id !== projectId && (p.language ?? 'blocks') === language).map((p) => p.name)));
  }

  async function deleteProject() {
    const id = projectNow.current.id;
    if (!id || !(await confirmDialog(`Delete "${name}"? It can't be brought back.`))) return;
    // Nobody is open until the next one is: nothing may write the deleted file again.
    projectNow.current = { ...projectNow.current, id: null };
    setProjectId(null);
    try {
      await projectStore.remove(id);
    } catch (e) {
      setStatus({ kind: 'error', message: `Could not delete "${name}": ${e instanceof Error ? e.message : e}` });
    }
    const rest = projects.filter((p) => p.id !== id).sort(byName);
    setProjects(rest);
    await whileOpening(async () => {
      if (rest.length > 0) await openProject(rest[0].id);
      if (!projectNow.current.id) {
        // That was the last one (or the next would not open): start a fresh project.
        const projectName = uniqueName('My project', rest.map((p) => p.name));
        const fresh = newProjectId(projectName, rest.map((p) => p.id));
        setProjects([...rest, { id: fresh, name: projectName, updated: Date.now() }]);
        showProject(fresh, projectName, { language: 'blocks', workspace: emptyWorkspace }, projectNow.current.board);
      }
    })();
  }

  /**
   * Keeps projects in another folder from now on (null: the app's own), from Settings.
   * The open project is saved where it was, then the newest project in the new folder
   * opens. An empty folder gets the project on screen, so there is always one open.
   */
  async function changeProjectsDir(path: string | null) {
    await saveNow();
    const open = projectNow.current;
    // Nobody is open while the folder changes: nothing may be written to the wrong one.
    projectNow.current = { ...open, id: null };
    setProjectId(null);
    let settings;
    try {
      settings = await setProjectsDir(path);
    } catch (e) {
      // The folder could not be used: carry on in the old one.
      projectNow.current = { ...projectNow.current, id: open.id };
      setProjectId(open.id);
      throw e;
    }
    let list: ProjectMeta[] = [];
    try {
      list = await projectStore.list();
    } catch (e) {
      setStatus({ kind: 'error', message: `Could not read the projects folder: ${e instanceof Error ? e.message : e}` });
    }
    setProjects(list);
    if (list.length > 0) await openProject([...list].sort((a, b) => b.updated - a.updated)[0].id);
    if (!projectNow.current.id) {
      const projectName = uniqueName(open.name, list.map((p) => p.name));
      const id = newProjectId(projectName, list.map((p) => p.id));
      projectNow.current = { ...projectNow.current, id, name: projectName };
      lastSaved.current = null;
      setProjects([...list, { id, name: projectName, updated: Date.now(), language: open.language }]);
      setName(projectName);
      setProjectId(id);
      rememberProject(id);
    }
    return settings;
  }

  // At the start: find the projects, and work out which one this window has open.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let list: ProjectMeta[] = [];
      try {
        list = await projectStore.list();
      } catch (e) {
        setStatus({ kind: 'error', message: `Could not read the projects folder: ${e instanceof Error ? e.message : e}` });
      }
      const here = localStorage.getItem(PROJECT_KEY);
      const saved = isDesktop ? await getSettings().then((s) => s.lastProject, () => null) : null;
      if (cancelled) return;
      const last = saved ?? here;
      if (last && autosave && last === here) {
        // The window starts from the project as it was left. If its file is gone, the first save writes it again.
        setProjects(list.some((p) => p.id === last) ? list : [...list, { id: last, name, updated: Date.now(), language }]);
        setProjectId(last);
        rememberProject(last);
      } else if (last && list.some((p) => p.id === last)) {
        // The window forgot what it had on screen, but the app remembers: open that project from its file.
        setProjects(list);
        await openProject(last);
      } else if (autosave || list.length === 0) {
        // Nothing to go back to: what is on screen becomes a project of its own.
        const projectName = uniqueName(name, list.map((p) => p.name));
        const id = newProjectId(projectName, list.map((p) => p.id));
        setProjects([...list, { id, name: projectName, updated: Date.now(), language }]);
        setName(projectName);
        setProjectId(id);
        rememberProject(id);
        // A first start shows the starter program: its circuit comes ready-made, like an example's.
        if (!autosave) wireForMe();
      } else {
        // The folder has projects but this window remembers none: open the newest.
        setProjects(list);
        await openProject([...list].sort((a, b) => b.updated - a.updated)[0].id);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Once, when the window opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Upload: compile and upload in one go, or run on the virtual Arduino ──
  const boardName = BOARDS.find((b) => b.fqbn === board)?.name ?? 'Arduino';

  function stopVirtual() {
    runToken.current++;
    runner.current?.stop();
    runner.current = null;
    setRunning(false);
    setBuilding(false);
    simBoard.reset();
  }

  /**
   * Runs a C++ project on the virtual Arduino: the sketch is compiled as for a real Uno,
   * and the machine code runs on an emulated chip (src/sim/avr). A sketch that doesn't
   * compile leaves the board off, with its mistakes marked in the editor.
   */
  async function runCpp(): Promise<UploadOutcome> {
    stopVirtual();
    const token = runToken.current;
    const sketch = projectNow.current.code;
    if (!canBuild) {
      const message = 'Running C++ on the virtual Arduino needs the Luka desktop app.';
      setStatus({ kind: 'notice', message });
      return { ok: false, message };
    }
    setBuilding(true);
    try {
      const result = await buildSketch(sketch, BOARDS[0].fqbn);
      if (token !== runToken.current) return { ok: false, message: 'The program changed while it was being compiled.' };
      setDiagnostics(parseDiagnostics(result.output));
      if (!result.success || !result.hex) {
        const message = firstError(result.output) ?? explainFailure(result.output);
        // The mistakes are marked in the editor, with the first one under it: no message over the code.
        setLog(result.output.split('\n'));
        if (!firstError(result.output)) setStatus({ kind: 'error', message });
        else setStatus((st) => (st.kind === 'error' ? { kind: 'idle' } : st));
        return { ok: false, message, log: result.output.split('\n') };
      }
      const r = new AvrRunner(simBoard, result.hex, { print: sendSimSerial });
      runner.current = r;
      setRunning(true);
      setStatus((st) => (st.kind === 'error' ? { kind: 'idle' } : st));
      r.start();
      return { ok: true, message: 'The program is running on the virtual Arduino.' };
    } catch (e) {
      if (token !== runToken.current) return { ok: false, message: 'The program changed while it was being compiled.' };
      const message = e instanceof Error ? e.message : String(e);
      setStatus({ kind: 'error', message });
      return { ok: false, message };
    } finally {
      if (token === runToken.current) setBuilding(false);
    }
  }

  /** Runs the program on the virtual Arduino, from the start, like a fresh upload. */
  function runVirtual() {
    if (projectNow.current.language === 'cpp') {
      void runCpp();
      return;
    }
    const ws = editor.current?.workspace();
    if (!ws) return;
    stopVirtual();
    // The block that is running is not marked on the canvas: the board shows what the program does.
    const r = new BlockRunner(simBoard, { print: sendSimSerial });
    runner.current = r;
    setRunning(true);
    // No "it's running" message: the power switch lights up and the board comes alive.
    setStatus({ kind: 'idle' });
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

  // The virtual Arduino is live: there is nothing to upload. While its power is
  // on it runs the blocks, and starts again from the top a moment after they
  // change (or another project is opened).
  const liveKey = `${projectId}\n${code}`;
  const liveKeyNow = useRef(liveKey);
  liveKeyNow.current = liveKey;
  /** The program the board was last started with. */
  const startedKey = useRef<string | null>(null);
  useEffect(() => {
    if (!virtual || !power || !code) return;
    if (startedKey.current === liveKey && (runner.current || language === 'cpp')) return;
    // C++ is compiled before it runs, so it waits for a longer pause in the typing.
    const id = setTimeout(() => {
      startedKey.current = liveKey;
      runVirtual();
    }, language === 'cpp' ? 900 : 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [virtual, power, liveKey]);
  function powerVirtual(on: boolean) {
    setPower(on);
    if (on) {
      startedKey.current = liveKeyNow.current;
      runVirtual();
    } else {
      startedKey.current = null;
      stopVirtual();
    }
  }

  // A C++ project headed for a real board is checked in the background too, a moment after
  // each change, so its mistakes are marked without pressing Upload.
  useEffect(() => {
    if (language !== 'cpp' || virtual || !isDesktop || !cppCode) return;
    let dropped = false;
    const id = setTimeout(() => {
      measureSketch(cppCode, board).then(
        (result) => !dropped && setDiagnostics(parseDiagnostics(result.output)),
        () => {},
      );
    }, 900);
    return () => {
      dropped = true;
      clearTimeout(id);
    };
  }, [language, virtual, cppCode, board]);
  // Messages typed in the message box go to the virtual Arduino.
  useEffect(() => onSimInput((text) => simBoard.sendSerial(text)), [simBoard]);

  async function run(): Promise<UploadOutcome> {
    if (busyRef.current) return { ok: false, message: 'An upload is already going on. Try again when it is done.' };
    if (virtual) {
      // Nothing to upload: switch it on, from the start.
      if (projectNow.current.language === 'cpp') {
        setPower(true);
        startedKey.current = liveKeyNow.current;
        return runCpp();
      }
      powerVirtual(true);
      return { ok: true, message: 'The program is running on the virtual Arduino.' };
    }
    if (!isDesktop) {
      const message = 'Running on a board needs the Luka desktop app.';
      setStatus({ kind: 'error', message });
      return { ok: false, message };
    }
    busyRef.current = true;
    setLog([]);
    const lines: string[] = [];
    let outcome: UploadOutcome;
    const ws = editor.current?.workspace();
    const cpp = projectNow.current.language === 'cpp';
    const sketch = cpp ? projectNow.current.code : ws ? arduinoGenerator.generateSketch(ws) : code;
    setUploaded(false);
    setStatus({ kind: 'busy', step: 'check', message: 'Checking your program…' });

    // Look again right before uploading, in case the board was just plugged in.
    const target = await refreshPorts();
    if (!target) setStatus({ kind: 'busy', message: 'Checking your program…' });
    const denied = target ? await portProblem(target) : null;
    if (denied) {
      busyRef.current = false;
      return { ok: false, message: denied, log: [] };
    }
    const reopenSerial = !!target && serialConnected;
    if (reopenSerial) {
      await serialClose();
      setSerialConnected(false);
    }
    // Which board to upload as. A genuine board, or one chosen in Settings: that one. A clone
    // whose USB chip could be on several boards: each in turn, until one answers.
    const info = portsRef.current.find((p) => p.address === target);
    const finding = !!info && boardAutoRef.current;
    const tries = finding ? uploadCandidates(info, rememberedRef.current) : [board];
    const nameOf = (fqbn: string) => BOARDS.find((b) => b.fqbn === fqbn)?.name ?? 'Arduino';
    try {
      let result!: CompileResult;
      let fqbn = tries[0];
      let from = 0;
      for (const [i, candidate] of tries.entries()) {
        fqbn = candidate;
        const name = nameOf(fqbn);
        if (i > 0) {
          const note = `It didn't answer as an ${nameOf(tries[i - 1])}. Trying as an ${name}…`;
          lines.push('', note, '');
          setLog((l) => [...l, '', note, '']);
          setStatus({ kind: 'busy', step: 'check', message: note });
          setTrying(name);
        }
        from = lines.length;
        result = await compileSketch(sketch, fqbn, target, (line) => {
          lines.push(line);
          setLog((l) => [...l, line]);
          // arduino-cli prints the size summary when compiling is done and uploading starts.
          if (target && /^Sketch uses|^Global variables use/.test(line)) {
            setStatus({ kind: 'busy', step: 'upload', message: `Sending it to the ${name}…` });
          }
        });
        const said = `${result.output}\n${lines.slice(from).join('\n')}`;
        if (result.success || i === tries.length - 1 || !boardDidNotAnswer(said)) break;
      }
      if (cpp) setDiagnostics(parseDiagnostics(`${result.output}\n${lines.slice(from).join('\n')}`));
      const use = result.success ? parseMemoryUse(`${result.output}\n${lines.slice(from).join('\n')}`) : null;
      if (use) setMemory({ ...use, fqbn });
      if (result.success && target && finding) {
        // Now it is known: show it, and start with it next time.
        setBoard(fqbn);
        if (!info.exact) setRemembered(remember(target, fqbn));
      }
      if (!result.success) {
        const message = (cpp && firstError(result.output)) || explainFailure(result.output);
        setStatus({ kind: 'error', message });
        outcome = { ok: false, message, log: tries.length === 1 && result.output ? result.output.split('\n') : lines };
      } else if (!target) {
        const message = 'Your program looks good. Plug in your Arduino with the USB cable and press Upload again, or pick the virtual Arduino at the top.';
        setStatus({ kind: 'notice', message });
        outcome = { ok: true, message: 'The program compiled, but no board is plugged in, so nothing was uploaded.', log: lines };
      } else {
        const message = `Done. Your program is running on the ${nameOf(fqbn)}.`;
        // Said under the board in the device panel, not in a message over the blocks.
        setStatus({ kind: 'idle' });
        setUploaded(true);
        clearTimeout(uploadedTimer.current);
        uploadedTimer.current = setTimeout(() => setUploaded(false), 6000);
        outcome = { ok: true, message, log: lines };
      }
    } catch (e) {
      setStatus({ kind: 'error', message: String(e) });
      outcome = { ok: false, message: String(e), log: lines };
    } finally {
      busyRef.current = false;
      setTrying(null);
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
  /** While a divider is dragged nothing gets selected, not even the code view's text (see index.css). */
  function holdSelection() {
    window.getSelection()?.removeAllRanges();
    document.documentElement.classList.add('resizing');
    const done = () => {
      document.documentElement.classList.remove('resizing');
      window.removeEventListener('pointerup', done);
    };
    window.addEventListener('pointerup', done);
  }

  function startResize(e: React.PointerEvent) {
    e.preventDefault();
    holdSelection();
    const startX = e.clientX;
    const startWidth = shownPanelWidth;
    const move = (ev: PointerEvent) =>
      setPanelWidth(Math.min(Math.max(startWidth - (ev.clientX - startX), PANEL_MIN), window.innerWidth * 0.65));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function startSplitResize(e: React.PointerEvent) {
    e.preventDefault();
    holdSelection();
    const host = splitHost.current;
    if (!host) return;
    const rect = host.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      const split = Math.min(0.85, Math.max(0.2, (ev.clientY - rect.top) / rect.height));
      setDeviceSplit(split);
      localStorage.setItem(DEVICE_SPLIT_KEY, String(split));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }


  function chooseVirtual(on: boolean) {
    if (!on) {
      startedKey.current = null;
      stopVirtual();
    } else if (!virtual) setBottomTab('parts');
    setVirtual(on);
  }

  const selectedPort = ports.find((p) => p.address === port);
  // A board that was just plugged in or chosen, on a computer that keeps its port from Luka:
  // said before Upload is pressed, so the first try isn't a failure.
  useEffect(() => {
    if (port && !virtual) void portProblem(port, true);
  }, [port, virtual, portProblem]);
  /** A clone whose board isn't known yet (no upload to it has worked): it is plainly "Arduino" until one does. */
  const boardUnsure = boardAuto && !!selectedPort && !boardKnown(selectedPort, remembered);
  const shownBoardName = boardUnsure ? 'Arduino' : boardName;
  /** A port as the device menu names it: the board when the app knows it, else what the USB chip says. */
  const portName = (p: Port) =>
    boardKnown(p, remembered)
      ? (BOARDS.find((b) => b.fqbn === likelyBoard(p, remembered))?.name ?? 'Arduino')
      : (p.boardName ?? (p.label.replace(` (${p.address})`, '') || 'USB device'));
  const simEditor = useSimEditor({ board: simBoard, circuit, setCircuit, blockParts });
  // Opening another project fits and centres the virtual device view (2D or 3D)
  // on its circuit, as the blocks canvas does. Runs after the new circuit is drawn.
  useEffect(() => {
    if (projectId) simEditor.view.current?.fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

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
  /** Builds the circuit for the blocks on screen on the virtual Arduino, as "Assemble it for me" does. */
  /** The parts the last "Wire it for me" had no room for. */
  const leftOutNow = useRef<Part[]>([]);
  const wireForMe = (ledColors?: Record<number, LedColor>) => {
    const ws = editor.current?.workspace();
    const now = projectNow.current;
    const found = now.language === 'cpp' ? partsFromCode(now.code, simBoard.analogOffset) : ws ? partsFromWorkspace(ws) : blockParts;
    const parts = withPixelChains(withLedColors(found, ledColors), circuitNow.current);
    const { circuit: c, leftOut } = autoCircuitReport(parts, simBoard.analogOffset);
    leftOutNow.current = leftOut;
    agentSetCircuit(c);
    return c;
  };
  const listenToBoard = async () => {
    if (virtualNow.current || serialNow.current || !portRef.current) return;
    const denied = await portProblem(portRef.current);
    if (denied) throw new Error(denied);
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
      running: runningNow.current,
      language: projectNow.current.language,
    }),
    code: () => (projectNow.current.language === 'cpp' ? projectNow.current.code : null),
    setCode: (sketch) => {
      projectNow.current = { ...projectNow.current, code: sketch };
      setCppCode(sketch);
    },
    openAsCpp: () => {
      openAsCpp();
      return projectNow.current.name;
    },
    check: async () => {
      const now = projectNow.current;
      const ws = editor.current?.workspace();
      const sketch = now.language === 'cpp' ? now.code : ws ? arduinoGenerator.generateSketch(ws) : '';
      const result = virtualNow.current || !isDesktop ? await buildSketch(sketch, BOARDS[0].fqbn) : await measureSketch(sketch, now.board);
      if (now.language === 'cpp' && projectNow.current.code === sketch) setDiagnostics(parseDiagnostics(result.output));
      return result;
    },
    workspace: () => editor.current?.workspace() ?? null,
    loadBlocks: (workspace, newName, nextCircuit, asNew) => {
      if (asNew) {
        // An example opens as a project of its own; the open one is left as it is.
        createProject(newName ?? 'My project', { language: 'blocks', workspace }, nextCircuit);
        return;
      }
      stopVirtual();
      editor.current?.load(workspace);
      if (newName) renameProject(newName);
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
    stopVirtual: () => powerVirtual(false),
    circuit: () => circuitNow.current,
    setCircuit: agentSetCircuit,
    wireForMe,
    leftOut: () => leftOutNow.current,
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
  /** What the middle of the window shows. A C++ project's program is its code. */
  const shown = view === 'settings' ? 'settings' : language === 'cpp' ? 'code' : view;
  /** The messages area needs a board to talk to: the virtual one, or a plugged-in one. */
  const showMessages = virtual || !!selectedPort || serialConnected;
  /** The open tab: the first one when the app starts, and whenever the chosen one isn't there. A real board has Board and Serial; Controls is there while the circuit has something to press or turn. */
  const firstTab = virtual ? 'parts' : 'board';
  const tab =
    bottomTab === 'board' || bottomTab === 'serial'
      ? bottomTab
      : !virtual || (bottomTab === 'controls' && !simEditor.hasControls)
        ? firstTab
        : bottomTab;

  // The virtual Arduino is never uploaded to, so its program is compiled quietly in the
  // background, only while the Board tab is showing its memory.
  const liveMemory = useMemoryUse(code, BOARDS[0].fqbn, isDesktop && virtual && tab === 'board');

  /** Picks a board on USB from the device picker or the menu bar (null: no port, waiting for its cable). */
  function choosePort(address: string | null) {
    chooseVirtual(false);
    if (!address) return;
    setPort(address);
    const likely = likelyBoard(ports.find((p) => p.address === address), remembered);
    if (boardAuto && likely) setBoard(likely);
  }

  // The macOS menu bar: the same things the window has, in the same words (src/lib/appMenu.ts).
  useNativeMenu(
    appMenu(
      {
        appName: 'Luka',
        shown,
        language,
        projects: projects.map((p) => (p.id === projectId ? { ...p, name, language } : p)),
        currentId: projectId,
        examples,
        virtual,
        ports: ports.map((p) => ({ address: p.address, name: portName(p) })),
        port,
        busy,
        power,
        sound: simSound,
        tabs: showMessages
          ? [
              ...(virtual ? [{ id: 'parts', label: 'Parts' }] : []),
              ...(virtual && simEditor.hasControls ? [{ id: 'controls', label: 'Controls' }] : []),
              { id: 'board', label: 'Board' },
              { id: 'serial', label: 'Serial' },
            ]
          : [],
        tab,
        mode3d: simEditor.mode3d,
        dark,
        canAssemble: blockParts.length > 0,
        hasCircuit: circuit.parts.length + circuit.wires.length > 0,
      },
      {
        showSettings: () => setView('settings'),
        newProject: () => void whileOpening(newBlankProject)(),
        newFromExample: (id) => void whileOpening(() => newFromExample(id))(),
        cloneProject: () => void whileOpening(duplicateProject)(),
        openProject: openFromMenu,
        openAsCpp: () => void whileOpening(openAsCpp)(),
        rename: () => setRenaming(true),
        deleteProject: () => void deleteProject(),
        showProjectsFolder: () => void showProjectsFolder().catch((e) => setStatus({ kind: 'error', message: String(e) })),
        show: setView,
        zoomBlocks: (step) => editor.current?.zoom(step),
        fitBlocks: () => editor.current?.fit(),
        fitBoard: () => simEditor.view.current?.fit(),
        set3d: simEditor.setMode3d,
        setDark: (on) => on !== dark && toggleTheme(),
        chooseVirtual: () => chooseVirtual(true),
        choosePort,
        upload: () => void runRef.current(),
        setPower: powerVirtual,
        setSound: setSimSound,
        showTab: (id) => {
          if (view === 'settings') setView(language === 'cpp' ? 'code' : 'blocks');
          setBottomTab(id as typeof bottomTab);
        },
        assemble: () => void simEditor.wireForMe(),
        clearBoard: () => void simEditor.clearAll(),
        arduinoReference: () => void openUrl('https://docs.arduino.cc/language-reference/'),
      },
    ),
    isMacDesktop,
  );

  const bottomTabs = (
    <PanelTabs
      value={tab}
      onChange={setBottomTab}
      tabs={[
        ...(virtual ? [{ id: 'parts' as const, label: 'Parts', dot: simEditor.issues.length > 0 }] : []),
        ...(virtual && simEditor.hasControls ? [{ id: 'controls' as const, label: 'Controls' }] : []),
        { id: 'board', label: 'Board' },
        { id: 'serial', label: 'Serial' },
      ]}
    />
  );

  // The device picker, at the top of the device panel.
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
                                ? `${shownBoardName} · ${shortPort(selectedPort.address)}`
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
                  {/* No list of board types: the app works out which Arduino it is (a manual
                      choice is in Settings). With nothing plugged in there is still one entry,
                      to switch to the real board and see it waiting for its cable. */}
                  <DropdownMenuLabel>USB</DropdownMenuLabel>
                  {!isDesktop && (
                    <p className="px-2 pb-1.5 text-xs text-muted-foreground">Real boards need the desktop app.</p>
                  )}
                  {ports.length === 0 && (
                    <MenuChoice disabled={!isDesktop} checked={!virtual} onSelect={() => chooseVirtual(false)}>
                      Arduino on USB <span className="text-muted-foreground">· not plugged in</span>
                    </MenuChoice>
                  )}
                  {ports.map((p) => (
                    <MenuChoice
                      key={p.address}
                      checked={!virtual && p.address === port}
                      onSelect={() => choosePort(p.address)}
                    >
                      {portName(p)} <span className="text-muted-foreground">· {shortPort(p.address)}</span>
                    </MenuChoice>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
  );

  // Upload: always at the right end of the window bar, above the blocks and code.
  const uploadButton = (className: string) => (
    <Button onClick={run} disabled={busy} size="sm" className={className}>
      {busy ? <Loader2 className="animate-spin" /> : <Usb className="size-3.5" />}
      {status.kind === 'busy' ? (status.step === 'upload' ? 'Uploading…' : 'Checking…') : 'Upload program'}
    </Button>
  );

  return (
    <TooltipProvider delayDuration={400}>
      <div className={cn('flex h-full', !isDesktop && 'transition-opacity duration-150', !ready && !isDesktop && 'opacity-0')}>
      <div className="flex min-w-0 flex-1 flex-col">
        {/* ── Top bar: one bar across, above the block list and the canvas alike, with the project
            switcher in its middle (the Settings view has its own name there instead). On macOS the window controls sit in its left end (titleBarStyle
            Overlay), so it keeps clear of them on both sides to stay centred. A real board's Upload
            sits under its drawing in the device panel and the virtual one runs live. */}
        <header
          data-tauri-drag-region
          className={cn(
            'relative z-10 flex h-10 shrink-0 items-center justify-center border-b bg-background',
            isMacDesktop ? 'px-20' : drawsWindowControls && view === 'settings' ? 'px-36' : 'px-1.5',
          )}
        >
          {view === 'settings' ? (
            <h1 className="text-[13px] font-medium">Settings</h1>
          ) : (
            <ProjectMenu
              name={name}
              currentId={projectId}
              projects={projects}
              examples={examples}
              renaming={renaming}
              setRenaming={setRenaming}
              onOpen={openFromMenu}
              language={language}
              onNew={() => void whileOpening(newBlankProject)()}
              onOpenAsCpp={() => void whileOpening(openAsCpp)()}
              onExample={(id) => void whileOpening(() => newFromExample(id))()}
              onRename={renameProject}
              onDuplicate={() => void whileOpening(duplicateProject)()}
              onDelete={deleteProject}
            />
          )}
          {/* Once a newer Luka has been downloaded (src/lib/updates.ts). */}
          <div className={cn('absolute inset-y-0 flex items-center', drawsWindowControls && view === 'settings' ? 'right-36' : 'right-2')}>
            <UpdateButton />
          </div>
          {/* Settings hides the device panel, so on Windows and Linux the window's buttons move up here. */}
          {drawsWindowControls && view === 'settings' && <WindowControls className="absolute inset-y-0 right-0" />}
        </header>

        <div className="flex min-h-0 flex-1">
          {/* ── Ribbon: what the middle of the window shows, down the left edge:
              the program as blocks or as code, then the settings. */}
          <nav className="sidebarInk flex w-11 shrink-0 flex-col items-center gap-0.5 border-r bg-background py-1.5" aria-label="View">
            <div role="radiogroup" aria-label="Show" className="flex flex-col gap-0.5">
              {(
                [
                  // A C++ project has no blocks to show: its code is the program.
                  ...(language === 'cpp' ? [] : [['blocks', 'Blocks', <Blocks key="i" />] as const]),
                  ['code', language === 'cpp' ? 'C++ code' : 'Arduino code', <Code2 key="i" />],
                  ['settings', 'Settings', <Settings key="i" />],
                ] as const
              ).map(([id, label, icon]) => (
                <Tooltip key={id}>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      role="radio"
                      aria-checked={shown === id}
                      aria-label={label}
                      className={cn('size-8', shown === id && 'bg-muted text-foreground')}
                      onClick={() => setView(id)}
                    >
                      {icon}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="right">{label}</TooltipContent>
                </Tooltip>
              ))}
            </div>
            <div className="mt-auto" />
            <IconButton label={dark ? 'Dark mode (click for light)' : 'Light mode (click for dark)'} side="right" className="size-8" onClick={toggleTheme}>
              {dark ? <Moon /> : <Sun />}
            </IconButton>
          </nav>

          {/* ── The blocks, the code they make, or the settings ─────── */}
          <main className="relative flex min-w-0 flex-1 flex-col">
            <div className="relative min-h-0 flex-1">
              {/* The blocks stay where they are under the other views, so nothing has to be laid out again. */}
              <div className="absolute inset-0 isolate" inert={shown !== 'blocks'}>
                <BlocklyEditor
                  ref={editor}
                  initial={autosave ? (autosave.language === 'cpp' ? emptyWorkspace : autosave.workspace) : defaultWorkspace}
                  dark={dark}
                  onSidebarWidth={setSidebarWidth}
                  onReady={() => setReady(true)}
                  onChange={handleChange}
                />
              </div>
              {language === 'cpp' ? (
                // Kept under the settings, so the cursor and the undo history are still there afterwards.
                <div className="absolute inset-0 z-10 flex flex-col bg-background" aria-label="C++ code" hidden={shown !== 'code'}>
                  <div className="min-h-0 flex-1">
                    <CppEditor value={cppCode} onChange={setCppCode} diagnostics={diagnostics} />
                  </div>
                  <Problems diagnostics={diagnostics} building={building} />
                </div>
              ) : (
                shown === 'code' && (
                  <div className="absolute inset-0 z-10 bg-background" aria-label="Arduino code">
                    <CodePanel code={code} />
                  </div>
                )
              )}
              {view === 'settings' && (
                <div className="absolute inset-0 z-10 bg-background" aria-label="Settings">
                  <SettingsPage
                    board={boardAuto ? null : board}
                    onBoard={(fqbn) => {
                      setBoardAuto(!fqbn);
                      const next = fqbn ?? likelyBoard(selectedPort, remembered);
                      if (next) setBoard(next);
                    }}
                    onProjectsDir={changeProjectsDir}
                  />
                </div>
              )}
              <UploadStatus
                status={status}
                details={log}
                onDismiss={() => setStatus({ kind: 'idle' })}
              />
            </div>
          </main>
        </div>
      </div>

      {/* ── Device panel, full height: the board on top, its messages below. The Settings view
          has the window to itself: the panel is hidden, not taken away, so the board, what it
          sent and a running program are all still there afterwards. */}
      <div
        hidden={view === 'settings'}
        onPointerDown={startResize}
        className="relative z-20 w-px shrink-0 cursor-col-resize bg-border transition-colors before:absolute before:inset-y-0 before:-mx-1 before:w-2 hover:bg-ring"
      />
      <aside hidden={view === 'settings'} style={{ width: shownPanelWidth }} className="flex shrink-0 flex-col bg-background" aria-label="Device">
        <div data-tauri-drag-region className={cn('flex h-10 shrink-0 items-center gap-1 border-b px-1.5', drawsWindowControls && 'pr-0')}>
          <div data-tauri-drag-region className="flex min-w-0 flex-1 items-center gap-1">
            {devicePicker}
          </div>
          {/* Windows and Linux: no title bar, so the window's buttons end this bar (Settings has them in the top bar). */}
          {drawsWindowControls && view !== 'settings' && <WindowControls />}
        </div>
        <div ref={splitHost} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 shrink-0" style={{ height: showMessages ? `${deviceSplit * 100}%` : '100%' }}>
            {virtual ? (
              <SimulatorView ed={simEditor} dark={dark} />
            ) : (
              <UsbDeviceView
                boardName={selectedPort ? shownBoardName : null}
                port={selectedPort?.address ?? null}
                scanning={scanning}
                rescan={refreshPorts}
                disabled={!isDesktop}
                checking={status.kind === 'busy' && status.step !== 'upload'}
                uploading={status.kind === 'busy' && status.step === 'upload'}
                trying={trying}
                uploaded={uploaded}
                action={selectedPort ? uploadButton('h-8 min-w-36') : undefined}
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
                {/* The virtual Arduino's switches: the buzzer's sound, then power (the program runs
                    while it's on). On is the usual text colour, off a faint one. */}
                {tab === 'board' && virtual && (
                  <>
                    <IconButton
                      label={simSound ? 'Mute the buzzer' : 'Turn the buzzer sound on'}
                      aria-label={simSound ? 'Mute' : 'Sound on'}
                      className={cn('size-7', simSound ? 'text-foreground' : OFF)}
                      onClick={() => setSimSound(!simSound)}
                    >
                      {simSound ? <Volume2 /> : <VolumeX />}
                    </IconButton>
                    <IconButton
                      label={power ? 'Switch off' : 'Switch on'}
                      role="switch"
                      aria-checked={power}
                      aria-label="Power"
                      className={cn('size-7', power ? 'text-foreground' : OFF)}
                      onClick={() => powerVirtual(!power)}
                    >
                      {power ? <Power /> : <PowerOff />}
                    </IconButton>
                  </>
                )}
              </PanelBar>
              <div className="blocks-scrollbar min-h-0 flex-1 overflow-y-auto" role="tabpanel">
                {tab === 'parts' ? (
                  <PartsPanel ed={simEditor} />
                ) : tab === 'controls' ? (
                  <ControlsPanel ed={simEditor} />
                ) : (
                  <BoardInfo
                    name={virtual ? 'Virtual Arduino Uno' : boardName}
                    fqbn={virtual ? BOARDS[0].fqbn : board}
                    usage={virtual ? liveMemory.use : memory?.fqbn === board ? memory : null}
                    note={
                      virtual
                        ? !isDesktop
                          ? undefined
                          : liveMemory.measuring
                            ? 'Working out how much your program uses…'
                            : liveMemory.failed
                              ? 'Could not work out how much this program uses.'
                              : `Used by the program on screen. It updates as you change the ${language === 'cpp' ? 'code' : 'blocks'}.`
                        : memory?.fqbn === board
                          ? 'Used by your last upload.'
                          : boardUnsure
                            ? "Not sure yet which Arduino this is, so these are an Uno's numbers. The first upload finds out."
                            : 'Upload to see how much your program uses.'
                    }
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
              portUsable={async (p) => !(await portProblem(p))}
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

/** Under a C++ project's code: the first mistake the compiler found, and how many more there are. */
function Problems({ diagnostics, building }: { diagnostics: Diagnostic[]; building: boolean }) {
  const errors = diagnostics.filter((d) => d.severity === 'error');
  if (!errors.length && !building) return null;
  return (
    <div role="status" className="flex h-8 shrink-0 items-center gap-2 border-t px-3 text-xs text-muted-foreground">
      {errors.length > 0 ? (
        <>
          <span className="size-1.5 shrink-0 rounded-full bg-destructive" />
          <span className="truncate text-foreground select-text">
            Line {errors[0].line}: {errors[0].message}
          </span>
          {errors.length > 1 && <span className="shrink-0">and {errors.length - 1} more</span>}
        </>
      ) : (
        <>
          <Loader2 className="size-3 shrink-0 animate-spin" />
          <span>Compiling…</span>
        </>
      )}
    </div>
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
