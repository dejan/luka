import * as Blockly from 'blockly/core';

const base = {
  fontStyle: { family: '"Nunito Variable", "Nunito", ui-rounded, system-ui, sans-serif', weight: '700', size: 12 },
  startHats: true,
};

export const lightTheme = Blockly.Theme.defineTheme('diagrammatic-light', {
  name: 'diagrammatic-light',
  base: Blockly.Themes.Classic,
  ...base,
  componentStyles: {
    workspaceBackgroundColour: '#f8fafc',
    toolboxBackgroundColour: '#ffffff',
    toolboxForegroundColour: '#0f172a',
    flyoutBackgroundColour: '#f1f5f9',
    flyoutForegroundColour: '#0f172a',
    flyoutOpacity: 0.97,
    scrollbarColour: '#cbd5e1',
    insertionMarkerColour: '#0f172a',
    insertionMarkerOpacity: 0.25,
    cursorColour: '#0f172a',
  },
});

export const darkTheme = Blockly.Theme.defineTheme('diagrammatic-dark', {
  name: 'diagrammatic-dark',
  base: Blockly.Themes.Classic,
  ...base,
  componentStyles: {
    workspaceBackgroundColour: '#0b1120',
    toolboxBackgroundColour: '#111827',
    toolboxForegroundColour: '#f1f5f9',
    flyoutBackgroundColour: '#1e293b',
    flyoutForegroundColour: '#f1f5f9',
    flyoutOpacity: 0.97,
    scrollbarColour: '#334155',
    insertionMarkerColour: '#ffffff',
    insertionMarkerOpacity: 0.3,
    cursorColour: '#ffffff',
  },
});
