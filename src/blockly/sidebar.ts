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
export const SIDEBAR_SCALE = 0.7;

/** Height in pixels of the sidebar's toolbar (search, collapse all) above the blocks. */
export const SIDEBAR_TOOLBAR = 40;

/** Space in pixels between the sidebar's left edge and its section names and blocks. */
export const SIDEBAR_PADDING = 16;

/** Space in pixels between the widest block and the scrollbar on the right. */
const RIGHT_GAP = 10;

/** Pixels on screen → sidebar units (the sidebar is drawn at SIDEBAR_SCALE). */
const px = (pixels: number) => pixels / SIDEBAR_SCALE;

// Vertical rhythm, in pixels on screen. A section's name sits closer to its own
// blocks than to the section above, so each group reads as one.
const GAP = {
  /** Above the first section (on top of the flyout's own margin). */
  top: 0,
  /** Between a section's name and its first block. */
  afterHeader: 4,
  /** Between two blocks. */
  betweenBlocks: 12,
  /** After the last block of an open section. */
  afterSection: 16,
  /** After the name of a collapsed section. */
  afterCollapsed: 4,
};

// Buttons in the sidebar (section names, "Create variable…"): padding around
// their text and corner radius, in pixels on screen.
Blockly.FlyoutButton.TEXT_MARGIN_X = px(8);
Blockly.FlyoutButton.TEXT_MARGIN_Y = px(5);
Blockly.FlyoutButton.BORDER_RADIUS = px(6);

/** The arrow before a section's name: a box this many pixels square, then a gap before the name. */
const CHEVRON = { box: 14, gap: 6 };
/** Pixels from the sidebar's padding to where section names start (the search text starts there too). */
export const SIDEBAR_INDENT = CHEVRON.box + CHEVRON.gap;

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
  const contents: Item[] = [{ kind: 'sep', gap: px(GAP.top) }];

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
      text: category.name,
      callbackKey: `sidebar:${category.name}`,
      // The flyout draws an arrow before the name, pointing down when open (see layout_).
      'web-class': open ? 'sidebarHeader sidebarOpen' : 'sidebarHeader',
    });
    if (open) {
      contents.push({ kind: 'sep', gap: px(GAP.afterHeader) });
      items.forEach((it, i) =>
        contents.push(it, { kind: 'sep', gap: px(i < items.length - 1 ? GAP.betweenBlocks : GAP.afterSection) }),
      );
    } else {
      contents.push({ kind: 'sep', gap: px(GAP.afterCollapsed) });
    }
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
 * - keeps SIDEBAR_PADDING pixels clear on the left, with section names lined up with the blocks,
 * - draws no outline: the panels around it draw the borders, so none is doubled,
 * - starts SIDEBAR_TOOLBAR pixels down, leaving the top to the sidebar's toolbar,
 * - can be made wider than its blocks (the user dragged its edge), but never narrower,
 * - can be hidden, giving the workspace the whole width.
 */
export class SidebarFlyout extends Blockly.VerticalFlyout {
  /** Square corners: the sidebar is a plain panel, not a rounded card. */
  override readonly CORNER_RADIUS = 0;
  /** Blockly puts everything at MARGIN + tabWidth_ from the left: make that SIDEBAR_PADDING on screen. */
  override readonly MARGIN: number = px(SIDEBAR_PADDING) - this.tabWidth_;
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

  /** Forget the widest block seen so far, for when blocks are measured afresh (the font arrived). */
  refit() {
    this.contentWidth = 0;
  }

  protected override layout_(contents: Blockly.FlyoutItem[]) {
    super.layout_(contents);
    for (const item of contents) {
      const el = item.getElement();
      if (el instanceof Blockly.FlyoutButton && el.getSvgRoot().classList.contains('sidebarHeader')) this.dressHeader(el);
    }
  }

  /**
   * Turn a flyout button into a section header: an arrow, then the name. Blockly
   * centres a button's text and pads it by TEXT_MARGIN_X; here the button is slid
   * left by that padding so the arrow starts exactly where the blocks do.
   */
  private dressHeader(button: Blockly.FlyoutButton) {
    const group = button.getSvgRoot();
    const margin = Blockly.FlyoutButton.TEXT_MARGIN_X;
    // Blockly lays the same buttons out again when the sidebar is refreshed: always
    // slide them, but draw the arrow only once.
    button.moveBy(-margin, 0);
    if (group.querySelector('.sidebarChevron')) return;
    const open = group.classList.contains('sidebarOpen');
    const text = group.querySelector('text');
    text?.setAttribute('text-anchor', 'start');
    text?.setAttribute('x', String(margin + px(SIDEBAR_INDENT)));
    button.width += px(SIDEBAR_INDENT);
    for (const rect of group.querySelectorAll('rect')) rect.setAttribute('width', String(button.width));
    Blockly.utils.dom.createSvgElement(
      Blockly.utils.Svg.PATH,
      {
        class: 'sidebarChevron',
        d: 'M-2.25 -4.5 L2.25 0 L-2.25 4.5',
        // Drawn in screen pixels around the middle of its box, turned to point down when open.
        transform: `translate(${margin + px(CHEVRON.box / 2)},${button.height / 2}) scale(${1 / SIDEBAR_SCALE}) rotate(${open ? 90 : 0})`,
      },
      group,
    );
    group.setAttribute('aria-expanded', String(open));
  }

  protected override reflowInternal_() {
    super.reflowInternal_();
    // Blockly leaves half a MARGIN right of the widest block; make it RIGHT_GAP, and
    // a whole number of pixels so the border lines around the sidebar stay crisp.
    const fit = Math.ceil(this.width_ - (this.MARGIN / 2) * SIDEBAR_SCALE + RIGHT_GAP);
    // Never narrower than the widest block shown so far, so blocks are never cut
    // off or slid under the scrollbar. (Remembering the widest means the sidebar
    // doesn't jump narrower when a section is collapsed or a search narrows it.)
    this.contentWidth = Math.max(this.contentWidth, fit);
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
