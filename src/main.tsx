import '@fontsource-variable/nunito';
import './ui/styles.css';
import { render } from 'preact';
import { blockBrowserGestures } from './platform/input';
import { startOfflineSupport } from './platform/pwa';
import { pauseMusic, resumeMusic } from './sound/music';
import { rest, wake } from './sound/sfx';
import { App } from './ui/App';

// The game does its own dragging and zooming; keep the browser's habits out of the way.
blockBrowserGestures();

// Sounds can only start after a tap (browsers require it, and nothing should play before that anyway).
document.addEventListener('pointerdown', wake, { capture: true });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    pauseMusic();
    rest();
  } else resumeMusic();
});

const root = document.getElementById('app');
if (root) render(<App />, root);

startOfflineSupport();
