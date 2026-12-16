import { useEffect, useLayoutEffect, useState } from 'react';

const THEME_KEY = 'luka.theme';
const query = '(prefers-color-scheme: dark)';

/**
 * Light or dark. Until the user flips the switch the app follows the computer;
 * after that their choice is remembered. Applied as the `dark` class on <html>
 * (index.html does the same before first paint).
 */
export function useTheme() {
  const [saved, setSaved] = useState(() => {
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
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (root.classList.contains('dark') === dark) return;
    // Switch every colour at once. Elements with a colour transition (the
    // sidebar's search row, buttons, dividers) would otherwise fade into the new
    // theme over 150ms while everything around them has already changed.
    const still = document.createElement('style');
    still.textContent = '*,*::before,*::after{transition:none!important}';
    document.head.appendChild(still);
    root.classList.toggle('dark', dark);
    void getComputedStyle(root).color; // apply the new colours while transitions are off
    requestAnimationFrame(() => requestAnimationFrame(() => still.remove()));
  }, [dark]);

  function toggle() {
    const next = dark ? 'light' : 'dark';
    localStorage.setItem(THEME_KEY, next);
    setSaved(next);
  }
  return { dark, toggle };
}
