import {
  BookOpen,
  CheckCheck,
  Code2,
  FilePlus2,
  FolderOpen,
  RefreshCw,
  Save,
  Terminal,
  Upload,
  Usb,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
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
} from '@/lib/backend';
import { explainFailure } from '@/lib/messages';
import { fileNameFor, nameFromPath, parseProject, serializeProject } from '@/lib/project';

const AUTOSAVE_KEY = 'diagrammatic.autosave';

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

  // ── Code generation + autosave ────────────────────────────────────
  // The workspace as last loaded or saved; "dirty" means it differs from this.
  const baseline = useRef<string | null>(null);
  const handleChange = useCallback((ws: Blockly.WorkspaceSvg) => {
    setCode(arduinoGenerator.generateSketch(ws));
    const current = JSON.stringify(Blockly.serialization.workspaces.save(ws));
    if (baseline.current === null) baseline.current = current;
    setDirty(current !== baseline.current);
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      const ws = editor.current?.save();
      if (ws) localStorage.setItem(AUTOSAVE_KEY, serializeProject(name, board, ws));
    }, 500);
    return () => clearTimeout(id);
  }, [code, name, board]);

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
  function loadProject(projectName: string, workspace: object, path: string | null, fqbn?: string) {
    baseline.current = null;
    editor.current?.load(workspace);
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
      loadProject(isDesktop ? nameFromPath(file.path) : project.name, project.workspace, isDesktop ? file.path : null, project.board);
    } catch (e) {
      setStatus({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }

  const save = useCallback(async () => {
    const ws = editor.current?.save();
    if (!ws) return;
    try {
      const path = await saveFile(serializeProject(name, board, ws), fileNameFor(name), filePath);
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
  }, [name, board, filePath]);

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
            />
          </div>
          <div
            onPointerDown={startResize}
            className="w-1.5 shrink-0 cursor-col-resize bg-border/60 transition-colors hover:bg-primary/40"
          />
          <aside style={{ width: panelWidth }} className="flex shrink-0 flex-col bg-card">
            <Tabs value={tab} onValueChange={setTab} className="min-h-0 flex-1 gap-0">
              <TabsList className="m-2 mb-1 self-start">
                <TabsTrigger value="code">
                  <Code2 /> Code
                </TabsTrigger>
                <TabsTrigger value="serial">
                  <Terminal /> Serial Monitor
                  {serialConnected && <span className="size-2 rounded-full bg-success" />}
                </TabsTrigger>
              </TabsList>
              <TabsContent value="code" className="min-h-0">
                <CodePanel code={code} />
              </TabsContent>
              <TabsContent value="serial" forceMount hidden={tab !== 'serial'} className="min-h-0">
                <SerialMonitor port={port} connected={serialConnected} setConnected={setSerialConnected} />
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
