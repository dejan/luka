import * as Blockly from 'blockly/core';

const base = {
  fontStyle: { family: '"Geist Variable", "Geist", ui-sans-serif, system-ui, sans-serif', weight: '500', size: 11 },
  startHats: true,
};

/**
 * Blockly sets these as inline styles, so CSS variables work: the canvas and
 * sidebar follow the colour scheme (index.css) without rebuilding the theme.
 */
const surfaces = {
  workspaceBackgroundColour: 'var(--canvas)',
  toolboxBackgroundColour: 'var(--background)',
  toolboxForegroundColour: 'var(--muted-foreground)',
  flyoutBackgroundColour: 'var(--background)',
  flyoutForegroundColour: 'var(--foreground)',
  flyoutOpacity: 1,
  scrollbarColour: 'var(--input)',
};

export const lightTheme = Blockly.Theme.defineTheme('diagrammatic-light', {
  name: 'diagrammatic-light',
  base: Blockly.Themes.Classic,
  ...base,
  componentStyles: {
    ...surfaces,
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
    ...surfaces,
    insertionMarkerColour: '#ffffff',
    insertionMarkerOpacity: 0.25,
    cursorColour: '#ffffff',
  },
});
