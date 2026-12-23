// The editor's dev server. Vite serves the React app; this plugin is the editor's tiny backend:
//
//   GET  /api/project     film.json + voice/cues.json of the open film, and which scenes have a voice clip
//   PUT  /api/project     write both files (the editor saves after every change)
//   PUT  /api/selection   what is selected and where the playhead is -> <film>/.editor/selection.json,
//                         so Claude, in the chat beside the editor, knows what "this" means
//   POST /api/render      render the film to out/<film>.mp4;  GET /api/render: its progress
//   POST /api/chat        one message to Claude (agent.ts), streamed back as newline-delimited JSON events
//   GET  /api/chat/status how the chat reaches Claude (API key, subscription or none);  POST /api/chat/stop;  POST /api/chat/revert {turnId}
//
// Files changed on disk by anyone else (Claude, a text editor) are pushed to the page as "project:changed",
// instead of Vite's own reload, so the playhead and selection survive.
//
// Open another film with FILM=<name> (films/<name>, or examples/<name>), as long as its timing.ts uses liveTiming.
import { defineConfig, type Plugin, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL, auth, chat, revert, stop } from './agent.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const FILM = process.env.FILM || 'starter';
const FILM_DIR = [path.join(ROOT, 'films', FILM), path.join(ROOT, 'examples', FILM)].find((d) => fs.existsSync(path.join(d, 'film.json')));
if (!FILM_DIR) throw new Error(`no film "${FILM}" in films/ or examples/`);
const FILM_JSON = path.join(FILM_DIR, 'film.json');
const CUES_JSON = path.join(FILM_DIR, 'voice', 'cues.json');
const SEL_JSON = path.join(FILM_DIR, '.editor', 'selection.json');

const readJson = (p: string) => JSON.parse(fs.readFileSync(p, 'utf8'));
const lastWritten = new Map<string, string>();
const writeJson = (p: string, v: unknown) => {
  const s = JSON.stringify(v, null, 2) + '\n';
  lastWritten.set(p, s);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, s);
};
const body = (req: import('http').IncomingMessage) =>
  new Promise<unknown>((ok, bad) => {
    let s = '';
    req.on('data', (d) => (s += d));
    req.on('end', () => {
      try {
        ok(JSON.parse(s || '{}'));
      } catch (e) {
        bad(e);
      }
    });
  });

let render: { proc: ChildProcess | null; log: string; out: string; done: boolean; ok: boolean } = { proc: null, log: '', out: '', done: true, ok: false };

function editorApi(): Plugin {
  return {
    name: 'papertalk-editor-api',
    configureServer(server: ViteDevServer) {
      // push outside edits to the page
      for (const file of [FILM_JSON, CUES_JSON]) {
        let timer: NodeJS.Timeout | undefined;
        fs.watch(file, () => {
          clearTimeout(timer);
          timer = setTimeout(() => {
            try {
              const now = fs.readFileSync(file, 'utf8');
              if (now === lastWritten.get(file)) return; // our own save
              JSON.parse(now); // half-written file: wait for the next event
              lastWritten.set(file, now);
              server.ws.send({ type: 'custom', event: 'project:changed' });
            } catch {
              /* not valid JSON yet */
            }
          }, 120);
        });
      }

      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next();
        const send = (code: number, v: unknown) => {
          res.statusCode = code;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(v));
        };
        try {
          if (req.url === '/api/project' && req.method === 'GET') {
            const film = readJson(FILM_JSON);
            const voice: Record<string, boolean> = {};
            for (const id of film.scenes as string[]) voice[id] = fs.existsSync(path.join(FILM_DIR!, 'voice', `${id}.wav`));
            return send(200, { name: FILM, dir: path.relative(ROOT, FILM_DIR!), film, cues: readJson(CUES_JSON), voice });
          }
          if (req.url === '/api/project' && req.method === 'PUT') {
            const b = (await body(req)) as { film: unknown; cues: unknown };
            if (!b.film || !b.cues) return send(400, { error: 'film and cues are required' });
            writeJson(FILM_JSON, b.film);
            writeJson(CUES_JSON, b.cues);
            return send(200, { ok: true });
          }
          if (req.url === '/api/selection' && req.method === 'PUT') {
            writeJson(SEL_JSON, { ...(await body(req) as object), film: FILM, updatedAt: new Date().toISOString() });
            return send(200, { ok: true });
          }
          if (req.url === '/api/chat/status' && req.method === 'GET') {
            const how = auth(ROOT);
            return send(200, { ready: how.mode !== 'none', auth: how.mode, model: MODEL });
          }
          if (req.url === '/api/chat' && req.method === 'POST') {
            const b = (await body(req)) as { message?: string; context?: unknown; sessionId?: string };
            if (!b.message?.trim()) return send(400, { error: 'message is required' });
            res.statusCode = 200;
            res.setHeader('content-type', 'application/x-ndjson');
            res.setHeader('cache-control', 'no-cache');
            const out = (e: Record<string, unknown>) => res.write(JSON.stringify(e) + '\n');
            await chat({ root: ROOT, filmDir: FILM_DIR!, film: FILM, message: b.message, context: b.context ?? {}, sessionId: b.sessionId, send: out });
            return res.end();
          }
          if (req.url === '/api/chat/stop' && req.method === 'POST') {
            stop();
            return send(200, { ok: true });
          }
          if (req.url === '/api/chat/revert' && req.method === 'POST') {
            const b = (await body(req)) as { turnId?: string };
            const files = revert(String(b.turnId ?? ''));
            return send(200, { ok: true, files: files.map((f) => path.relative(ROOT, f)) });
          }
          if (req.url === '/api/render' && req.method === 'POST') {
            if (render.proc && !render.done) return send(409, { error: 'a render is already running' });
            const out = path.join('out', `${FILM}.mp4`);
            const entry = path.relative(ROOT, path.join(FILM_DIR!, 'src', 'index.ts'));
            const proc = spawn('npx', ['remotion', 'render', entry, 'Film', out, '--gl=angle'], { cwd: ROOT });
            render = { proc, log: '', out, done: false, ok: false };
            const onData = (d: Buffer) => (render.log = (render.log + d.toString()).slice(-4000));
            proc.stdout.on('data', onData);
            proc.stderr.on('data', onData);
            proc.on('close', (code) => {
              render.done = true;
              render.ok = code === 0;
            });
            return send(200, { ok: true, out });
          }
          if (req.url === '/api/render' && req.method === 'GET') {
            const lines = render.log.split(/[\r\n]+/).filter(Boolean);
            return send(200, { running: !render.done, ok: render.ok, out: render.out, last: lines.slice(-1)[0] ?? '' });
          }
          return send(404, { error: 'unknown endpoint' });
        } catch (e) {
          return send(500, { error: String(e) });
        }
      });
    },
    // the film's JSON is synced through the API above, never by a Vite reload
    handleHotUpdate(ctx) {
      if (ctx.file === FILM_JSON || ctx.file === CUES_JSON || ctx.file.includes('/.editor/')) return [];
    },
  };
}

export default defineConfig({
  root: HERE,
  plugins: [react(), editorApi()],
  resolve: {
    alias: {
      papertalk: path.join(ROOT, 'src'),
      '@film': path.join(FILM_DIR, 'src'),
    },
  },
  server: { port: 5199, fs: { allow: [ROOT] } },
});
