import '@fontsource-variable/nunito';
import '../ui/styles.css';
import './editor.css';
import { render } from 'preact';
import { Editor } from './Editor';

/** The room editor: a developer tool, only on the dev server (npm run editor). Not part of the game. */
const root = document.getElementById('editor');
if (root) render(<Editor />, root);
