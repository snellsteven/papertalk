// The editor: player and inspector on top, timeline below.
// It loads the film's film.json + cues.json, plays the film's own scenes through papertalk's Stage, and saves
// every change back to the files. Changes made on disk (by Claude, in the chat beside it) arrive as
// "project:changed" and land here as one more undo step. What is selected is written to
// <film>/.editor/selection.json, so Claude knows what "this" means.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Player, type PlayerRef } from '@remotion/player';
import { makeFilm, type Mode } from 'papertalk/kit/3d';
import { SCENES } from '@film/scenes';
import { T as FILM_T } from '@film/timing';
import { Project, Sel, describe } from './model';
import { Timeline } from './Timeline';
import { Inspector } from './Inspector';
import { Chat } from './chat/Chat';
import type { Mention } from './chat/Composer';

type Loaded = { name: string; dir: string; voice: Record<string, boolean> };
type Status = 'saved' | 'saving' | 'error' | 'synced';

const LS = (k: string) => `film-editor:${k}`;
const FILM_MODE: { mode: Mode } = { mode: { kind: 'film' } };

export const App: React.FC = () => {
  const [meta, setMeta] = useState<Loaded | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [past, setPast] = useState<Project[]>([]);
  const [future, setFuture] = useState<Project[]>([]);
  const [sel, setSel] = useState<Sel>(() => JSON.parse(localStorage.getItem(LS('sel')) || '{"kind":"film"}'));
  const [frame, setFrame] = useState<number>(() => Number(localStorage.getItem(LS('frame')) || 0));
  const [playing, setPlaying] = useState(false);
  const [pps, setPps] = useState<number>(() => Number(localStorage.getItem(LS('pps')) || 60));
  const [tab, setTab] = useState<'inspect' | 'chat'>(() => (localStorage.getItem(LS('tab')) as 'inspect' | 'chat') || 'inspect');
  const [status, setStatus] = useState<Status>('saved');
  const [render, setRender] = useState<{ running: boolean; last: string; ok?: boolean; out?: string } | null>(null);
  const player = useRef<PlayerRef>(null);
  const saveTimer = useRef<number | undefined>(undefined);

  if (typeof (FILM_T as { set?: unknown }).set !== 'function') {
    throw new Error("This film's src/timing.ts must export T = liveTiming(film, cues) (see films/starter/src/timing.ts).");
  }

  const load = useCallback(async () => {
    const r = await fetch('/api/project').then((x) => x.json());
    return r as Loaded & Project;
  }, []);

  // first load
  useEffect(() => {
    load().then((r) => {
      FILM_T.set(r.film, r.cues);
      setMeta({ name: r.name, dir: r.dir, voice: r.voice });
      setProject({ film: r.film, cues: r.cues });
    });
  }, [load]);

  const save = useCallback((p: Project) => {
    setStatus('saving');
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(async () => {
      const r = await fetch('/api/project', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) });
      setStatus(r.ok ? 'saved' : 'error');
    }, 250);
  }, []);

  /** every change goes through here: one undo step, the live timing, and a save */
  const apply = useCallback(
    (next: Project, opts: { save?: boolean } = {}) => {
      if (!project) return;
      FILM_T.set(next.film, next.cues);
      setPast((h) => [...h.slice(-99), project]);
      setFuture([]);
      setProject(next);
      if (opts.save !== false) save(next);
    },
    [project, save],
  );

  const undo = useCallback(() => {
    if (!project || past.length === 0) return;
    const prev = past[past.length - 1];
    setPast((h) => h.slice(0, -1));
    setFuture((f) => [project, ...f]);
    FILM_T.set(prev.film, prev.cues);
    setProject(prev);
    save(prev);
  }, [project, past, save]);

  const redo = useCallback(() => {
    if (!project || future.length === 0) return;
    const next = future[0];
    setFuture((f) => f.slice(1));
    setPast((h) => [...h, project]);
    FILM_T.set(next.film, next.cues);
    setProject(next);
    save(next);
  }, [project, future, save]);

  // edits made on disk (Claude, a text editor) come in as one more undo step
  const applyRef = useRef(apply);
  applyRef.current = apply;
  useEffect(() => {
    if (!import.meta.hot) return;
    const on = async () => {
      const r = await load();
      setMeta((m) => (m ? { ...m, voice: r.voice } : m));
      applyRef.current({ film: r.film, cues: r.cues }, { save: false });
      setStatus('synced');
    };
    import.meta.hot.on('project:changed', on);
    return () => import.meta.hot?.off('project:changed', on);
  }, [load]);

  // the stage, rebuilt whenever the film changes; a scene error shows instead of the picture
  // SCENES is a dependency so that an edit to scene code (by Claude, by hand) swaps in the new scenes
  // through React fast refresh, keeping the playhead, the selection and the chat.
  const film = useMemo(() => {
    if (!project) return null;
    FILM_T.set(project.film, project.cues);
    try {
      return { ...makeFilm({ scenes: SCENES, timing: FILM_T.current() }), timing: FILM_T.current(), error: null as string | null };
    } catch (e) {
      return { Stage: null, timing: null, locate: null, error: String((e as Error).message ?? e) } as const;
    }
  }, [project, SCENES]);

  // follow the player
  useEffect(() => {
    const p = player.current;
    if (!p) return;
    const onFrame = (e: { detail: { frame: number } }) => setFrame(e.detail.frame);
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    p.addEventListener('frameupdate', onFrame);
    p.addEventListener('seeked', onFrame);
    p.addEventListener('play', onPlay);
    p.addEventListener('pause', onPause);
    return () => {
      p.removeEventListener('frameupdate', onFrame);
      p.removeEventListener('seeked', onFrame);
      p.removeEventListener('play', onPlay);
      p.removeEventListener('pause', onPause);
    };
  }, [film]);

  // restore the playhead after a reload
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !player.current || !film?.timing) return;
    restored.current = true;
    player.current.seekTo(Math.min(frame, film.timing.FILM_FRAMES - 1));
  }, [film, frame]);

  const seek = useCallback((f: number) => {
    player.current?.seekTo(f);
    setFrame(f);
  }, []);

  // the scene under the playhead, and the time into it
  const sceneTime = useMemo(() => {
    const T = film?.timing;
    if (!T || !project) return null;
    let i = 0;
    while (i + 1 < T.STARTS.length && T.STARTS[i + 1] <= frame) i++;
    return { id: T.IDS[i], t: (frame - T.STARTS[i]) / T.FPS };
  }, [film, frame, project]);

  const seekScene = useCallback(
    (id: string, t: number) => {
      const T = film?.timing;
      if (!T) return;
      seek(T.STARTS[T.IDS.indexOf(id)] + Math.round(t * T.FPS));
    },
    [film, seek],
  );

  // tell Claude what is selected and where the playhead is (not on every frame while playing)
  useEffect(() => {
    localStorage.setItem(LS('sel'), JSON.stringify(sel));
    localStorage.setItem(LS('frame'), String(frame));
    localStorage.setItem(LS('pps'), String(pps));
    if (!project || playing || !film?.timing) return;
    const id = window.setTimeout(() => {
      fetch('/api/selection', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          selected: describe(project, sel),
          playhead: { frame, filmSeconds: +(frame / film.timing!.FPS).toFixed(2), scene: sceneTime?.id, sceneSeconds: sceneTime ? +sceneTime.t.toFixed(2) : null },
        }),
      });
    }, 300);
    return () => window.clearTimeout(id);
  }, [sel, frame, pps, project, playing, film, sceneTime]);

  // keys: space play/pause, ⌘Z / ⇧⌘Z undo/redo, ←/→ one frame (⇧ ten), Esc back to the film
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest?.('input, textarea')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        return e.shiftKey ? redo() : undo();
      }
      if (e.key === ' ') {
        e.preventDefault();
        player.current?.toggle();
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const T = film?.timing;
        if (!T) return;
        const d = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1);
        seek(Math.max(0, Math.min(T.FILM_FRAMES - 1, frame + d)));
      }
      if (e.key === 'Escape') setSel({ kind: 'film' });
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [undo, redo, seek, frame, film]);

  // render to MP4 through the dev server
  const startRender = async () => {
    const r = await fetch('/api/render', { method: 'POST' }).then((x) => x.json());
    if (r.error) return setRender({ running: false, last: r.error, ok: false });
    setRender({ running: true, last: 'starting…' });
  };
  useEffect(() => {
    if (!render?.running) return;
    const id = window.setInterval(async () => {
      const r = await fetch('/api/render').then((x) => x.json());
      setRender(r);
    }, 1000);
    return () => window.clearInterval(id);
  }, [render?.running]);

  // what Claude is told with every chat message
  const chatContext = project && film?.timing
    ? {
        film: meta?.name,
        dir: meta?.dir,
        selected: describe(project, sel),
        playhead: { frame, filmSeconds: +(frame / film.timing.FPS).toFixed(2), scene: sceneTime?.id, sceneSeconds: sceneTime ? +sceneTime.t.toFixed(2) : null },
        scenes: project.film.scenes,
      }
    : {};
  const contextLabel = [
    sel.kind === 'film' ? 'the whole film' : sel.kind === 'scene' ? `scene ${sel.id}` : `${sel.id} · beat "${sel.cue}"`,
    sceneTime ? `playhead ${sceneTime.id} ${sceneTime.t.toFixed(1)}s` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  // @ in the chat: every scene and every beat
  const mentions: Mention[] = project
    ? project.film.scenes.flatMap((id) => [
        { insert: `@${id}`, label: id, hint: 'scene' },
        ...Object.keys((project.cues[id] as { cues: Record<string, unknown> })?.cues ?? {}).map((cue) => ({ insert: `@${id}/"${cue}"`, label: `${id} · ${cue}`, hint: 'beat' })),
      ])
    : [];

  if (!project || !meta || !film) return <div className="loading">Loading the film…</div>;
  const T = film.timing;
  const fps = T?.FPS ?? 30;

  return (
    <div className="app">
      <header>
        <div className="title">
          <strong>{meta.name}</strong>
          <span className="dim">{meta.dir}</span>
        </div>
        <div className="tools">
          <button onClick={undo} disabled={past.length === 0} title="Undo (⌘Z)">Undo</button>
          <button onClick={redo} disabled={future.length === 0} title="Redo (⇧⌘Z)">Redo</button>
          <span className={'status ' + status}>{{ saved: 'Saved', saving: 'Saving…', error: 'Save failed', synced: 'Updated from disk' }[status]}</span>
          <button className="primary" onClick={startRender} disabled={!!render?.running}>
            {render?.running ? 'Rendering…' : 'Render MP4'}
          </button>
        </div>
      </header>
      {render && (
        <div className={'render-bar' + (render.running ? '' : render.ok ? ' ok' : ' bad')}>
          {render.running ? render.last : render.ok ? `Rendered: ${render.out}` : `Render stopped: ${render.last}`}
          {!render.running && <button className="link" onClick={() => setRender(null)}>dismiss</button>}
        </div>
      )}

      <main>
        <div className="viewer">
          {film.error || !film.Stage || !T ? (
            <div className="scene-error">
              <strong>The film can't play</strong>
              <pre>{film.error}</pre>
            </div>
          ) : (
            <ErrorBoundary resetKey={project}>
              <Player
                ref={player}
                component={film.Stage}
                inputProps={FILM_MODE}
                durationInFrames={T.FILM_FRAMES}
                fps={fps}
                compositionWidth={1920}
                compositionHeight={1080}
                style={{ width: '100%', height: '100%' }}
                controls
                clickToPlay={false}
                acknowledgeRemotionLicense
              />
            </ErrorBoundary>
          )}
          <div className="readout">
            <span>{fmt(frame / fps)}</span>
            <span className="dim">frame {frame}</span>
            {sceneTime && (
              <span className="dim">
                {sceneTime.id} · {sceneTime.t.toFixed(2)}s
              </span>
            )}
          </div>
        </div>
        <aside>
          <div className="tabs">
            {(['inspect', 'chat'] as const).map((t) => (
              <button
                key={t}
                className={tab === t ? 'on' : ''}
                onClick={() => {
                  setTab(t);
                  localStorage.setItem(LS('tab'), t);
                }}
              >
                {t === 'inspect' ? 'Inspector' : 'Chat'}
              </button>
            ))}
          </div>
          <div className="tab-body" style={{ display: tab === 'inspect' ? 'block' : 'none' }}>
            <Inspector project={project} sel={sel} voice={meta.voice} sceneTime={playing ? null : sceneTime} onApply={apply} onSelect={setSel} onSeekScene={seekScene} />
          </div>
          <div className="tab-body chat-tab" style={{ display: tab === 'chat' ? 'flex' : 'none' }}>
            <Chat context={chatContext} contextLabel={contextLabel} mentions={mentions} />
          </div>
        </aside>
      </main>

      <footer>
        <div className="zoom">
          <span className="dim">zoom</span>
          <input type="range" min={20} max={200} value={pps} onChange={(e) => setPps(Number(e.target.value))} />
          <span className="dim hint-keys">space play · ←/→ frame · ⌘Z undo · esc film</span>
        </div>
        <Timeline project={project} voice={meta.voice} frame={frame} pps={pps} sel={sel} onSelect={setSel} onCommit={apply} onSeek={seek} />
      </footer>
    </div>
  );
};

const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;

/** a scene that throws (a missing beat, a bug) shows its error instead of a blank player */
class ErrorBoundary extends React.Component<{ resetKey: unknown; children: React.ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: Error) {
    return { error: e.message };
  }
  componentDidUpdate(prev: { resetKey: unknown }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }
  render() {
    if (this.state.error)
      return (
        <div className="scene-error">
          <strong>A scene stopped the preview</strong>
          <pre>{this.state.error}</pre>
          <p>Undo the last change, or ask Claude to fix the scene.</p>
        </div>
      );
    return this.props.children;
  }
}

