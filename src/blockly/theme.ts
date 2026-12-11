import * as Blockly from 'blockly/core';

const base = {
  fontStyle: { family: '"Geist Variable", "Geist", ui-sans-serif, system-ui, sans-serif', weight: '500', size: 11 },
  startHats: true,
};

export const lightTheme = Blockly.Theme.defineTheme('diagrammatic-light', {
  name: 'diagrammatic-light',
  base: Blockly.Themes.Classic,
  ...base,
  componentStyles: {
    workspaceBackgroundColour: '#fafafa',
    toolboxBackgroundColour: '#ffffff',
    toolboxForegroundColour: '#737373',
    flyoutBackgroundColour: '#f5f5f5',
    flyoutForegroundColour: '#171717',
    flyoutOpacity: 1,
    scrollbarColour: '#d4d4d4',
    insertionMarkerColour: '#171717',
    insertionMarkerOpacity: 0.2,
    cursorColour: '#171717',
  },
});

export const darkTheme = Blockly.Theme.defineTheme('diagrammatic-dark', {
  name: 'diagrammatic-dark',
  base: Blockly.Themes.Classic,
  ...base,
  componentStyles: {
    workspaceBackgroundColour: '#0a0a0a',
    toolboxBackgroundColour: '#0a0a0a',
    toolboxForegroundColour: '#a3a3a3',
    flyoutBackgroundColour: '#171717',
    flyoutForegroundColour: '#fafafa',
    flyoutOpacity: 1,
    scrollbarColour: '#404040',
    insertionMarkerColour: '#ffffff',
    insertionMarkerOpacity: 0.25,
    cursorColour: '#ffffff',
  },
});

/**
 * Toolbox rows without Blockly's coloured tab and coloured selection. The
 * category colour is handed to CSS (--cat-colour), which draws a small dot.
 */
class QuietCategory extends Blockly.ToolboxCategory {
  protected override addColourBorder_(colour: string) {
    this.rowDiv_?.style.setProperty('--cat-colour', colour);
  }

  override setSelected(isSelected: boolean) {
    super.setSelected(isSelected);
    if (this.rowDiv_) this.rowDiv_.style.backgroundColor = '';
  }
}

Blockly.registry.register(
  Blockly.registry.Type.TOOLBOX_ITEM,
  Blockly.ToolboxCategory.registrationName,
  QuietCategory,
  true,
);
