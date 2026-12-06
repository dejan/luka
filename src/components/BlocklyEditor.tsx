import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { Blockly, darkTheme, lightTheme, toolbox } from '@/blockly';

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
      toolbox,
      renderer: 'zelos',
      theme: dark ? darkTheme : lightTheme,
      trashcan: true,
      sounds: true,
      media: './blockly-media/',
      grid: { spacing: 24, length: 2, colour: dark ? '#1e293b' : '#e2e8f0', snap: true },
      zoom: { controls: true, wheel: true, startScale: 0.8, maxScale: 2, minScale: 0.4, scaleSpeed: 1.15 },
      move: { scrollbars: true, drag: true, wheel: false },
      maxInstances: { arduino_setup: 1, arduino_loop: 1 },
    });
    ws.current = workspace;

    Blockly.serialization.workspaces.load(initial, workspace);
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

  return <div ref={host} className="absolute inset-0" />;
});
