import { ChevronsDownUp, ChevronsUpDown, LocateFixed, Minus, Plus, Search, X } from 'lucide-react';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Blockly, darkTheme, lightTheme } from '@/blockly';
import {
  buildSidebar,
  loadCollapsed,
  registerSectionHeaders,
  saveCollapsed,
  sectionNames,
  SIDEBAR_TOOLBAR,
  SidebarFlyout,
} from '@/blockly/sidebar';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

const SIDEBAR_KEY = 'diagrammatic.sidebar';
const START_SCALE = 0.8;


function loadSidebarPrefs(): { width: number | null } {
  try {
    const v = JSON.parse(localStorage.getItem(SIDEBAR_KEY) ?? '{}');
    return { width: typeof v.width === 'number' ? v.width : null };
  } catch {
    return { width: null };
  }
}

export type BlocklyEditorHandle = {
  load: (json: object) => void;
  save: () => object;
  workspace: () => Blockly.WorkspaceSvg | null;
};

type Props = {
  initial: object;
  dark: boolean;
  /** Called after any change that affects the program. */
  onChange: (workspace: Blockly.WorkspaceSvg) => void;
  /** Whether the block sidebar is hidden (the top bar has its toggle). */
  sidebarHidden: boolean;
  /** Called with the block sidebar's width in pixels (0 while hidden). */
  onSidebarWidth: (width: number) => void;
};

export const BlocklyEditor = forwardRef<BlocklyEditorHandle, Props>(function BlocklyEditor(
  { initial, dark, onChange, sidebarHidden, onSidebarWidth },
  ref,
) {
  const host = useRef<HTMLDivElement>(null);
  const ws = useRef<Blockly.WorkspaceSvg | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Sidebar: search query, collapsed sections, and a counter bumped whenever
  // variables change so the Variables section is rebuilt.
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState(loadCollapsed);
  const [varsVersion, setVarsVersion] = useState(0);
  const [sidebarWidth, setSidebarWidthState] = useState(0);
  const onSidebarWidthRef = useRef(onSidebarWidth);
  onSidebarWidthRef.current = onSidebarWidth;
  const setSidebarWidth = (w: number) => {
    setSidebarWidthState(w);
    onSidebarWidthRef.current(w);
  };
  const [prefs, setPrefs] = useState(loadSidebarPrefs);
  const search = useRef<HTMLInputElement>(null);
  const flyout = () => (ws.current?.getFlyout() as SidebarFlyout | null) ?? null;

  useEffect(() => localStorage.setItem(SIDEBAR_KEY, JSON.stringify(prefs)), [prefs]);
  useEffect(() => flyout()?.setHidden(sidebarHidden), [sidebarHidden]);
  useEffect(() => flyout()?.setFixedWidth(prefs.width), [prefs.width]);

  const allCollapsed = sectionNames.every((n) => collapsed.has(n));
  function toggleAll() {
    const next = new Set(allCollapsed ? [] : sectionNames);
    saveCollapsed(next);
    setCollapsed(next);
  }

  /** Drag the sidebar's right edge to widen it (it never gets narrower than its blocks); double-click to fit. */
  function startResize(e: React.PointerEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = sidebarWidth;
    const move = (ev: PointerEvent) =>
      setPrefs((p) => ({ ...p, width: Math.round(Math.min(Math.max(startWidth + ev.clientX - startX, 0), 640)) }));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  useImperativeHandle(ref, () => ({
    load(json) {
      if (!ws.current) return;
      Blockly.Events.disable();
      try {
        ws.current.clear();
        Blockly.serialization.workspaces.load(json, ws.current);
      } finally {
        Blockly.Events.enable();
      }
      ws.current.scrollCenter();
      onChangeRef.current(ws.current);
    },
    save: () => (ws.current ? Blockly.serialization.workspaces.save(ws.current) : {}),
    workspace: () => ws.current,
  }));

  useEffect(() => {
    if (!host.current) return;
    const workspace = Blockly.inject(host.current, {
      plugins: { flyoutsVerticalToolbox: SidebarFlyout },
      toolbox: { kind: 'flyoutToolbox', contents: [{ kind: 'sep', gap: 1 }] },
      renderer: 'zelos',
      theme: dark ? darkTheme : lightTheme,
      trashcan: false,
      sounds: false,
      media: './blockly-media/',
      grid: { spacing: 24, length: 2, colour: 'currentColor', snap: true }, // coloured by --grid in index.css
      zoom: { controls: false, wheel: true, startScale: START_SCALE, maxScale: 2, minScale: 0.4, scaleSpeed: 1.15 },
      move: { scrollbars: true, drag: true, wheel: false },
      maxInstances: { arduino_setup: 1, arduino_loop: 1 },
    });
    ws.current = workspace;
    const sidebar = workspace.getFlyout() as SidebarFlyout;
    sidebar.onWidthChange = setSidebarWidth;
    sidebar.setHidden(sidebarHidden);
    sidebar.setFixedWidth(prefs.width);

    Blockly.serialization.workspaces.load(initial, workspace);
    registerSectionHeaders(workspace, (name) =>
      setCollapsed((prev) => {
        const next = new Set(prev);
        if (!next.delete(name)) next.add(name);
        saveCollapsed(next);
        return next;
      }),
    );
    // Grey out blocks that aren't inside "when Arduino starts" or "forever".
    workspace.addChangeListener(Blockly.Events.disableOrphans);
    workspace.addChangeListener((e: Blockly.Events.Abstract) => {
      if (e.isUiEvent) return;
      if (e.type === Blockly.Events.VAR_CREATE || e.type === Blockly.Events.VAR_DELETE || e.type === Blockly.Events.VAR_RENAME)
        setVarsVersion((v) => v + 1);
      onChangeRef.current(workspace);
    });
    onChangeRef.current(workspace);

    const resize = new ResizeObserver(() => Blockly.svgResize(workspace));
    resize.observe(host.current);
    return () => {
      resize.disconnect();
      workspace.dispose();
      ws.current = null;
    };
    // The workspace is created once; theme changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    ws.current?.setTheme(dark ? darkTheme : lightTheme);
  }, [dark]);

  useEffect(() => {
    const workspace = ws.current;
    if (!workspace) return;
    workspace.updateToolbox(buildSidebar(workspace, query, collapsed));
  }, [query, collapsed, varsVersion]);

  // "/" jumps to the search box, like on most sites.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.key !== '/' || target.closest('input, textarea, [contenteditable]')) return;
      e.preventDefault();
      search.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The sidebar's own toolbar: search and collapse / expand all, above the blocks.
  const toolbar = (
    <div
      className="absolute top-0 left-0 z-20 flex items-center gap-1 border-r border-b bg-background px-2"
      style={{ width: sidebarWidth, height: SIDEBAR_TOOLBAR }}
    >
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <input
          ref={search}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && (setQuery(''), e.currentTarget.blur())}
          placeholder="Search blocks"
          aria-label="Search blocks"
          className="h-7 w-full rounded-md border border-transparent bg-muted/70 pr-7 pl-7 text-[13px] outline-none placeholder:text-muted-foreground focus-visible:border-input focus-visible:bg-canvas"
        />
        {query ? (
          <button
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        ) : (
          <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 font-mono text-[10px] text-muted-foreground/70">
            /
          </kbd>
        )}
      </div>
      <SidebarButton label={allCollapsed ? 'Expand all' : 'Collapse all'} onClick={toggleAll} disabled={!!query}>
        {allCollapsed ? <ChevronsUpDown /> : <ChevronsDownUp />}
      </SidebarButton>
    </div>
  );

  return (
    <>
      <div ref={host} className="absolute inset-0" />
      {!sidebarHidden && toolbar}
      {!sidebarHidden && (
        <div
          onPointerDown={startResize}
          onDoubleClick={() => setPrefs((p) => ({ ...p, width: null }))}
          title="Drag to widen. Double-click to fit the blocks."
          className="absolute top-0 bottom-0 z-30 w-1.5 cursor-col-resize transition-colors hover:bg-ring/40"
          style={{ left: sidebarWidth - 3 }}
        />
      )}
      {/* Zoom buttons, smaller than Blockly's own. */}
      <div className="absolute right-4 bottom-12 z-20 flex flex-col items-center gap-0.5 rounded-md border bg-background/90 p-0.5 backdrop-blur">
        <ZoomButton label="Zoom in" onClick={() => ws.current?.zoomCenter(1)}>
          <Plus />
        </ZoomButton>
        <ZoomButton label="Zoom out" onClick={() => ws.current?.zoomCenter(-1)}>
          <Minus />
        </ZoomButton>
        <ZoomButton
          label="Fit and center"
          onClick={() => {
            const w = ws.current;
            if (!w) return;
            w.setScale(START_SCALE);
            w.scrollCenter();
          }}
        >
          <LocateFixed />
        </ZoomButton>
      </div>
    </>
  );
});

function SidebarButton({
  label,
  className,
  children,
  ...props
}: { label: string; children: React.ReactNode } & React.ComponentProps<'button'>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          aria-label={label}
          className={cn(
            'flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4',
            className,
          )}
          {...props}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function ZoomButton(props: { label: string; children: React.ReactNode; onClick: () => void }) {
  return <SidebarButton {...props} className="size-6 [&_svg]:size-3.5" />;
}
