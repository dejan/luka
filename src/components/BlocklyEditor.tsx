import { Search, X } from 'lucide-react';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Blockly, darkTheme, lightTheme } from '@/blockly';
import { buildSidebar, loadCollapsed, registerSectionHeaders, saveCollapsed } from '@/blockly/sidebar';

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
  /** Called when a block is clicked (not dragged). */
  onBlockClick?: (block: Blockly.BlockSvg) => void;
};

export const BlocklyEditor = forwardRef<BlocklyEditorHandle, Props>(function BlocklyEditor(
  { initial, dark, onChange, onBlockClick },
  ref,
) {
  const host = useRef<HTMLDivElement>(null);
  const ws = useRef<Blockly.WorkspaceSvg | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onBlockClickRef = useRef(onBlockClick);
  onBlockClickRef.current = onBlockClick;

  // Sidebar: search query, collapsed sections, and a counter bumped whenever
  // variables change so the Variables section is rebuilt.
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState(loadCollapsed);
  const [varsVersion, setVarsVersion] = useState(0);
  const [sidebarWidth, setSidebarWidth] = useState(0);
  const search = useRef<HTMLInputElement>(null);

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
      toolbox: { kind: 'flyoutToolbox', contents: [{ kind: 'sep', gap: 1 }] },
      renderer: 'zelos',
      theme: dark ? darkTheme : lightTheme,
      trashcan: true,
      sounds: true,
      media: './blockly-media/',
      grid: { spacing: 24, length: 2, colour: dark ? '#262626' : '#e5e5e5', snap: true },
      zoom: { controls: true, wheel: true, startScale: 0.8, maxScale: 2, minScale: 0.4, scaleSpeed: 1.15 },
      move: { scrollbars: true, drag: true, wheel: false },
      maxInstances: { arduino_setup: 1, arduino_loop: 1 },
    });
    ws.current = workspace;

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
      if (e.type === Blockly.Events.CLICK) {
        const click = e as Blockly.Events.Click;
        const block = click.targetType === 'block' && click.blockId ? workspace.getBlockById(click.blockId) : null;
        if (block) onBlockClickRef.current?.(block);
        return;
      }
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
    setSidebarWidth(workspace.getFlyout()?.getWidth() ?? 0);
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

  return (
    <>
      <div ref={host} className="absolute inset-0" />
      <div className="absolute top-2.5 left-2.5 z-30" style={{ width: Math.max(sidebarWidth - 20, 160) }}>
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <input
          ref={search}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && (setQuery(''), e.currentTarget.blur())}
          placeholder="Search blocks"
          aria-label="Search blocks"
          className="h-8 w-full rounded-lg border border-input bg-background pr-8 pl-8 text-[13px] outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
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
          <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border px-1 font-mono text-[10px] text-muted-foreground">
            /
          </kbd>
        )}
      </div>
    </>
  );
});
