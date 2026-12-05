import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

/**
 * Dev server only: lets the room editor's "Save into project" button write a
 * room, furniture or shell file straight into src/content/. It is not part of
 * the built game. It only accepts a valid id and valid JSON whose id matches,
 * and only writes into those three folders.
 */
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FOLDERS = { room: 'rooms', furniture: 'furniture', shell: 'shells' } as const;

export function editorSavePlugin(root = path.resolve('src/content')): Plugin {
  return {
    name: 'sky-room-editor-save',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__editor/save', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end('POST only');
          return;
        }
        let body = '';
        req.setEncoding('utf8');
        req.on('data', (chunk: string) => {
          body += chunk;
          if (body.length > 2_000_000) req.destroy();
        });
        req.on('end', () => {
          try {
            const { kind, id, text } = JSON.parse(body) as { kind?: unknown; id?: unknown; text?: unknown };
            if (typeof kind !== 'string' || !(kind in FOLDERS)) throw new Error('Unknown kind of file.');
            if (typeof id !== 'string' || !ID.test(id)) throw new Error('The id must be lowercase letters, numbers and dashes.');
            if (typeof text !== 'string') throw new Error('Nothing to save.');
            const parsed = JSON.parse(text) as { id?: unknown };
            if (parsed.id !== id) throw new Error('The file id does not match.');
            const file = path.join(root, FOLDERS[kind as keyof typeof FOLDERS], `${id}.json`);
            fs.writeFileSync(file, text.endsWith('\n') ? text : `${text}\n`);
            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            res.end(`Saved ${path.relative(process.cwd(), file)}`);
          } catch (error) {
            res.statusCode = 400;
            res.end((error as Error).message);
          }
        });
      });
    },
  };
}
