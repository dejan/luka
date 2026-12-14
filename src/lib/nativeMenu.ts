import { useEffect, useRef } from 'react';
import { type MenuBar, type MenuEntry, menuActions, menuKey } from './appMenu';

/**
 * Puts the app's own menu in the macOS menu bar, in place of the one Tauri makes up.
 * It is made again whenever what it shows changes; choosing an item runs the action
 * of the latest render. Other systems keep the window without a menu bar.
 */
export function useNativeMenu(bar: MenuBar, enabled: boolean) {
  const actions = useRef(menuActions(bar));
  actions.current = menuActions(bar);
  const key = menuKey(bar);
  const latest = useRef(bar);
  latest.current = bar;

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    // A burst of changes (a project opening) makes one menu, not one each.
    const id = setTimeout(() => {
      void build(latest.current, (itemId) => actions.current.get(itemId)?.()).then(
        (menu) => {
          if (cancelled) return;
          void menu.setAsAppMenu().then((previous) => void previous?.close().catch(() => {}));
        },
        (e) => console.error('Could not make the menu bar', e),
      );
    }, 50);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [key, enabled]);
}

async function build(bar: MenuBar, choose: (id: string) => void) {
  const { Menu, Submenu } = await import('@tauri-apps/api/menu');
  // Options, not objects: Tauri makes every item in one go.
  const options = (e: MenuEntry): object => {
    switch (e.kind) {
      case 'separator':
        return { item: 'Separator' };
      case 'native':
        return { item: e.item === 'About' ? { About: null } : e.item };
      case 'submenu':
        return { text: e.text, enabled: e.enabled ?? true, items: e.items.map(options) };
      case 'item':
        return {
          id: e.id,
          text: e.text,
          enabled: e.enabled ?? true,
          accelerator: e.accelerator,
          ...(e.checked === undefined ? {} : { checked: e.checked }),
          action: () => choose(e.id),
        };
    }
  };
  const menus = await Promise.all(
    bar.map(async (m) => {
      // The options are built above, in the shapes Tauri takes.
      const sub = await Submenu.new({ text: m.text, items: m.items.map(options) as never });
      // The Window menu gets the list of windows; the Help menu gets the system's search field.
      if (m.role === 'window') await sub.setAsWindowsMenuForNSApp();
      if (m.role === 'help') await sub.setAsHelpMenuForNSApp();
      return sub;
    }),
  );
  return Menu.new({ items: menus });
}
