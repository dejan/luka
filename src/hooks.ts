import { useEffect, useState } from 'react';
import { isDark, loadTheme, THEME_KEY, type ThemeId } from '@/lib/themes';

function useSystemDark() {
  const query = '(prefers-color-scheme: dark)';
  const [dark, setDark] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return dark;
}

/** The colour scheme: which one is picked, and whether it is dark. Applied to <html>. */
export function useTheme() {
  const systemDark = useSystemDark();
  const [theme, setTheme] = useState<ThemeId>(loadTheme);
  const dark = isDark(theme, systemDark);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle('dark', dark);
    localStorage.setItem(THEME_KEY, theme);
  }, [theme, dark]);
  return { theme, setTheme, dark };
}
