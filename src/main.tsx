import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { installLinuxWindow } from './lib/linuxWindow';
import { installWindowDrag } from './lib/windowDrag';

installLinuxWindow();
installWindowDrag();

// Nothing is drawn until the app's font is here (or a second has passed): blocks laid out in a
// stand-in font are measured again once it arrives, and the panels around them jump.
const fontsReady = Promise.race([
  Promise.all(['500 11pt "Geist Variable"', '400 13px "Geist Variable"'].map((font) => document.fonts.load(font))),
  new Promise((resolve) => setTimeout(resolve, 1000)),
]).catch(() => {});

void fontsReady.then(() =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  ),
);
