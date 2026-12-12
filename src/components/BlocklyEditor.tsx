import { LocateFixed, Minus, Plus, Search, X } from 'lucide-react';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Blockly, darkTheme, lightTheme, toolbox } from '@/blockly';
import { SIDEBAR_PADDING, SIDEBAR_TOOLBAR, SIDEBAR_WIDTH, SidebarFlyout, SidebarToolbox, searchResults } from '@/blockly/sidebar';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

const START_SCALE = 0.8;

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
};

/** Room left around the blocks when they don't fit in the canvas, in pixels. */
const CANVAS_PADDING = 28;

/**
 * Puts the program in the middle of the canvas: when it is first shown and when
 * another project is opened. A program too wide or too tall to fit starts at
 * the top left instead, so its beginning is what you see.
 *
 * It waits for the blocks to be drawn: until then Blockly doesn't know how big
 * they are, and would centre their top-left corner instead of the whole program.
 */
function centerBlocks(workspace: Blockly.WorkspaceSvg) {
  Blockly.renderManagement.finishQueuedRenders().then(() => {
    if (!workspace.getParentSvg()?.isConnected) return; // closed in the meantime
    const metrics = workspace.getMetricsManager();
    const view = metrics.getViewMetrics();
    const content = metrics.getContentMetrics();
    if (!content.width || !view.width) return;
    const place = (room: number, size: number) => (size + 2 * CANVAS_PADDING <= room ? (room - size) / 2 : CANVAS_PADDING);
    workspace.scroll(place(view.width, content.width) - content.left, place(view.height, content.height) - content.top);
    centred.set(workspace, `${workspace.scrollX},${workspace.scrollY}`);
  });
}
/** Where centerBlocks left each canvas, to tell its scrolling from the person's. */
const centred = new WeakMap<Blockly.WorkspaceSvg, string>();
const movedSinceCentred = (workspace: Blockly.WorkspaceSvg) => centred.get(workspace) !== `${workspace.scrollX},${workspace.scrollY}`;

export const BlocklyEditor = forwardRef<BlocklyEditorHandle, Props>(function BlocklyEditor(
  { initial, dark, onChange },
  ref,
) {
  const host = useRef<HTMLDivElement>(null);
  const ws = useRef<Blockly.WorkspaceSvg | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Sidebar: the search query, and a counter bumped whenever variables change
  // so that search results holding variable blocks are built again.
  const [query, setQuery] = useState('');
  const [varsVersion, setVarsVersion] = useState(0);
  const search = useRef<HTMLInputElement>(null);
  /** The panel of blocks is showing search results, not a category. */
  const showingResults = useRef(false);
  const panel = () => (ws.current?.getToolbox()?.getFlyout() as SidebarFlyout | null | undefined) ?? null;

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
      centerBlocks(ws.current);
      onChangeRef.current(ws.current);
    },
    save: () => (ws.current ? Blockly.serialization.workspaces.save(ws.current) : {}),
    workspace: () => ws.current,
  }));

  useEffect(() => {
    if (!host.current) return;
    const workspace = Blockly.inject(host.current, {
      plugins: { toolbox: SidebarToolbox, flyoutsVerticalToolbox: SidebarFlyout },
      toolbox: toolbox as unknown as Blockly.utils.toolbox.ToolboxDefinition,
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
    /** The person has scrolled, zoomed or changed the blocks since they were put on screen. */
    let touched = false;
    const sidebar = workspace.getToolbox()?.getFlyout() as SidebarFlyout;
    // The panel closed (a block was dragged out, the canvas was clicked): the search
    // that filled it is over too.
    sidebar.onHidden = () => {
      if (!showingResults.current) return;
      showingResults.current = false;
      setQuery('');
    };

    Blockly.serialization.workspaces.load(initial, workspace);
    centerBlocks(workspace);
    // Grey out blocks that aren't inside "when Arduino starts" or "forever".
    workspace.addChangeListener(Blockly.Events.disableOrphans);
    workspace.addChangeListener((e: Blockly.Events.Abstract) => {
      if (!e.isUiEvent || (e.type === Blockly.Events.VIEWPORT_CHANGE && movedSinceCentred(workspace))) touched = true;
      // A category was picked while search results were showing: its blocks replace them.
      if (e.type === Blockly.Events.TOOLBOX_ITEM_SELECT && (e as Blockly.Events.ToolboxItemSelect).newItem && showingResults.current) {
        showingResults.current = false;
        setQuery('');
      }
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
        workspace.getToolbox()?.refreshSelection();
        // The blocks changed size a little: put them back in the middle, unless they've been moved already.
        if (!touched) centerBlocks(workspace);
      });
    }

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

  /** Fill the panel with the blocks that match the search. */
  function showResults() {
    const workspace = ws.current;
    if (!workspace || !query.trim()) return;
    workspace.getToolbox()?.clearSelection();
    showingResults.current = true;
    panel()?.show(searchResults(workspace, query));
    panel()?.scrollToStart();
  }

  useEffect(() => {
    if (query.trim()) showResults();
    else if (showingResults.current) {
      showingResults.current = false;
      panel()?.hide();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, varsVersion]);

  // The search row, above the categories: one flat row whose icon starts where
  // the categories' dots do. Its bottom edge is the only line between the two.
  const toolbar = (
    <div
      className="absolute top-0 left-0 z-[80] flex items-center gap-0.5 border-r border-b bg-background pr-1.5 text-muted-foreground transition-colors has-[input:focus]:border-b-ring has-[input:focus]:text-foreground"
      style={{ width: SIDEBAR_WIDTH, height: SIDEBAR_TOOLBAR, paddingLeft: SIDEBAR_PADDING }}
    >
      <label className="flex h-full min-w-0 flex-1 cursor-text items-center gap-1.5">
        <Search className="size-3.5 shrink-0 transition-colors" />
        <input
          ref={search}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={showResults}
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
    </div>
  );

  return (
    <>
      <div ref={host} className="absolute inset-0" />
      {toolbar}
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
