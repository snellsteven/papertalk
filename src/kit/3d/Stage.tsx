// The stage a film made in code plays on, and the compositions that come with it.
//
//   export const Root = makeFilm({ scenes: SCENES, timing: makeTiming(film, cues) }).Root;
//
// Every scene is a paint function of its own time: paint({ c, t, D, frame, gl }) draws the frame at t seconds into
// the scene, on a black 1920×1080 canvas. It must not keep state between frames or read a clock: Remotion renders
// frames out of order and in several tabs at once, so a frame has to be a pure function of the frame number.
// The stage paints synchronously, crossfades at every cut, fades to black at the end and lays grain over all.
//
// Compositions: S01, S02 … (one per scene, its length from the voice), Keys (frame i = the key still of scene i+1),
// Pick (any [scene, seconds] list, --props='{"picks":[["s04",10.7]]}') and Film (all scenes, picture only; the
// voice is muxed in afterwards by scripts/film.mjs).
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AbsoluteFill, Composition, continueRender, delayRender, getInputProps, useCurrentFrame } from 'remotion';
import { H, W } from './cam';
import { Ctx, clear, grain } from './draw';
import { fontsReady } from './fonts';
import type { Timing } from './timing';

export type SceneCtx = {
  c: Ctx;
  /** seconds into the scene */
  t: number;
  /** scene length, seconds */
  D: number;
  /** frame number of the composition (grain, noise) */
  frame: number;
  /** the WebGL canvas under the 2D one, for scenes that set usesGL */
  gl: HTMLCanvasElement | null;
};
export type SceneDef = {
  id: string;
  /** the most telling moment, seconds into the scene: the key still that is reviewed before the full render */
  key: number;
  paint: (s: SceneCtx) => void;
  /** the scene draws a shader on `gl` (blackHole, drawFrag); its 2D canvas is laid over it */
  usesGL?: boolean;
};

export type Mode = { kind: 'scene'; id: string } | { kind: 'film' } | { kind: 'keys' } | { kind: 'pick' };
type Pick = [string, number];
type Shot = { id: string; t: number };

const makeCanvas = () => {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  return c;
};

export function makeFilm({ scenes, timing }: { scenes: Record<string, SceneDef>; timing: Timing }) {
  const { IDS, FPS, STARTS, FILM_FRAMES, sceneSec, sceneFrames } = timing;
  for (const id of IDS) if (!scenes[id]) throw new Error(`film.json lists scene "${id}", but there is no scene code for it`);
  // getInputProps is for CLI renders; in the editor's Player there are no input props
  let inputProps: { picks?: Pick[] } = {};
  try {
    inputProps = getInputProps() as { picks?: Pick[] };
  } catch {
    inputProps = {};
  }
  const PICKS: Pick[] = (inputProps.picks ?? [[IDS[0], 0]]) as Pick[];
  const XF = timing.crossfade;
  const END_FADE = timing.endFade;

  function locate(mode: Mode, frame: number): { shots: Shot[]; mix: number; fade: number } {
    if (mode.kind === 'scene') return { shots: [{ id: mode.id, t: frame / FPS }], mix: 0, fade: 1 };
    if (mode.kind === 'keys') {
      const id = IDS[Math.min(IDS.length - 1, frame)];
      return { shots: [{ id, t: scenes[id].key }], mix: 0, fade: 1 };
    }
    if (mode.kind === 'pick') {
      const p = PICKS[Math.min(PICKS.length - 1, frame)];
      return { shots: [{ id: p[0], t: p[1] }], mix: 0, fade: 1 };
    }
    let i = 0;
    while (i + 1 < STARTS.length && STARTS[i + 1] <= frame) i++;
    const fade = Math.min(1, (FILM_FRAMES - 1 - frame) / END_FADE);
    const at = (k: number): Shot => ({ id: IDS[k], t: (frame - STARTS[k]) / FPS });
    const half = XF / 2;
    const ramp = (x: number) => {
      const u = Math.min(1, Math.max(0, x));
      return u * u * (3 - 2 * u);
    };
    // just after a cut: the previous scene runs on a few frames under the new one
    if (XF > 0 && i > 0 && frame - STARTS[i] < half) return { shots: [at(i - 1), at(i)], mix: ramp((frame - STARTS[i] + half + 0.5) / XF), fade };
    // just before a cut: the next scene already starts to show
    if (XF > 0 && i + 1 < STARTS.length && STARTS[i + 1] - frame <= half) return { shots: [at(i), at(i + 1)], mix: ramp((frame - STARTS[i + 1] + half + 0.5) / XF), fade };
    return { shots: [at(i)], mix: 0, fade };
  }

  /** One visible 2D canvas. Scenes paint into it (or into buffers that are then crossfaded); a hidden WebGL canvas
   *  serves the scenes that need a shader and is composited under their 2D layer. */
  const Stage: React.FC<{ mode: Mode }> = ({ mode }) => {
    const frame = useCurrentFrame();
    const ref = useRef<HTMLCanvasElement>(null);
    const glRef = useRef<HTMLCanvasElement>(null);
    const bufs = useRef<{ a: HTMLCanvasElement; b: HTMLCanvasElement; o: HTMLCanvasElement } | null>(null);
    const [ready, setReady] = useState(false);
    const [handle] = useState(() => delayRender('fonts'));
    useEffect(() => {
      fontsReady.then(() => setReady(true));
    }, []);
    useLayoutEffect(() => {
      if (!ready) return;
      if (!bufs.current) bufs.current = { a: makeCanvas(), b: makeCanvas(), o: makeCanvas() };
      const B = bufs.current;
      const reset = (x: Ctx) => {
        x.setTransform(1, 0, 0, 1, 0, 0);
        x.globalAlpha = 1;
        x.globalCompositeOperation = 'source-over';
        x.setLineDash([]);
      };
      const renderInto = (target: Ctx, s: Shot) => {
        const def = scenes[s.id];
        reset(target);
        clear(target);
        if (def.usesGL) {
          const oc = B.o.getContext('2d')!;
          reset(oc);
          oc.clearRect(0, 0, W, H);
          def.paint({ c: oc, t: s.t, D: sceneSec(s.id), frame, gl: glRef.current });
          reset(oc);
          target.drawImage(glRef.current!, 0, 0, W, H);
          target.drawImage(B.o, 0, 0);
        } else {
          def.paint({ c: target, t: s.t, D: sceneSec(s.id), frame, gl: null });
        }
        reset(target);
      };
      const main = ref.current!.getContext('2d')!;
      const { shots, mix, fade } = locate(mode, frame);
      if (shots.length === 1) renderInto(main, shots[0]);
      else {
        const ca = B.a.getContext('2d')!, cb = B.b.getContext('2d')!;
        renderInto(ca, shots[0]);
        renderInto(cb, shots[1]);
        reset(main);
        clear(main);
        main.drawImage(B.a, 0, 0);
        main.globalAlpha = mix;
        main.drawImage(B.b, 0, 0);
        reset(main);
      }
      if (fade < 1) {
        main.fillStyle = `rgba(0,0,0,${1 - Math.max(0, fade)})`;
        main.fillRect(0, 0, W, H);
      }
      if (timing.grain > 0) grain(main, frame, timing.grain);
      continueRender(handle);
    }, [frame, ready, mode, handle]);
    return (
      <AbsoluteFill style={{ background: '#000' }}>
        <canvas ref={glRef} width={W} height={H} style={{ display: 'none' }} />
        <canvas ref={ref} width={W} height={H} style={{ position: 'absolute', width: W, height: H }} />
      </AbsoluteFill>
    );
  };

  const Root: React.FC = () => (
    <>
      {IDS.map((id) => (
        <Composition key={id} id={id.toUpperCase()} component={Stage} durationInFrames={sceneFrames(id)} fps={FPS} width={W} height={H} defaultProps={{ mode: { kind: 'scene' as const, id } as Mode }} />
      ))}
      <Composition id="Keys" component={Stage} durationInFrames={IDS.length} fps={FPS} width={W} height={H} defaultProps={{ mode: { kind: 'keys' as const } as Mode }} />
      <Composition id="Pick" component={Stage} durationInFrames={PICKS.length} fps={FPS} width={W} height={H} defaultProps={{ mode: { kind: 'pick' as const } as Mode }} />
      <Composition id="Film" component={Stage} durationInFrames={FILM_FRAMES} fps={FPS} width={W} height={H} defaultProps={{ mode: { kind: 'film' as const } as Mode }} />
    </>
  );

  return { Stage, Root, locate };
}
