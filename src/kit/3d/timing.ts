// Cue-driven timing. The voice sets the clock: each scene is one voice clip, and every beat in a scene is
// written as the time a word is said, read from `voice/cues.json`. A new take only needs a new cues.json.
//
//   film.json        { "fps": 30, "breath": 0.6, "scenes": ["s01", "s02", …], "lead": { "s01": 0.5 }, "tail": { "s13": 2.4 } }
//   voice/cues.json  { "s01": { "dur": 5.77, "cues": { "diamond of spacetime": 1.0, "proposes": 3.4 } }, … }
//
// A scene lasts lead + clip + breath seconds (tail instead of breath where a scene holds longer, an end card);
// its clip starts at `lead`. `cue(id, word)` is the time, in seconds into the scene, at which that word starts.
// scripts/film.mjs reads the same two files, so the voice track, the review and the picture always agree.

export type Clip = { dur: number; cues: Record<string, number | null> };
export type FilmSpec = {
  /** the scenes, in film order; each one has voice/<id>.wav */
  scenes: string[];
  fps?: number;
  /** seconds of picture after each clip (0.6) */
  breath?: number;
  /** picture before the voice starts, per scene, seconds */
  lead?: Record<string, number>;
  /** picture after the voice ends, where a scene needs more than a breath */
  tail?: Record<string, number>;
  /** frames of crossfade at each cut (12) and of the fade to black at the end (15) */
  crossfade?: number;
  endFade?: number;
  /** strength of the film grain, 0..1 (0.9) */
  grain?: number;
  /** read by scripts/film.mjs review: the cue words to grab a frame at, per scene (default: every cue) */
  review?: Record<string, string[]>;
  /** read by scripts/film.mjs review: [scene, seconds] where a 10 s stretch is re-encoded at 2 Mbit/s */
  x2m?: (string | number)[][];
  /** per-scene settings a scene reads with T.param(id, key, fallback): on-screen words, colours, speeds.
   *  They live here, not in the scene code, so the editor's inspector can change them. */
  params?: Record<string, Record<string, string | number | boolean>>;
};

export function makeTiming(film: FilmSpec, cuesJson: unknown) {
  const CUES = cuesJson as Record<string, Clip>;
  const IDS = film.scenes;
  const FPS = film.fps ?? 30;
  const BREATH = film.breath ?? 0.6;
  for (const id of IDS) if (!CUES[id] || typeof CUES[id].dur !== 'number') throw new Error(`cues.json has no clip length for scene "${id}"`);

  const lead = (id: string) => film.lead?.[id] ?? 0;
  /** scene length in seconds */
  const sceneSec = (id: string) => lead(id) + CUES[id].dur + (film.tail?.[id] ?? BREATH);
  const sceneFrames = (id: string) => Math.round(sceneSec(id) * FPS);
  /** clip length in seconds */
  const clipSec = (id: string) => CUES[id].dur;
  /** time (seconds into the scene) at which a cue word starts; a missing cue stops the render */
  const cue = (id: string, name: string): number => {
    const v = CUES[id]?.cues?.[name];
    if (v === undefined || v === null) throw new Error(`no cue "${name}" in ${id} (voice/cues.json)`);
    return lead(id) + v;
  };
  /** the cue function of one scene: const cue = cuesOf('s03'); cue('the corner') */
  const cuesOf = (id: string) => (name: string) => cue(id, name);

  /** where each scene starts in the whole film (frames) */
  const STARTS: number[] = [];
  let acc = 0;
  for (const id of IDS) {
    STARTS.push(acc);
    acc += sceneFrames(id);
  }
  const FILM_FRAMES = acc;

  return {
    IDS,
    FPS,
    BREATH,
    STARTS,
    FILM_FRAMES,
    lead,
    sceneSec,
    sceneFrames,
    clipSec,
    cue,
    cuesOf,
    crossfade: film.crossfade ?? 12,
    endFade: film.endFade ?? 15,
    grain: film.grain ?? 0.9,
  };
}
export type Timing = ReturnType<typeof makeTiming>;

/** Timing that can be swapped while the page runs, for the editor. The film's timing.ts exports one:
 *
 *    export const T = liveTiming(film, cues);   export const cuesOf = T.cuesOf;
 *
 *  Scenes keep writing `const cue = cuesOf('s03')` at module level: the cue function reads the current timing
 *  each time it is called, so after `T.set(film, cues)` every scene follows the new beats with no reload.
 *  A render (Remotion CLI) never calls set(), so it sees exactly film.json and cues.json. */
export function liveTiming(film: FilmSpec, cuesJson: unknown) {
  let spec = film;
  let cur = makeTiming(film, cuesJson);
  const listeners = new Set<() => void>();
  return {
    current: () => cur,
    spec: () => spec,
    set(f: FilmSpec, c: unknown) {
      spec = f;
      cur = makeTiming(f, c);
      listeners.forEach((l) => l());
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    cuesOf: (id: string) => (name: string) => cur.cue(id, name),
    /** a scene setting from film.json "params", or the fallback when it is not set */
    param<V extends string | number | boolean>(id: string, key: string, fallback: V): V {
      const v = spec.params?.[id]?.[key];
      return (v === undefined ? fallback : v) as V;
    },
  };
}
export type LiveTiming = ReturnType<typeof liveTiming>;
