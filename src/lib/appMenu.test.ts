import { describe, expect, mock, test } from 'bun:test';
import { appMenu, type MenuActions, type MenuEntry, menuActions, menuKey, type MenuState } from './appMenu';

const state: MenuState = {
  appName: 'Diagrammatic',
  shown: 'blocks',
  language: 'blocks',
  projects: [
    { id: 'b', name: 'traffic light', language: 'blocks' },
    { id: 'a', name: 'Blink', language: 'cpp' },
  ],
  currentId: 'b',
  examples: [{ id: 'blink', name: 'Blink' }],
  virtual: true,
  ports: [],
  port: null,
  busy: false,
  power: true,
  sound: true,
  tabs: [
    { id: 'parts', label: 'Parts' },
    { id: 'board', label: 'Board' },
    { id: 'serial', label: 'Serial' },
  ],
  tab: 'parts',
  mode3d: false,
  dark: false,
  canAssemble: true,
  hasCircuit: false,
};

const actions = () => new Proxy({}, { get: (t: Record<string, unknown>, k: string) => (t[k] ??= mock(() => {})) }) as MenuActions;

/** Each menu's items as their text, '-' for a line. */
function texts(entries: MenuEntry[]): string[] {
  return entries.map((e) => (e.kind === 'separator' ? '-' : e.kind === 'native' ? `[${e.item}]` : e.text));
}
const menu = (bar: ReturnType<typeof appMenu>, name: string) => bar.find((m) => m.text === name)!.items;

describe('the menu bar', () => {
  test('has the app’s menus, and no File menu: projects save themselves', () => {
    const bar = appMenu(state, actions());
    expect(bar.map((m) => m.text)).toEqual(['Diagrammatic', 'Project', 'Edit', 'View', 'Device', 'Window', 'Help']);
    expect(JSON.stringify(bar)).not.toContain('CloseWindow');
  });

  test('the Project menu is the project switcher’s', () => {
    const items = menu(appMenu(state, actions()), 'Project');
    expect(texts(items)).toEqual([
      'New blank project',
      'New from an example',
      'Clone this project',
      'Clone as C++ project',
      '-',
      'Open project',
      '-',
      'Rename',
      'Delete…',
      '-',
      'Show projects folder',
    ]);
    const open = items.find((e) => e.kind === 'submenu' && e.text === 'Open project') as Extract<MenuEntry, { kind: 'submenu' }>;
    // By name, the open one checked, a C++ project marked.
    expect(open.items.map((e) => e.kind === 'item' && [e.text, e.checked])).toEqual([
      ['Blink  C++', false],
      ['traffic light', true],
    ]);
  });

  test('a C++ project has no blocks, nor Clone as C++ project', () => {
    const bar = appMenu({ ...state, language: 'cpp', shown: 'code' }, actions());
    expect(texts(menu(bar, 'Project'))).not.toContain('Clone as C++ project');
    const view = texts(menu(bar, 'View'));
    expect(view).not.toContain('Blocks');
    expect(view).not.toContain('Zoom in');
    expect(view[0]).toBe('C++ code');
  });

  test('the virtual Arduino has its switches; a real one has Upload', () => {
    const virtual = texts(menu(appMenu(state, actions()), 'Device'));
    expect(virtual).toContain('Power');
    expect(virtual).toContain('Assemble it for me');
    expect(virtual).not.toContain('Upload program');

    const usb = appMenu(
      { ...state, virtual: false, ports: [{ address: '/dev/cu.usbmodem1', name: 'Arduino Uno' }], port: '/dev/cu.usbmodem1' },
      actions(),
    );
    const device = menu(usb, 'Device');
    expect(texts(device)).toContain('Arduino Uno · usbmodem1');
    expect(texts(device)).toContain('Upload program');
    expect(texts(device)).not.toContain('Power');
    expect(texts(menu(usb, 'View'))).not.toContain('Board in 3D');
  });

  test('choosing an item runs its action', () => {
    const a = actions();
    const run = menuActions(appMenu(state, a));
    run.get('new')!();
    run.get('open:a')!();
    run.get('tab:serial')!();
    expect(a.newProject).toHaveBeenCalled();
    expect(a.openProject).toHaveBeenCalledWith('a');
    expect(a.showTab).toHaveBeenCalledWith('serial');
  });

  test('the menu is made again only when what it shows changes', () => {
    expect(menuKey(appMenu(state, actions()))).toBe(menuKey(appMenu(state, actions())));
    expect(menuKey(appMenu({ ...state, power: false }, actions()))).not.toBe(menuKey(appMenu(state, actions())));
  });
});
