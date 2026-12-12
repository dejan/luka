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
 * Blocks in the sidebar are drawn at this size, smaller than the workspace
 * (which starts at 0.8) and unaffected by zooming the workspace. Dragging the
 * sidebar narrower than its blocks shrinks them, down to SIDEBAR_MIN_SCALE.
 */
export const SIDEBAR_SCALE = 0.7;
export const SIDEBAR_MIN_SCALE = 0.5;

/** Height in pixels of the sidebar's toolbar (search, collapse all) above the blocks. */
export const SIDEBAR_TOOLBAR = 40;

/** Space in pixels between the sidebar's left edge and its section names and blocks. */
export const SIDEBAR_PADDING = 16;

/** Space in pixels between the widest block and the scrollbar on the right. */
const RIGHT_GAP = 10;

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
const BUTTON = { marginX: 8, marginY: 5, radius: 6 };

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
  const contents: Item[] = [{ kind: 'sep', gap: GAP.top }];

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
      contents.push({ kind: 'sep', gap: GAP.afterHeader });
      items.forEach((it, i) =>
        contents.push(it, { kind: 'sep', gap: i < items.length - 1 ? GAP.betweenBlocks : GAP.afterSection }),
      );
    } else {
      contents.push({ kind: 'sep', gap: GAP.afterCollapsed });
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
 * - draws blocks at its own small scale, whatever the workspace zoom,
 * - keeps SIDEBAR_PADDING pixels clear on the left, with section names lined up with the blocks,
 * - draws no outline: the panels around it draw the borders, so none is doubled,
 * - starts SIDEBAR_TOOLBAR pixels down, leaving the top to the sidebar's toolbar,
 * - can be made wider than its blocks (the user dragged its edge), leaving room to spare,
 * - can be made narrower: the blocks then shrink to fit, while the padding and the
 *   section names keep their size,
 * - can be hidden, giving the workspace the whole width.
 */
export class SidebarFlyout extends Blockly.VerticalFlyout {
  /** Square corners: the sidebar is a plain panel, not a rounded card. */
  override readonly CORNER_RADIUS = 0;
  /** Blockly puts everything at MARGIN + tabWidth_ from the left: SIDEBAR_PADDING on screen, see resize(). */
  override MARGIN: number = SIDEBAR_PADDING / SIDEBAR_SCALE - this.tabWidth_;
  /** How small the blocks are drawn right now. */
  private scale = SIDEBAR_SCALE;
  /** The scale the buttons and gaps were created at (they are resized, not recreated, when it changes). */
  private drawnAt = SIDEBAR_SCALE;
  private fixedWidth: number | null = null;
  /** Width of the widest block shown so far, in sidebar units (so, whatever the scale). */
  private widestBlock = 0;
  /** What each button and gap measures on screen, in pixels. */
  private readonly buttonSizes = new WeakMap<Blockly.FlyoutButton, { width: number; height: number }>();
  private readonly gapSizes = new WeakMap<Blockly.FlyoutSeparator, number>();
  private hidden = false;
  /** Called with the on-screen width whenever it changes (0 while hidden). */
  onWidthChange: ((width: number) => void) | null = null;
  private reportedWidth = -1;

  /** Pixels on screen → sidebar units. */
  private px(pixels: number) {
    return pixels / this.scale;
  }

  override getFlyoutScale() {
    return this.scale;
  }

  override getWidth() {
    return this.hidden ? 0 : super.getWidth();
  }

  /**
   * Width in pixels, or null to fit the blocks at their usual size. A width too
   * narrow for the blocks shrinks them (down to SIDEBAR_MIN_SCALE) so they still fit.
   */
  setFixedWidth(width: number | null) {
    this.fixedWidth = width;
    if (this.rescale()) this.resize();
    else this.reflow();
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
    this.widestBlock = 0;
  }

  /** Everything in the sidebar besides the widest block: padding, the gap before the scrollbar, the scrollbar. */
  private get chrome() {
    return SIDEBAR_PADDING + RIGHT_GAP + Blockly.Scrollbar.scrollbarThickness;
  }

  /** Pick the scale for the current width. Returns whether it changed (see resize()). */
  private rescale(): boolean {
    let scale = SIDEBAR_SCALE;
    if (this.fixedWidth !== null && this.widestBlock > 0) {
      // Rounded down, so the blocks never come out a pixel wider than asked for.
      const fits = Math.floor(((this.fixedWidth - this.chrome) / this.widestBlock) * 1000) / 1000;
      scale = Math.min(Math.max(fits, SIDEBAR_MIN_SCALE), SIDEBAR_SCALE);
    }
    if (Math.abs(scale - this.scale) < 1e-4) return false;
    this.scale = scale;
    return true;
  }

  /**
   * After the scale changed: only the blocks should look different. The padding,
   * the gaps and the buttons (section names, "Create variable…") keep their size
   * on screen, so in sidebar units they are resized to cancel the new scale out.
   * This is cheap enough to do on every step of a drag; nothing is created anew.
   */
  private resize() {
    const scrolled = -this.workspace_.scrollY;
    const height = this.workspace_.getMetricsManager().getScrollMetrics().height;

    this.MARGIN = this.px(SIDEBAR_PADDING) - this.tabWidth_;
    for (const item of this.getContents()) {
      const el = item.getElement();
      if (el instanceof Blockly.FlyoutButton) {
        const size = this.buttonSizes.get(el);
        if (!size) continue;
        el.width = this.px(size.width);
        el.height = this.px(size.height);
        el.getSvgRoot().querySelector('.sidebarFixed')?.setAttribute('transform', `scale(${this.drawnAt / this.scale})`);
      } else if (el instanceof Blockly.FlyoutSeparator) {
        const gap = this.gapSizes.get(el);
        // Blockly keeps a separator's size private and has no setter for it.
        if (gap !== undefined) (el as unknown as { gap: number }).gap = this.px(gap);
      }
    }
    this.reflow();

    // Keep the same part of the list in view.
    const now = this.workspace_.getMetricsManager().getScrollMetrics().height;
    if (scrolled > 0 && height > 0) this.workspace_.scrollbar?.setY((scrolled * now) / height);
  }

  override show(contents: Blockly.utils.toolbox.FlyoutDefinition | string) {
    // Sizes that are fixed on screen, in sidebar units at the current scale.
    this.drawnAt = this.scale;
    this.MARGIN = this.px(SIDEBAR_PADDING) - this.tabWidth_;
    Blockly.FlyoutButton.TEXT_MARGIN_X = this.px(BUTTON.marginX);
    Blockly.FlyoutButton.TEXT_MARGIN_Y = this.px(BUTTON.marginY);
    Blockly.FlyoutButton.BORDER_RADIUS = this.px(BUTTON.radius);
    // The stylesheet sizes the text of section names and buttons from this (see index.css).
    this.svgGroup_?.style.setProperty('--sidebar-scale', String(this.scale));

    super.show(this.inUnits(contents));

    for (const item of this.getContents()) {
      const el = item.getElement();
      if (el instanceof Blockly.FlyoutSeparator) this.gapSizes.set(el, el.getBoundingRectangle().getHeight() * this.scale);
    }
    // The first time round, the widest block isn't known until the blocks are
    // drawn. If they turn out too wide for the width asked for, shrink them.
    if (this.rescale()) this.resize();
  }

  /** buildSidebar() gives separator gaps in pixels on screen: convert them to sidebar units. */
  private inUnits(def: Blockly.utils.toolbox.FlyoutDefinition | string): Blockly.utils.toolbox.FlyoutDefinition | string {
    type Entry = { kind?: string; gap?: unknown };
    const convert = (items: Entry[]) =>
      items.map((it) => (it.kind === 'sep' && typeof it.gap === 'number' ? { ...it, gap: Math.round(this.px(it.gap)) } : it));
    if (Array.isArray(def)) return convert(def as Entry[]) as Blockly.utils.toolbox.FlyoutDefinition;
    const contents = (def as { contents?: unknown }).contents;
    if (!Array.isArray(contents)) return def;
    return { ...(def as object), contents: convert(contents) } as unknown as Blockly.utils.toolbox.FlyoutDefinition;
  }

  protected override layout_(contents: Blockly.FlyoutItem[]) {
    super.layout_(contents);
    for (const item of contents) {
      const el = item.getElement();
      if (el instanceof Blockly.FlyoutButton) this.dressButton(el);
    }
  }

  /**
   * Prepare a button. Its parts go in one group, so resize() can keep them the
   * same size on screen. A section header also gets an arrow before its name,
   * and is slid left so the arrow starts exactly where the blocks do (Blockly
   * centres a button's text and pads it by TEXT_MARGIN_X).
   */
  private dressButton(button: Blockly.FlyoutButton) {
    const group = button.getSvgRoot();
    const header = group.classList.contains('sidebarHeader');
    // Blockly lays the same buttons out again when the sidebar is refreshed:
    // always slide a header, but dress a button only once.
    if (header) button.moveBy(-this.px(BUTTON.marginX), 0);
    if (this.buttonSizes.has(button)) return;

    const fixed = Blockly.utils.dom.createSvgElement(Blockly.utils.Svg.G, { class: 'sidebarFixed' });
    fixed.append(...group.children);
    group.append(fixed);

    if (header) {
      const margin = this.px(BUTTON.marginX);
      const open = group.classList.contains('sidebarOpen');
      const text = fixed.querySelector('text');
      text?.setAttribute('text-anchor', 'start');
      text?.setAttribute('x', String(margin + this.px(SIDEBAR_INDENT)));
      button.width += this.px(SIDEBAR_INDENT);
      for (const rect of fixed.querySelectorAll('rect')) rect.setAttribute('width', String(button.width));
      Blockly.utils.dom.createSvgElement(
        Blockly.utils.Svg.PATH,
        {
          class: 'sidebarChevron',
          d: 'M-2.25 -4.5 L2.25 0 L-2.25 4.5',
          // Drawn in screen pixels around the middle of its box, turned to point down when open.
          transform: `translate(${margin + this.px(CHEVRON.box / 2)},${button.height / 2}) scale(${this.px(1)}) rotate(${open ? 90 : 0})`,
        },
        fixed,
      );
      group.setAttribute('aria-expanded', String(open));
    }
    this.buttonSizes.set(button, { width: button.width * this.scale, height: button.height * this.scale });
  }

  protected override reflowInternal_() {
    super.reflowInternal_();
    let blocks = 0; // sidebar units
    let buttons = 0; // pixels: their text is the same size on screen at any scale
    for (const item of this.getContents()) {
      const el = item.getElement();
      const width = el.getBoundingRectangle().getWidth();
      if (el instanceof Blockly.FlyoutButton) buttons = Math.max(buttons, width * this.scale);
      else blocks = Math.max(blocks, width);
    }
    // Remember the widest block, so the sidebar doesn't jump narrower (or its
    // blocks jump bigger) when a section is collapsed or a search narrows it.
    this.widestBlock = Math.max(this.widestBlock, blocks);
    // Wide enough that no block is cut off or slid under the scrollbar, and a
    // whole number of pixels so the border lines around the sidebar stay crisp.
    const fit = Math.ceil(Math.max(this.widestBlock * this.scale, buttons) + this.chrome);
    const width = Math.max(this.fixedWidth ?? 0, fit);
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
