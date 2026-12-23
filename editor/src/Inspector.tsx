// The inspector: the settings of what is selected.
//   film   breath, crossfade, end fade, grain; the scene list
//   scene  its length in parts, its params (the words, numbers and switches the scene reads), its beats
//   beat   its name and time; jump to it; delete it
// Fields commit on blur or Enter (one undo step each); switches commit at once.
import React, { useEffect, useState } from 'react';
import { Param, Project, Sel, addCue, clip, parts, removeCue, renameCue, setCue, setFilm, setHold, setLead, setParam } from './model';

type Props = {
  project: Project;
  sel: Sel;
  voice: Record<string, boolean>;
  sceneTime: { id: string; t: number } | null; // where the playhead sits, in scene time
  onApply: (p: Project) => void;
  onSelect: (s: Sel) => void;
  onSeekScene: (id: string, t: number) => void;
};

export const Inspector: React.FC<Props> = ({ project, sel, voice, sceneTime, onApply, onSelect, onSeekScene }) => {
  if (sel.kind === 'film') return <FilmPanel project={project} onApply={onApply} onSelect={onSelect} />;
  if (!project.film.scenes.includes(sel.id)) return <FilmPanel project={project} onApply={onApply} onSelect={onSelect} />;

  if (sel.kind === 'beat') {
    const t = clip(project, sel.id).cues[sel.cue];
    if (t === undefined) return <FilmPanel project={project} onApply={onApply} onSelect={onSelect} />;
    return (
      <div className="inspector">
        <h3>
          <button className="link" onClick={() => onSelect({ kind: 'scene', id: sel.id })}>{sel.id}</button> › beat
        </h3>
        <Row label="name">
          <TextField
            value={sel.cue}
            onCommit={(v) => {
              const n = renameCue(project, sel.id, sel.cue, String(v).trim());
              if (n !== project) {
                onApply(n);
                onSelect({ kind: 'beat', id: sel.id, cue: String(v).trim() });
              }
            }}
          />
        </Row>
        <Row label="time (s)">
          <NumField value={t ?? 0} step={0.05} onCommit={(v) => onApply(setCue(project, sel.id, sel.cue, v))} />
        </Row>
        <div className="buttons">
          <button onClick={() => onSeekScene(sel.id, parts(project, sel.id).lead + (t ?? 0))}>Jump to it</button>
          {sceneTime?.id === sel.id && (
            <button onClick={() => onApply(setCue(project, sel.id, sel.cue, sceneTime.t - parts(project, sel.id).lead))}>Move to playhead</button>
          )}
          <button
            className="danger"
            onClick={() => {
              onApply(removeCue(project, sel.id, sel.cue));
              onSelect({ kind: 'scene', id: sel.id });
            }}
          >
            Delete
          </button>
        </div>
        <p className="hint">The scene's code finds this beat by its name. Renaming or deleting a beat the code uses stops the preview with a clear error: ask Claude to update the scene.</p>
      </div>
    );
  }

  const id = sel.id;
  const p = parts(project, id);
  const params = project.film.params?.[id] ?? {};
  const cues = clip(project, id).cues;
  return (
    <div className="inspector">
      <h3>
        <button className="link" onClick={() => onSelect({ kind: 'film' })}>film</button> › {id}
      </h3>
      <section>
        <h4>Length</h4>
        <Row label="before voice (s)">
          <NumField value={p.lead} step={0.1} onCommit={(v) => onApply(setLead(project, id, v))} />
        </Row>
        <Row label={voice[id] ? 'voice clip (s)' : 'scene (s)'}>
          <span className="value">{p.dur.toFixed(2)}</span>
        </Row>
        <Row label="hold after (s)">
          <NumField value={p.hold} step={0.1} onCommit={(v) => onApply(setHold(project, id, v))} />
        </Row>
        <Row label="total">
          <span className="value">{p.total.toFixed(2)} s</span>
        </Row>
      </section>

      <section>
        <h4>Settings</h4>
        {Object.keys(params).length === 0 && <p className="hint">This scene has no settings yet. Ask Claude to pull its words, colours or speeds into film.json "params".</p>}
        {Object.entries(params).map(([k, v]) => (
          <Row key={k} label={k}>
            <ParamField value={v} onCommit={(nv) => onApply(setParam(project, id, k, nv))} />
          </Row>
        ))}
      </section>

      <section>
        <h4>Beats</h4>
        {Object.entries(cues).map(([cue, t]) => (
          <Row key={cue} label={<button className="link" onClick={() => onSelect({ kind: 'beat', id, cue })}>{cue}</button>}>
            <NumField value={t ?? 0} step={0.05} onCommit={(v) => onApply(setCue(project, id, cue, v))} />
          </Row>
        ))}
        {sceneTime?.id === id && (
          <div className="buttons">
            <button
              onClick={() => {
                const r = addCue(project, id, sceneTime.t - p.lead);
                onApply(r.project);
                onSelect({ kind: 'beat', id, cue: r.name });
              }}
            >
              Add beat at playhead
            </button>
          </div>
        )}
      </section>
    </div>
  );
};

const FilmPanel: React.FC<{ project: Project; onApply: (p: Project) => void; onSelect: (s: Sel) => void }> = ({ project, onApply, onSelect }) => {
  const f = project.film;
  return (
    <div className="inspector">
      <h3>film</h3>
      <section>
        <h4>Cuts and finish</h4>
        <Row label="breath after voice (s)">
          <NumField value={f.breath ?? 0.6} step={0.1} onCommit={(v) => onApply(setFilm(project, 'breath', Math.max(0, v)))} />
        </Row>
        <Row label="crossfade (frames)">
          <NumField value={f.crossfade ?? 12} step={1} onCommit={(v) => onApply(setFilm(project, 'crossfade', Math.max(0, Math.round(v))))} />
        </Row>
        <Row label="fade out (frames)">
          <NumField value={f.endFade ?? 15} step={1} onCommit={(v) => onApply(setFilm(project, 'endFade', Math.max(1, Math.round(v))))} />
        </Row>
        <Row label="grain (0–1)">
          <NumField value={f.grain ?? 0.9} step={0.05} onCommit={(v) => onApply(setFilm(project, 'grain', Math.min(1, Math.max(0, v))))} />
        </Row>
      </section>
      <section>
        <h4>Scenes</h4>
        {f.scenes.map((id) => (
          <Row key={id} label={<button className="link" onClick={() => onSelect({ kind: 'scene', id })}>{id}</button>}>
            <span className="value">{parts(project, id).total.toFixed(1)} s</span>
          </Row>
        ))}
      </section>
    </div>
  );
};

const Row: React.FC<{ label: React.ReactNode; children: React.ReactNode }> = ({ label, children }) => (
  <div className="row">
    <label>{label}</label>
    <div>{children}</div>
  </div>
);

const ParamField: React.FC<{ value: Param; onCommit: (v: Param) => void }> = ({ value, onCommit }) => {
  if (typeof value === 'boolean') return <input type="checkbox" checked={value} onChange={(e) => onCommit(e.target.checked)} />;
  if (typeof value === 'number') return <NumField value={value} step={Number.isInteger(value) ? 1 : 0.05} onCommit={onCommit} />;
  return <TextField value={value} onCommit={onCommit} />;
};

/** a text box that keeps its own draft and commits on blur or Enter */
const TextField: React.FC<{ value: string; onCommit: (v: string) => void }> = ({ value, onCommit }) => {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <input
      type="text"
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v !== value && onCommit(v)}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
};

const NumField: React.FC<{ value: number; step: number; onCommit: (v: number) => void }> = ({ value, step, onCommit }) => {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  const commit = () => {
    const n = Number(v);
    if (Number.isFinite(n) && n !== value) onCommit(n);
    else setV(String(value));
  };
  return (
    <input
      type="number"
      step={step}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
};
