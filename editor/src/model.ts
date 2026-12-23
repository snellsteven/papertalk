// The project the editor edits: the film's own two files, nothing else.
//   film.json        scene order, lead/tail/breath, crossfade, grain, per-scene params
//   voice/cues.json  each scene's clip length and its beat times
// Every edit is a pure function Project -> Project, so undo is a stack of old projects.
import type { Clip, FilmSpec } from 'papertalk/kit/3d';

export type Project = { film: FilmSpec; cues: Record<string, Clip | string> };
export type Param = string | number | boolean;
export type Sel = { kind: 'film' } | { kind: 'scene'; id: string } | { kind: 'beat'; id: string; cue: string };

const clone = <T,>(v: T): T => structuredClone(v);
export const clip = (p: Project, id: string) => p.cues[id] as Clip;
export const breathOf = (p: Project) => p.film.breath ?? 0.6;

/** a scene's length in parts: picture before the voice, the clip, and the hold after it */
export function parts(p: Project, id: string) {
  const lead = p.film.lead?.[id] ?? 0;
  const dur = clip(p, id).dur;
  const hold = p.film.tail?.[id] ?? breathOf(p);
  return { lead, dur, hold, total: lead + dur + hold };
}

/** the latest beat in a scene: a silent scene cannot be cut shorter than this */
export const lastCue = (p: Project, id: string) => Math.max(0, ...Object.values(clip(p, id).cues).map((v) => v ?? 0));

export function reorder(p: Project, from: number, to: number): Project {
  const n = clone(p);
  const [id] = n.film.scenes.splice(from, 1);
  n.film.scenes.splice(to, 0, id);
  return n;
}

/** Change a scene's total length. With a voice clip the clip is fixed, so the hold changes;
 *  a silent scene stretches its own clip (and never past its last beat). */
export function setLength(p: Project, id: string, total: number, hasVoice: boolean): Project {
  const n = clone(p);
  const { lead, dur, hold } = parts(p, id);
  if (hasVoice) {
    n.film.tail = { ...(n.film.tail ?? {}), [id]: round(Math.max(0.1, total - lead - dur)) };
  } else {
    clip(n, id).dur = round(Math.max(lastCue(p, id) + 0.2, total - lead - hold, 0.3));
  }
  return n;
}

export function setCue(p: Project, id: string, cue: string, time: number): Project {
  const n = clone(p);
  const c = clip(n, id);
  c.cues[cue] = round(Math.min(Math.max(0, time), c.dur));
  return n;
}

export function renameCue(p: Project, id: string, from: string, to: string): Project {
  if (!to || to === from || to in clip(p, id).cues) return p;
  const n = clone(p);
  const c = clip(n, id);
  c.cues = Object.fromEntries(Object.entries(c.cues).map(([k, v]) => [k === from ? to : k, v]));
  return n;
}

export function addCue(p: Project, id: string, time: number): { project: Project; name: string } {
  const n = clone(p);
  const c = clip(n, id);
  let i = 1;
  while (`beat ${i}` in c.cues) i++;
  const name = `beat ${i}`;
  c.cues[name] = round(Math.min(Math.max(0, time), c.dur));
  return { project: n, name };
}

export function removeCue(p: Project, id: string, cue: string): Project {
  const n = clone(p);
  delete clip(n, id).cues[cue];
  return n;
}

export function setParam(p: Project, id: string, key: string, v: Param): Project {
  const n = clone(p);
  n.film.params = { ...(n.film.params ?? {}), [id]: { ...(n.film.params?.[id] ?? {}), [key]: v } };
  return n;
}

export function setLead(p: Project, id: string, v: number): Project {
  const n = clone(p);
  n.film.lead = { ...(n.film.lead ?? {}), [id]: round(Math.max(0, v)) };
  return n;
}

export function setHold(p: Project, id: string, v: number): Project {
  const n = clone(p);
  n.film.tail = { ...(n.film.tail ?? {}), [id]: round(Math.max(0, v)) };
  return n;
}

export function setFilm<K extends 'breath' | 'crossfade' | 'endFade' | 'grain'>(p: Project, key: K, v: number): Project {
  const n = clone(p);
  n.film[key] = v;
  return n;
}

const round = (x: number) => Math.round(x * 100) / 100;

/** what the selection means, in words Claude can act on */
export function describe(p: Project, sel: Sel) {
  if (sel.kind === 'film') return { kind: 'film' };
  if (sel.kind === 'scene') {
    return { kind: 'scene', scene: sel.id, index: p.film.scenes.indexOf(sel.id), length: parts(p, sel.id), params: p.film.params?.[sel.id] ?? {}, beats: clip(p, sel.id).cues };
  }
  return { kind: 'beat', scene: sel.id, beat: sel.cue, time: clip(p, sel.id).cues[sel.cue] };
}
