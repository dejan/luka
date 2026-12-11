/**
 * Colour schemes, the same set as omniradio. "System" is the app's own neutral
 * look, light or dark to match the computer; the others are fixed palettes.
 * The palettes live in index.css (data-theme on <html>); this lists them for
 * the picker and the pre-paint script in index.html.
 */
export const THEMES = [
  { id: 'system', name: 'System' },
  { id: 'prism', name: 'Prism' },
  { id: 'graphite', name: 'Graphite' },
  { id: 'noir', name: 'Noir' },
  { id: 'amber', name: 'Amber' },
  { id: 'phosphor', name: 'Phosphor' },
  { id: 'midnight', name: 'Midnight' },
  { id: 'cobalt', name: 'Cobalt' },
  { id: 'lemon', name: 'Lemon' },
  { id: 'paper', name: 'Paper' },
  { id: 'sage', name: 'Sage' },
] as const;

export type ThemeId = (typeof THEMES)[number]['id'];

/** Palettes with a light background; every other fixed palette is dark. */
const LIGHT = new Set<ThemeId>(['paper', 'sage', 'lemon']);

export const THEME_KEY = 'diagrammatic.theme';

export function loadTheme(): ThemeId {
  const saved = localStorage.getItem(THEME_KEY);
  return THEMES.some((t) => t.id === saved) ? (saved as ThemeId) : 'system';
}

/** Whether `theme` is dark, given whether the computer is set to dark mode. */
export function isDark(theme: ThemeId, systemDark: boolean) {
  return theme === 'system' ? systemDark : !LIGHT.has(theme);
}
