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
    flyoutBackgroundColour: '#ffffff',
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
    flyoutBackgroundColour: '#0f0f0f',
    flyoutForegroundColour: '#fafafa',
    flyoutOpacity: 1,
    scrollbarColour: '#404040',
    insertionMarkerColour: '#ffffff',
    insertionMarkerOpacity: 0.25,
    cursorColour: '#ffffff',
  },
});
