import * as Blockly from 'blockly/core';
import { toolbox } from './toolbox';

/**
 * The block sidebar: a list of the toolbox's categories, each with a dot in the
 * colour of its blocks. Picking one opens its blocks in a panel over the canvas
 * (a Blockly flyout), which closes again once a block is dragged out or the
 * canvas is clicked. Typing in the search box above the list shows the matching
 * blocks from every category in the same panel.
 */

type Item = { kind: string; [key: string]: unknown };
type Category = { name: string; contents?: Item[]; custom?: string };

const categories = toolbox.contents.filter((c): c is typeof c & Category => c.kind === 'category') as Category[];

/** Width in pixels of the category list. */
export const SIDEBAR_WIDTH = 184;

/** Blocks in the panel are drawn at this size, smaller than the canvas (which starts at 0.8) and unaffected by its zoom. */
export const SIDEBAR_SCALE = 0.7;

/** Height in pixels of the search row above the categories. */
export const SIDEBAR_TOOLBAR = 40;

/** Space in pixels between the panel's left edge and its blocks. */
export const SIDEBAR_PADDING = 16;

/** Space in pixels between two blocks in the panel. */
const BLOCK_GAP = 12;

// Buttons in the panel ("Create variable…"): padding around their text and
// corner radius, in pixels on screen.
const BUTTON = { marginX: 8, marginY: 5, radius: 6 };

/** Pixels on screen → the panel's own units. */
const units = (pixels: number) => pixels / SIDEBAR_SCALE;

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

/**
 * What the panel shows for a search: the matching blocks, under the name of the
 * category each is from. A category whose name matches shows all its blocks.
 */
export function searchResults(workspace: Blockly.WorkspaceSvg, query: string): Blockly.utils.toolbox.FlyoutDefinition {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const contents: Item[] = [];

  for (const category of categories) {
    const all: Item[] =
      category.custom === 'VARIABLE'
        ? (Blockly.Variables.flyoutCategory(workspace) as unknown as Item[])
        : (category.contents ?? []);
    const items = matches(category.name.toLowerCase(), words)
      ? all
      : all.filter((it) => it.kind === 'block' && matches(textOf(it), words));
    if (items.length === 0) continue;
    // A little more room above a category's name than between its blocks.
    if (contents.length) contents.push({ kind: 'sep', gap: units(BLOCK_GAP + 8) });
    contents.push({ kind: 'label', text: category.name, 'web-class': 'sidebarLabel' }, { kind: 'sep', gap: units(6) }, ...items);
  }

  if (contents.length === 0) contents.push({ kind: 'label', text: 'No blocks match', 'web-class': 'sidebarLabel' });
  return contents as unknown as Blockly.utils.toolbox.FlyoutDefinition;
}

/**
 * A category in the list: a dot in the category's colour, then its name. Blockly
 * would give the row a thick coloured edge and fill it with the colour when it
 * is picked; here the colour is handed to the stylesheet instead (index.css).
 */
class SidebarCategory extends Blockly.ToolboxCategory {
  protected override addColourBorder_(colour: string) {
    this.rowDiv_?.style.setProperty('--category', colour || 'currentColor');
  }

  override setSelected(isSelected: boolean) {
    if (!this.rowDiv_ || !this.htmlDiv_) return;
    this.rowDiv_.classList.toggle('blocklyToolboxSelected', isSelected);
    Blockly.utils.aria.setState(this.htmlDiv_, Blockly.utils.aria.State.SELECTED, isSelected);
  }
}
Blockly.registry.register(Blockly.registry.Type.TOOLBOX_ITEM, Blockly.ToolboxCategory.registrationName, SidebarCategory, true);

/** The category list. Its top is left free for the search row (BlocklyEditor.tsx). */
export class SidebarToolbox extends Blockly.Toolbox {
  protected override createContainer_() {
    const container = super.createContainer_();
    container.style.width = `${SIDEBAR_WIDTH}px`;
    container.style.paddingTop = `${SIDEBAR_TOOLBAR + 8}px`;
    return container;
  }

  /**
   * Blockly closes the panel by un-picking the category. Search results are
   * shown with no category picked, so close the panel for them here.
   */
  override autoHide(onlyClosePopups: boolean) {
    super.autoHide(onlyClosePopups);
    const panel = this.getFlyout();
    if (!onlyClosePopups && !this.getSelectedItem() && panel?.autoClose) panel.hide();
  }
}

/**
 * The panel of blocks. Compared with Blockly's vertical flyout it draws blocks
 * at its own small scale, whatever the canvas zoom, keeps SIDEBAR_PADDING pixels
 * clear on the left, has square corners, and says when it closes.
 */
export class SidebarFlyout extends Blockly.VerticalFlyout {
  override readonly CORNER_RADIUS = 0;
  /** Blockly puts everything at MARGIN + tabWidth_ from the left: SIDEBAR_PADDING on screen. */
  override MARGIN: number = units(SIDEBAR_PADDING) - this.tabWidth_;
  override GAP_Y: number = units(BLOCK_GAP);
  /** Called when the panel closes, whoever closed it. */
  onHidden: (() => void) | null = null;
  /** Blockly hides the panel for a moment each time it fills it: that is not closing. */
  private filling = false;

  override getFlyoutScale() {
    return SIDEBAR_SCALE;
  }

  override show(contents: Blockly.utils.toolbox.FlyoutDefinition | string) {
    Blockly.FlyoutButton.TEXT_MARGIN_X = units(BUTTON.marginX);
    Blockly.FlyoutButton.TEXT_MARGIN_Y = units(BUTTON.marginY);
    Blockly.FlyoutButton.BORDER_RADIUS = units(BUTTON.radius);
    // The stylesheet sizes the text of labels and buttons from this (see index.css).
    this.svgGroup_?.style.setProperty('--sidebar-scale', String(SIDEBAR_SCALE));
    this.filling = true;
    try {
      super.show(contents);
    } finally {
      this.filling = false;
    }
  }

  override hide() {
    const open = this.isVisible();
    super.hide();
    if (open && !this.filling) this.onHidden?.();
  }
}
