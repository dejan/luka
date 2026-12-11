import * as Blockly from 'blockly/core';
import { toolbox } from './toolbox';

/**
 * The block sidebar: every category from the toolbox as a collapsible section
 * with its blocks listed inline, filtered by a search query. It is drawn by
 * Blockly as an always-open flyout, rebuilt whenever the query, the collapsed
 * sections or the variables change.
 */

type Item = { kind: string; [key: string]: unknown };
type Category = { name: string; contents?: Item[]; custom?: string };

const categories = toolbox.contents.filter((c): c is typeof c & Category => c.kind === 'category') as Category[];

/**
 * Blocks in the sidebar are drawn at this fixed size, smaller than the
 * workspace (which starts at 0.8) and unaffected by zooming the workspace.
 */
export const SIDEBAR_SCALE = 0.6;

/** Top padding, in sidebar units, that leaves 42px for the search box drawn over the flyout. */
export const SEARCH_GAP = Math.round(42 / SIDEBAR_SCALE);

const COLLAPSED_KEY = 'diagrammatic.sidebar.collapsed';

export function loadCollapsed(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]'));
  } catch {
    return new Set();
  }
}

export function saveCollapsed(collapsed: Set<string>) {
  localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsed]));
}

// What each toolbox block says, plus its tooltip, so "delay" or "potentiometer"
// find blocks whose label doesn't use that word. Built once, off-screen.
let searchText: Map<Item, string> | null = null;
function textOf(item: Item): string {
  if (!searchText) {
    searchText = new Map();
    const scratch = new Blockly.Workspace();
    for (const category of categories) {
      for (const it of category.contents ?? []) {
        if (it.kind !== 'block') continue;
        try {
          const block = Blockly.serialization.blocks.append(it as unknown as Blockly.serialization.blocks.State, scratch);
          const tooltip = block.getTooltip();
          searchText.set(it, `${block.toString()} ${typeof tooltip === 'string' ? tooltip : ''} ${it.type}`.toLowerCase());
        } catch {
          searchText.set(it, String(it.type).toLowerCase());
        }
      }
    }
    scratch.dispose();
  }
  return searchText.get(item) ?? '';
}

function matches(text: string, words: string[]) {
  return words.every((w) => text.includes(w));
}

export function buildSidebar(
  workspace: Blockly.WorkspaceSvg,
  query: string,
  collapsed: Set<string>,
): Blockly.utils.toolbox.ToolboxDefinition {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const searching = words.length > 0;
  const contents: Item[] = [{ kind: 'sep', gap: SEARCH_GAP }];

  for (const category of categories) {
    let items: Item[] =
      category.custom === 'VARIABLE'
        ? (Blockly.Variables.flyoutCategory(workspace) as unknown as Item[])
        : (category.contents ?? []);

    if (searching) {
      const nameHit = matches(category.name.toLowerCase(), words);
      items = nameHit ? items : items.filter((it) => it.kind === 'block' && matches(textOf(it), words));
      if (items.length === 0) continue;
    }

    const open = searching || !collapsed.has(category.name);
    contents.push({
      kind: 'button',
      text: `${open ? '▾' : '▸'}  ${category.name}`,
      callbackKey: `sidebar:${category.name}`,
      'web-class': 'sidebarHeader',
    });
    if (open) {
      contents.push({ kind: 'sep', gap: 14 });
      for (const it of items) contents.push(it, { kind: 'sep', gap: 14 });
    }
    contents.push({ kind: 'sep', gap: open ? 16 : 4 });
  }

  if (contents.length === 1) contents.push({ kind: 'label', text: 'No blocks match', 'web-class': 'sidebarEmpty' });
  return { kind: 'flyoutToolbox', contents } as unknown as Blockly.utils.toolbox.ToolboxDefinition;
}

/** Calls `toggle(name)` when a section header is clicked. */
export function registerSectionHeaders(workspace: Blockly.WorkspaceSvg, toggle: (name: string) => void) {
  for (const category of categories) {
    workspace.registerButtonCallback(`sidebar:${category.name}`, () => toggle(category.name));
  }
}
