// The timeline: a ruler with the playhead, the scenes track and the beats track.
//   scenes  drag a block to reorder, drag its right edge to change its length, click to select
//   beats   drag a marker to retime it (snaps to frames, and to the playhead within 6 px), click to select
//   ruler   click or drag to move the playhead
// While a drag runs, the timeline draws a draft; the project changes once, on release (one undo step).
import React, { useMemo, useRef, useState } from 'react';
import { makeTiming } from 'papertalk/kit/3d';
import { Project, Sel, clip, parts, reorder, setCue, setLength } from './model';

type Props = {
  project: Project;
  voice: Record<string, boolean>;
  frame: number;
  pps: number; // pixels per second
  sel: Sel;
  onSelect: (s: Sel) => void;
  onCommit: (p: Project) => void;
  onSeek: (frame: number) => void;
};

type Drag =
  | { kind: 'move'; id: string; from: number; x0: number; dx: number; grab: number; moved: boolean }
  | { kind: 'trim'; id: string; x0: number; total0: number; moved: boolean }
  | { kind: 'beat'; id: string; cue: string; x0: number; t0: number; moved: boolean }
  | { kind: 'scrub' };

const GUTTER = 84;
const SNAP_PX = 6;

export const Timeline: React.FC<Props> = ({ project, voice, frame, pps, sel, onSelect, onCommit, onSeek }) => {
  const [drag, setDrag] = useState<Drag | null>(null);
  const [draft, setDraft] = useState<Project | null>(null);
  const area = useRef<HTMLDivElement>(null);

  const shown = draft ?? project;
  const T = useMemo(() => makeTiming(shown.film, shown.cues), [shown]);
  const fps = T.FPS;
  const sx = (sec: number) => GUTTER + sec * pps;
  const totalSec = T.FILM_FRAMES / fps;
  const width = sx(totalSec) + 160;
  const playX = sx(frame / fps);

  /** seconds on the timeline under a pointer x */
  const toSec = (clientX: number) => {
    const r = area.current!.getBoundingClientRect();
    return (clientX - r.left + area.current!.scrollLeft - GUTTER) / pps;
  };
  const toFrame = (clientX: number) => {
    const r = area.current!.getBoundingClientRect();
    const x = clientX - r.left + area.current!.scrollLeft - GUTTER;
    return Math.max(0, Math.min(T.FILM_FRAMES - 1, Math.round((x / pps) * fps)));
  };

  // where a dragged scene would land: how many other scenes' centres lie left of the pointer
  const dropIndex = (d: Extract<Drag, { kind: 'move' }>) => {
    const ids = project.film.scenes;
    const centre = d.grab + d.dx / pps;
    let k = 0;
    ids.forEach((id, i) => {
      if (id === d.id) return;
      if (T.STARTS[i] / fps + parts(project, id).total / 2 < centre) k++;
    });
    return k;
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    if (drag.kind === 'scrub') return onSeek(toFrame(e.clientX));
    const dx = e.clientX - drag.x0;
    const moved = drag.moved || Math.abs(dx) > 3;
    if (drag.kind === 'move') setDrag({ ...drag, dx, moved });
    if (drag.kind === 'trim') {
      setDrag({ ...drag, moved });
      const total = Math.round((drag.total0 + dx / pps) * fps) / fps;
      setDraft(setLength(project, drag.id, total, !!voice[drag.id]));
    }
    if (drag.kind === 'beat') {
      setDrag({ ...drag, moved });
      const sceneStart = T.STARTS[project.film.scenes.indexOf(drag.id)] / fps + parts(project, drag.id).lead;
      let t = drag.t0 + dx / pps;
      // snap to the playhead, then to whole frames
      const ph = frame / fps - sceneStart;
      if (Math.abs((t - ph) * pps) < SNAP_PX) t = ph;
      t = Math.round(t * fps) / fps;
      setDraft(setCue(project, drag.id, drag.cue, t));
    }
  };

  const onUp = () => {
    if (!drag) return;
    if (drag.kind === 'move') {
      if (drag.moved) {
        const to = dropIndex(drag);
        if (to !== drag.from) onCommit(reorder(project, drag.from, to));
      } else onSelect({ kind: 'scene', id: drag.id });
    }
    if (drag.kind === 'trim' || drag.kind === 'beat') {
      if (drag.moved && draft) onCommit(draft);
      else if (drag.kind === 'beat') onSelect({ kind: 'beat', id: drag.id, cue: drag.cue });
      else onSelect({ kind: 'scene', id: drag.id });
    }
    setDrag(null);
    setDraft(null);
  };

  const capture = (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };

  // ruler ticks: every second, labelled every 1, 2 or 5 s depending on zoom
  const every = pps >= 80 ? 1 : pps >= 40 ? 2 : 5;
  const ticks: number[] = [];
  for (let s = 0; s <= totalSec; s++) ticks.push(s);

  const moving = drag?.kind === 'move' && drag.moved ? drag : null;
  const dropAt = moving ? dropIndex(moving) : -1;

  return (
    <div className="timeline" ref={area} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div className="tl-inner" style={{ width }}>
        {/* ruler */}
        <div
          className="ruler"
          onPointerDown={(e) => {
            capture(e);
            setDrag({ kind: 'scrub' });
            onSeek(toFrame(e.clientX));
          }}
        >
          <div className="gutter-label">time</div>
          {ticks.map((s) => (
            <div key={s} className={'tick' + (s % every === 0 ? ' major' : '')} style={{ left: sx(s) }}>
              {s % every === 0 && <span>{s}s</span>}
            </div>
          ))}
        </div>

        {/* scenes */}
        <div className="track scenes-track">
          <div className="gutter-label">scenes</div>
          {shown.film.scenes.map((id, i) => {
            const p = parts(shown, id);
            const left = sx(T.STARTS[i] / fps);
            const w = p.total * pps;
            const isMoving = moving?.id === id;
            const selected = (sel.kind === 'scene' || sel.kind === 'beat') && sel.id === id;
            return (
              <div
                key={id}
                className={'scene' + (selected ? ' selected' : '') + (isMoving ? ' moving' : '')}
                style={{ left: left + (isMoving ? moving.dx : 0), width: w }}
                onPointerDown={(e) => {
                  capture(e);
                  setDrag({ kind: 'move', id, from: i, x0: e.clientX, dx: 0, grab: toSec(e.clientX), moved: false });
                }}
              >
                <div className="scene-lead" style={{ width: p.lead * pps }} />
                <div className="scene-hold" style={{ width: p.hold * pps }} />
                <div className="scene-name">
                  {id} <em>{p.total.toFixed(1)}s</em>
                  {voice[id] ? <b title="has a voice clip">voice</b> : null}
                </div>
                <div
                  className="trim"
                  title="drag to change the length"
                  onPointerDown={(e) => {
                    capture(e);
                    setDrag({ kind: 'trim', id, x0: e.clientX, total0: parts(project, id).total, moved: false });
                  }}
                />
              </div>
            );
          })}
          {moving && dropAt >= 0 && (
            <div className="drop-mark" style={{ left: dropMarkX(project, sx, moving.id, dropAt) }} />
          )}
        </div>

        {/* beats */}
        <div className="track beats-track">
          <div className="gutter-label">beats</div>
          {shown.film.scenes.map((id, i) => {
            const base = T.STARTS[i] / fps + parts(shown, id).lead;
            return Object.entries(clip(shown, id).cues).map(([cue, t], j) => {
              if (t === null || t === undefined) return null;
              const selected = sel.kind === 'beat' && sel.id === id && sel.cue === cue;
              return (
                <div
                  key={id + cue}
                  className={'beat' + (selected ? ' selected' : '')}
                  style={{ left: sx(base + t), top: 6 + (j % 3) * 16 }}
                  title={`${id} · ${cue} · ${t.toFixed(2)}s`}
                  onPointerDown={(e) => {
                    capture(e);
                    setDrag({ kind: 'beat', id, cue, x0: e.clientX, t0: t, moved: false });
                  }}
                >
                  <i />
                  <span>{cue}</span>
                </div>
              );
            });
          })}
        </div>

        <div className="playhead" style={{ left: playX }} />
      </div>
    </div>
  );
};

/** x of the gap a dragged scene would drop into */
function dropMarkX(p: Project, sx: (s: number) => number, id: string, at: number) {
  const others = p.film.scenes.filter((s) => s !== id);
  let sec = 0;
  for (let k = 0; k < at; k++) sec += parts(p, others[k]).total;
  return sx(sec) - 1;
}
