import { ChevronsDownUp, ChevronsUpDown, LocateFixed, Minus, Plus, Search, X } from 'lucide-react';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Blockly, darkTheme, lightTheme } from '@/blockly';
import {
  buildSidebar,
  registerSectionHeaders,
  sectionNames,
  SIDEBAR_INDENT,
  SIDEBAR_PADDING,
  SIDEBAR_TOOLBAR,
  SidebarFlyout,
} from '@/blockly/sidebar';
import { BlockHelpPopup } from '@/components/BlockHelpPopup';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { alertDialog, confirmDialog } from '@/lib/backend';
import { cn } from '@/lib/utils';

// Blockly's questions (such as "Delete 2 uses of the 'count' variable?") use the
// same native dialogs as the rest of the app. Variables are named on the block
// itself (see blockly/variables.ts), so Blockly never needs to prompt.
Blockly.dialog.setConfirm((message, callback) => void confirmDialog(message).then(callback));
Blockly.dialog.setAlert((message, callback) => void alertDialog(message).then(() => callback?.()));

const START_SCALE = 0.8;
/**
 * The block list starts this wide (the device panel then starts as wide as it and the ribbon).
 * In the 1200 px window of a first start that leaves the canvas a little wider than either side.
 */
export const SIDEBAR_START_WIDTH = 300;
/** As far out as zooming goes: small enough to fit a big program on a small screen. */
const MIN_SCALE = 0.1;


export type BlocklyEditorHandle = {
  load: (json: object) => void;
  save: () => object;
  workspace: () => Blockly.WorkspaceSvg | null;
  /** As the zoom buttons in the corner do. */
  zoom: (step: 1 | -1) => void;
  fit: () => void;
};

type Props = {
  initial: object;
  dark: boolean;
  /** The block list's width on screen, whenever it changes: the device panel starts as wide. */
  onSidebarWidth?: (width: number) => void;
  /** Once, when the block list has its width and the program is fitted in the canvas: ready to be seen. */
  onReady?: () => void;
  /** Called after any change that affects the program. */
  onChange: (workspace: Blockly.WorkspaceSvg) => void;
};

/** Room left around the blocks when they don't fit in the canvas, in pixels. */
const CANVAS_PADDING = 28;

/**
 * Draws the blocks waiting to be drawn, now. Blockly would wait for the next frame, which a
 * hidden page doesn't get: the desktop window stays hidden until the program is fitted in it.
 */
function drawn(): Promise<void> {
  Blockly.renderManagement.triggerQueuedRenders();
  return Promise.resolve();
}

/**
 * Puts the program in the middle of the canvas. A program too wide or too tall
 * to fit starts at the top left instead, so its beginning is what you see.
 *
 * It waits for the blocks to be drawn: until then Blockly doesn't know how big
 * they are, and would centre their top-left corner instead of the whole program.
 */
function centerBlocks(workspace: Blockly.WorkspaceSvg) {
  return drawn().then(() => {
    if (!workspace.getParentSvg()?.isConnected) return; // closed in the meantime
    const metrics = workspace.getMetricsManager();
    const view = metrics.getViewMetrics();
    const content = metrics.getContentMetrics();
    if (!content.width || !view.width) return;
    const place = (room: number, size: number) => (size + 2 * CANVAS_PADDING <= room ? (room - size) / 2 : CANVAS_PADDING);
    workspace.scroll(place(view.width, content.width) - content.left, place(view.height, content.height) - content.top);
  });
}
/**
 * Zooms out until the whole program fits in the canvas, then centres it. A
 * program that already fits is shown at the usual size, not blown up. Done when
 * the program is first shown, when another project is opened, and by the Fit
 * and center button.
 */
function fitBlocks(workspace: Blockly.WorkspaceSvg): Promise<unknown> {
  return drawn().then(() => {
    if (!workspace.getParentSvg()?.isConnected) return;
    // Measure the canvas as it is now: Blockly only remembers its size from the last resize, and
    // a panel beside it may have changed width since (the device panel does as the app starts).
    Blockly.svgResize(workspace);
    const metrics = workspace.getMetricsManager();
    const view = metrics.getViewMetrics();
    const content = metrics.getContentMetrics(true); // workspace units, the same at any zoom
    if (!content.width || !view.width) {
      workspace.setScale(START_SCALE);
      workspace.scrollCenter();
      return;
    }
    const room = (size: number) => Math.max(size - 2 * CANVAS_PADDING, 1);
    const fit = Math.min(room(view.width) / content.width, room(view.height) / content.height);
    workspace.setScale(Math.max(MIN_SCALE, Math.min(START_SCALE, fit)));
    return centerBlocks(workspace);
  });
}
/**
 * How long after the person's last wheel, click, drag or key press on the canvas a scroll or
 * zoom is still theirs. Blockly reports those a frame or so later, not as they happen.
 */
const INPUT_WINDOW = 500;

export const BlocklyEditor = forwardRef<BlocklyEditorHandle, Props>(function BlocklyEditor(
  { initial, dark, onSidebarWidth, onReady, onChange },
  ref,
) {
  const host = useRef<HTMLDivElement>(null);
  const ws = useRef<Blockly.WorkspaceSvg | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Sidebar: search query, collapsed sections, and a counter bumped whenever
  // variables change so the Variables section is rebuilt.
  const [query, setQuery] = useState('');
  // Every section starts collapsed, so the block list starts as just their names.
  const [collapsed, setCollapsed] = useState(() => new Set(sectionNames));
  const [varsVersion, setVarsVersion] = useState(0);
  const [fontVersion, setFontVersion] = useState(0);
  const [sidebarWidth, setSidebarWidth] = useState(0);
  /**
   * The width asked for: SIDEBAR_START_WIDTH until the person drags the edge, then theirs;
   * null fits the blocks at their usual size.
   */
  const [prefs, setPrefs] = useState<{ width: number | null }>({ width: SIDEBAR_START_WIDTH });
  /** The person has scrolled, zoomed or changed the blocks since they were put on screen. */
  const touched = useRef(false);
  const search = useRef<HTMLInputElement>(null);
  const flyout = () => (ws.current?.getFlyout() as SidebarFlyout | null) ?? null;

  const onSidebarWidthRef = useRef(onSidebarWidth);
  onSidebarWidthRef.current = onSidebarWidth;
  useEffect(() => {
    if (sidebarWidth) onSidebarWidthRef.current?.(sidebarWidth);
  }, [sidebarWidth]);
  useEffect(() => flyout()?.setFixedWidth(prefs.width), [prefs.width]);

  const allCollapsed = sectionNames.every((n) => collapsed.has(n));
  function toggleAll() {
    const next = new Set(allCollapsed ? [] : sectionNames);
    setCollapsed(next);
  }

  /** Drag the sidebar's right edge: wider leaves room to spare, narrower shrinks the blocks. Double-click to fit. */
  function startResize(e: React.PointerEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const from = sidebarWidth;
    const move = (ev: PointerEvent) =>
      setPrefs((p) => ({ ...p, width: Math.round(Math.min(Math.max(from + ev.clientX - startX, 0), Math.max(640, from))) }));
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
      touched.current = false;
      fitBlocks(ws.current);
      onChangeRef.current(ws.current);
    },
    save: () => (ws.current ? Blockly.serialization.workspaces.save(ws.current) : {}),
    workspace: () => ws.current,
    zoom: (step) => {
      touched.current = true;
      ws.current?.zoomCenter(step);
    },
    fit: () => ws.current && fitBlocks(ws.current),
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
      zoom: { controls: false, wheel: true, startScale: START_SCALE, maxScale: 2, minScale: MIN_SCALE, scaleSpeed: 1.15 },
      move: { scrollbars: true, drag: true, wheel: false },
      maxInstances: { arduino_setup: 1, arduino_loop: 1 },
    });
    ws.current = workspace;
    touched.current = false;
    const sidebar = workspace.getFlyout() as SidebarFlyout;
    sidebar.onWidthChange = setSidebarWidth;
    sidebar.setFixedWidth(prefs.width);

    // Quietly, as load() below does: putting the program on screen isn't a change by the person.
    Blockly.Events.disable();
    try {
      Blockly.serialization.workspaces.load(initial, workspace);
    } finally {
      Blockly.Events.enable();
    }
    fitBlocks(workspace);
    registerSectionHeaders(workspace, (name) =>
      setCollapsed((prev) => {
        const next = new Set(prev);
        if (!next.delete(name)) next.add(name);
        return next;
      }),
    );
    // A scroll or zoom is the person's only if they just used the wheel, mouse or keys on the
    // canvas. The app's own fitting moves the canvas too, and on Linux, where the window starts
    // hidden and Blockly reports changes a frame late, those reports can arrive at any time.
    let lastInput = -Infinity;
    const input = () => void (lastInput = performance.now());
    const byPerson = () => performance.now() - lastInput < INPUT_WINDOW;
    const inputs = ['wheel', 'pointerdown', 'pointermove', 'pointerup', 'keydown'] as const;
    const canvas = host.current;
    const onInput = (e: Event) => {
      if (e.type === 'pointermove' && !(e as PointerEvent).buttons) return; // just passing over
      input();
    };
    for (const type of inputs) canvas.addEventListener(type, onInput, { capture: true, passive: true });

    // Grey out blocks that aren't inside "when Arduino starts" or "forever".
    workspace.addChangeListener(Blockly.Events.disableOrphans);
    workspace.addChangeListener((e: Blockly.Events.Abstract) => {
      if (!e.isUiEvent || (e.type === Blockly.Events.VIEWPORT_CHANGE && byPerson())) touched.current = true;
      if (e.isUiEvent) return;
      if (e.type === Blockly.Events.VAR_CREATE || e.type === Blockly.Events.VAR_DELETE || e.type === Blockly.Events.VAR_RENAME)
        setVarsVersion((v) => v + 1);
      onChangeRef.current(workspace);
    });
    onChangeRef.current(workspace);

    // Blockly measures a block's text when it draws it. If the font arrives after
    // that, the measurements are those of a stand-in font: measure everything again.
    const { weight = '500', size = 11, family = 'sans-serif' } = workspace.getTheme().fontStyle ?? {};
    const font = `${weight} ${size}pt ${family}`;
    if (document.fonts && !document.fonts.check(font)) {
      document.fonts.load(font).then(() => {
        if (ws.current !== workspace) return;
        for (const block of workspace.getAllBlocks(false))
          for (const input of block.inputList) for (const field of input.fieldRow) field.forceRerender();
        sidebar.refit();
        setFontVersion((v) => v + 1);
        // The blocks changed size a little: put them back in the middle, unless they've been moved already.
        if (!touched.current) fitBlocks(workspace);
      });
    }

    const resize = new ResizeObserver(() => {
      Blockly.svgResize(workspace);
      tellReady.current(touched.current ? Promise.resolve() : fitBlocks(workspace));
    });
    resize.observe(host.current);
    return () => {
      for (const type of inputs) canvas.removeEventListener(type, onInput, { capture: true });
      resize.disconnect();
      workspace.dispose();
      ws.current = null;
    };
    // The workspace is created once; theme changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Until the person moves or zooms the canvas, the program stays fitted and centred in it as
  // the canvas gets its size: the window and the panels beside it settle as the app starts.
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const readyTold = useRef(false);
  /**
   * Says the app is ready once the block list has its width and the canvas has a size of its own.
   * On Linux the window has no size at all until it is shown (App.tsx), so the
   * canvas only gets one, and the blocks can only be fitted to it, some time after it starts.
   */
  const tellReady = useRef((fitted: Promise<unknown>) => {
    if (readyTold.current || !flyout()?.getWidth() || !host.current?.clientWidth) return;
    readyTold.current = true;
    void fitted.then(() => onReadyRef.current?.());
  });
  useEffect(() => {
    const workspace = ws.current;
    if (!workspace || !sidebarWidth) return;
    tellReady.current(touched.current ? Promise.resolve() : fitBlocks(workspace));
  }, [sidebarWidth]);

  useEffect(() => {
    ws.current?.setTheme(dark ? darkTheme : lightTheme);
  }, [dark]);

  useEffect(() => {
    const workspace = ws.current;
    if (!workspace) return;
    // Before the first layout (and after the font arrives), lay every section out
    // open, so the sidebar is sized for its widest block, collapsed or not, and
    // doesn't grow when a section is expanded. Both happen before the next paint.
    const sidebar = workspace.getFlyout() as SidebarFlyout | null;
    if (sidebar && !sidebar.measured) workspace.updateToolbox(buildSidebar(workspace, '', new Set()));
    workspace.updateToolbox(buildSidebar(workspace, query, collapsed));
  }, [query, collapsed, varsVersion, fontVersion]);

  // The sidebar's own toolbar, above the blocks: one flat row with the search
  // field and, on the right, the expand all / collapse all button. The search
  // icon starts where the sections' icons do and its text where their names and
  // blocks do; its bottom edge is the only line between it and the blocks.
  const toolbar = (
    <div
      className="sidebarInk absolute top-0 left-0 z-20 flex items-center gap-0.5 border-b bg-background pr-1.5 text-muted-foreground transition-colors has-[input:focus]:text-foreground"
      style={{ width: sidebarWidth, height: SIDEBAR_TOOLBAR, paddingLeft: SIDEBAR_PADDING }}
    >
      <label className="flex h-full min-w-0 flex-1 cursor-text items-center" style={{ gap: SIDEBAR_INDENT - 14 }}>
        <Search className="size-3.5 shrink-0 transition-colors" />
        <input
          ref={search}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && (setQuery(''), e.currentTarget.blur())}
          placeholder="Search blocks"
          aria-label="Search blocks"
          className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
        />
      </label>
      {query && (
        <SidebarButton label="Clear search" onClick={() => (setQuery(''), search.current?.focus())}>
          <X />
        </SidebarButton>
      )}
      <SidebarButton label={allCollapsed ? 'Expand all' : 'Collapse all'} onClick={toggleAll} disabled={!!query}>
        {allCollapsed ? <ChevronsUpDown /> : <ChevronsDownUp />}
      </SidebarButton>
    </div>
  );

  return (
    <>
      <div ref={host} className="absolute inset-0" />
      {toolbar}
      {/* The sidebar's right edge: the one line between it and the canvas, and the
          handle to drag it wider. */}
      <div
        onPointerDown={startResize}
        onDoubleClick={() => setPrefs((p) => ({ ...p, width: null }))}
        title="Drag to resize. Double-click to fit the blocks."
        className="group absolute top-0 bottom-0 z-30 w-[7px] cursor-col-resize"
        style={{ left: sidebarWidth - 4 }}
      >
        <div className="mx-auto h-full w-px bg-border transition-colors group-hover:bg-ring" />
      </div>
      {/* Zoom buttons, smaller than Blockly's own. */}
      <div className="absolute right-4 bottom-5 z-20 flex flex-col items-center gap-0.5 rounded-md border bg-background/90 p-0.5 backdrop-blur">
        <ZoomButton label="Zoom in" onClick={() => ws.current?.zoomCenter(1)}>
          <Plus />
        </ZoomButton>
        <ZoomButton label="Zoom out" onClick={() => ws.current?.zoomCenter(-1)}>
          <Minus />
        </ZoomButton>
        <ZoomButton
          label="Fit and center"
          onClick={() => ws.current && fitBlocks(ws.current)}
        >
          <LocateFixed />
        </ZoomButton>
      </div>
      <BlockHelpPopup />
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
