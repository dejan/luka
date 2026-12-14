/**
 * The macOS menu bar, as plain data: what the app can do, named as the app names it.
 * It is built from the window's state on every render (src/lib/nativeMenu.ts turns it
 * into the real menu, and only when something in it changed).
 *
 * There is no Save or Open (projects save themselves) and one window, so there is no
 * Close Window either: closing it would quit.
 */
import type { Language } from './project';

/** Menu items the system provides, with their usual behaviour. */
export type NativeItem =
  | 'About'
  | 'Services'
  | 'Hide'
  | 'HideOthers'
  | 'ShowAll'
  | 'Quit'
  | 'Undo'
  | 'Redo'
  | 'Cut'
  | 'Copy'
  | 'Paste'
  | 'SelectAll'
  | 'Minimize'
  | 'Maximize'
  | 'Fullscreen';

export type MenuEntry =
  | { kind: 'item'; id: string; text: string; accelerator?: string; enabled?: boolean; /** Set: shown with a check mark when true. */ checked?: boolean; run: () => void }
  | { kind: 'submenu'; text: string; enabled?: boolean; items: MenuEntry[] }
  | { kind: 'native'; item: NativeItem }
  | { kind: 'separator' };

export type MenuBar = { text: string; items: MenuEntry[]; /** The Window or Help menu, which macOS treats specially. */ role?: 'window' | 'help' }[];

export type MenuState = {
  appName: string;
  /** What the middle of the window shows. */
  shown: 'blocks' | 'code' | 'settings';
  language: Language;
  projects: { id: string; name: string; language?: Language }[];
  currentId: string | null;
  examples: { id: string; name: string }[];
  virtual: boolean;
  /** Boards on USB: their port, and the name the device picker gives them. */
  ports: { address: string; name: string }[];
  port: string | null;
  /** An upload is going on. */
  busy: boolean;
  power: boolean;
  sound: boolean;
  /** The tabs under the device view, and the open one. None while there is no board to talk to. */
  tabs: { id: string; label: string }[];
  tab: string;
  mode3d: boolean;
  dark: boolean;
  /** The program uses parts that "Assemble it for me" can put on the breadboard. */
  canAssemble: boolean;
  /** Something is on the breadboard. */
  hasCircuit: boolean;
};

export type MenuActions = {
  showSettings: () => void;
  newProject: () => void;
  newFromExample: (id: string) => void;
  cloneProject: () => void;
  openProject: (id: string) => void;
  openAsCpp: () => void;
  rename: () => void;
  deleteProject: () => void;
  showProjectsFolder: () => void;
  show: (view: 'blocks' | 'code') => void;
  zoomBlocks: (step: 1 | -1) => void;
  fitBlocks: () => void;
  fitBoard: () => void;
  set3d: (on: boolean) => void;
  setDark: (on: boolean) => void;
  chooseVirtual: () => void;
  choosePort: (address: string | null) => void;
  lookForBoards: () => void;
  upload: () => void;
  setPower: (on: boolean) => void;
  setSound: (on: boolean) => void;
  showTab: (id: string) => void;
  assemble: () => void;
  clearBoard: () => void;
  arduinoReference: () => void;
};

const sep: MenuEntry = { kind: 'separator' };
const native = (item: NativeItem): MenuEntry => ({ kind: 'native', item });
const item = (id: string, text: string, run: () => void, more: Partial<Extract<MenuEntry, { kind: 'item' }>> = {}): MenuEntry => ({
  kind: 'item',
  id,
  text,
  run,
  ...more,
});

/** A C++ project's name is followed by "C++", as in the project list at the top. */
const projectLabel = (p: { name: string; language?: Language }) => (p.language === 'cpp' ? `${p.name}  C++` : p.name);

export function appMenu(s: MenuState, a: MenuActions): MenuBar {
  const blocks = s.language === 'blocks';
  const inSettings = s.shown === 'settings';
  const byName = [...s.projects].sort((x, y) => x.name.localeCompare(y.name, undefined, { sensitivity: 'base' }));

  return [
    {
      text: s.appName,
      items: [native('About'), sep, item('settings', 'Settings…', a.showSettings, { accelerator: 'CmdOrCtrl+,' }), sep, native('Services'), sep, native('Hide'), native('HideOthers'), native('ShowAll'), sep, native('Quit')],
    },
    {
      // The project switcher's menu, at the top of the window.
      text: 'Project',
      items: [
        item('new', 'New blank project', a.newProject, { accelerator: 'CmdOrCtrl+N' }),
        {
          kind: 'submenu',
          text: 'New from an example',
          items: s.examples.map((ex) => item(`example:${ex.id}`, ex.name, () => a.newFromExample(ex.id))),
        },
        item('clone', 'Clone this project', a.cloneProject),
        ...(blocks ? [item('cpp', 'Clone as C++ project', a.openAsCpp)] : []),
        sep,
        {
          kind: 'submenu',
          text: 'Open project',
          enabled: byName.length > 0,
          items: byName.map((p) => item(`open:${p.id}`, projectLabel(p), () => a.openProject(p.id), { checked: p.id === s.currentId })),
        },
        sep,
        item('rename', 'Rename', a.rename, { enabled: !inSettings }),
        item('delete', 'Delete…', a.deleteProject),
        sep,
        item('folder', 'Show projects folder', a.showProjectsFolder),
      ],
    },
    {
      text: 'Edit',
      items: [native('Undo'), native('Redo'), sep, native('Cut'), native('Copy'), native('Paste'), native('SelectAll')],
    },
    {
      // The ribbon down the left edge, the blocks' zoom buttons and the device view's own controls.
      text: 'View',
      items: [
        ...(blocks ? [item('blocks', 'Blocks', () => a.show('blocks'), { accelerator: 'CmdOrCtrl+1', checked: s.shown === 'blocks' })] : []),
        item('code', blocks ? 'Arduino code' : 'C++ code', () => a.show('code'), { accelerator: blocks ? 'CmdOrCtrl+2' : 'CmdOrCtrl+1', checked: s.shown === 'code' }),
        sep,
        ...(blocks
          ? [
              item('zoom-in', 'Zoom in', () => a.zoomBlocks(1), { accelerator: 'CmdOrCtrl+=', enabled: s.shown === 'blocks' }),
              item('zoom-out', 'Zoom out', () => a.zoomBlocks(-1), { accelerator: 'CmdOrCtrl+-', enabled: s.shown === 'blocks' }),
              item('fit-blocks', 'Fit and center', a.fitBlocks, { accelerator: 'CmdOrCtrl+0', enabled: s.shown === 'blocks' }),
              sep,
            ]
          : []),
        ...(s.virtual
          ? [
              item('3d', 'Board in 3D', () => a.set3d(!s.mode3d), { checked: s.mode3d, enabled: !inSettings }),
              item('fit-board', 'Fit the board in view', a.fitBoard, { enabled: !inSettings }),
              sep,
            ]
          : []),
        item('dark', 'Dark mode', () => a.setDark(!s.dark), { checked: s.dark }),
        sep,
        native('Fullscreen'),
      ],
    },
    {
      // The device panel on the right: the picker at its top, its switches, and its tabs.
      text: 'Device',
      items: [
        item('virtual', 'Virtual Arduino Uno', a.chooseVirtual, { checked: s.virtual }),
        ...(s.ports.length === 0
          ? [item('usb', 'Arduino on USB (not plugged in)', () => a.choosePort(null), { checked: !s.virtual })]
          : s.ports.map((p) => item(`port:${p.address}`, `${p.name} · ${shortPort(p.address)}`, () => a.choosePort(p.address), { checked: !s.virtual && p.address === s.port }))),
        item('rescan', 'Look for boards again', a.lookForBoards),
        sep,
        ...(s.virtual
          ? [
              // Upload's shortcut: there is nothing to upload, so it starts the program again from the top.
              item('restart', 'Run from the start', a.upload, { accelerator: 'CmdOrCtrl+Enter' }),
              item('power', 'Power', () => a.setPower(!s.power), { checked: s.power }),
              item('sound', 'Buzzer sound', () => a.setSound(!s.sound), { checked: s.sound }),
            ]
          : [item('upload', 'Upload program', a.upload, { accelerator: 'CmdOrCtrl+Enter', enabled: !s.busy && !!s.port })]),
        ...(s.virtual
          ? [
              sep,
              item('assemble', 'Assemble it for me', a.assemble, { enabled: s.canAssemble }),
              item('clear', 'Clear all parts', a.clearBoard, { enabled: s.hasCircuit }),
            ]
          : []),
        ...(s.tabs.length > 0
          ? [sep, ...s.tabs.map((t) => item(`tab:${t.id}`, t.label, () => a.showTab(t.id), { checked: !inSettings && t.id === s.tab }))]
          : []),
      ],
    },
    { text: 'Window', role: 'window', items: [native('Minimize'), native('Maximize')] },
    { text: 'Help', role: 'help', items: [item('reference', 'Arduino language reference', a.arduinoReference)] },
  ];
}

/** What changes the menu: everything but the actions, which are looked up when an item is chosen. */
export function menuKey(bar: MenuBar): string {
  return JSON.stringify(bar, (k, v) => (k === 'run' ? undefined : v));
}

/** Every item that does something, by its id. */
export function menuActions(bar: MenuBar): Map<string, () => void> {
  const found = new Map<string, () => void>();
  const walk = (entries: MenuEntry[]) => {
    for (const e of entries) {
      if (e.kind === 'item') found.set(e.id, e.run);
      else if (e.kind === 'submenu') walk(e.items);
    }
  };
  for (const m of bar) walk(m.items);
  return found;
}

/** "/dev/cu.usbmodem14101" → "usbmodem14101"; "COM3" stays "COM3". */
export function shortPort(address: string) {
  return address.replace(/^\/dev\/(cu\.|tty\.?)?/, '');
}
