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

/** Height in pixels of the sidebar's toolbar (search, collapse all) above the blocks. */
export const SIDEBAR_TOOLBAR = 40;

/** Space above the first section, in sidebar units. */
const TOP_GAP = 6;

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
  const contents: Item[] = [{ kind: 'sep', gap: TOP_GAP }];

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

/** Names of every sidebar section, for "collapse all". */
export const sectionNames = categories.map((c) => c.name);

/**
 * The flyout that draws the sidebar. Compared with Blockly's vertical flyout it
 * - draws blocks at a fixed small scale, whatever the workspace zoom,
 * - starts SIDEBAR_TOOLBAR pixels down, leaving the top to the sidebar's toolbar,
 * - can be made wider than its blocks (the user dragged its edge), but never narrower,
 * - can be hidden, giving the workspace the whole width.
 */
export class SidebarFlyout extends Blockly.VerticalFlyout {
  /** Square corners: the sidebar is a plain panel, not a rounded card. */
  override readonly CORNER_RADIUS = 0;
  private fixedWidth: number | null = null;
  private contentWidth = 0;
  private hidden = false;
  /** Called with the on-screen width whenever it changes (0 while hidden). */
  onWidthChange: ((width: number) => void) | null = null;
  private reportedWidth = -1;

  override getFlyoutScale() {
    return SIDEBAR_SCALE;
  }

  override getWidth() {
    return this.hidden ? 0 : super.getWidth();
  }

  /** Width in pixels, or null to fit the widest block. Never narrower than the blocks. */
  setFixedWidth(width: number | null) {
    this.fixedWidth = width;
    this.reflow();
    this.targetWorkspace.resize();
  }

  setHidden(hidden: boolean) {
    if (hidden === this.hidden) return;
    this.hidden = hidden;
    this.setContainerVisible(!hidden);
    this.targetWorkspace.resize();
    this.report();
  }

  protected override reflowInternal_() {
    super.reflowInternal_();
    // Never narrower than the widest block shown so far, so blocks are never cut
    // off or slid under the scrollbar. (Remembering the widest means the sidebar
    // doesn't jump narrower when a section is collapsed or a search narrows it.)
    this.contentWidth = Math.max(this.contentWidth, this.width_);
    const width = Math.max(this.fixedWidth ?? 0, this.contentWidth);
    if (this.width_ !== width) {
      this.width_ = width;
      this.position();
      this.targetWorkspace.resizeContents();
      this.targetWorkspace.recordDragTargets();
    }
    this.report();
  }

  override getY() {
    return SIDEBAR_TOOLBAR;
  }

  override position() {
    if (!this.isVisible() || !this.targetWorkspace.isVisible()) return;
    super.position();
    // Below the toolbar: shorter by its height, so the last blocks can still be scrolled to.
    const height = Math.max(this.targetWorkspace.getMetricsManager().getViewMetrics().height - SIDEBAR_TOOLBAR, 0);
    this.height_ = height;
    (this as unknown as { setBackgroundPath(w: number, h: number): void }).setBackgroundPath(
      this.width_ - this.CORNER_RADIUS,
      height - 2 * this.CORNER_RADIUS,
    );
    this.positionAt_(this.width_, height, this.getX(), this.getY());
    this.report();
  }

  private report() {
    const width = this.getWidth();
    if (width !== this.reportedWidth) {
      this.reportedWidth = width;
      this.onWidthChange?.(width);
    }
  }
}
