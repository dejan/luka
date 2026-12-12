import { useEffect, useState } from 'react';

const THEME_KEY = 'diagrammatic.theme';
const query = '(prefers-color-scheme: dark)';

export type ThemeChoice = 'system' | 'light' | 'dark';

/**
 * Light or dark. Until the person picks one in Settings the app follows the
 * computer; after that their choice is remembered. Applied as the `dark` class
 * on <html> (index.html does the same before first paint).
 */
export function useTheme() {
  const [saved, setSaved] = useState<'light' | 'dark' | null>(() => {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  });
  const [systemDark, setSystemDark] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const dark = saved ? saved === 'dark' : systemDark;
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  function choose(next: ThemeChoice) {
    if (next === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, next);
    setSaved(next === 'system' ? null : next);
  }
  const choice: ThemeChoice = saved ?? 'system';
  return { dark, choice, choose };
}
