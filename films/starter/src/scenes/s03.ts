// 3. THE REEL. A strip of panels sweeps past an orbiting camera, depth-sorted, then the end card types out.
import { SceneDef, V3, WHITE, ease, lerp, mixc, orbit, poly3, rgba, sstep, text } from 'papertalk/kit/3d';
import { cuesOf, param } from '../timing';
import { ACCENT, typed } from './common';

const cue = cuesOf('s03');

export const s03: SceneDef = {
  id: 's03',
  key: 2.0,
  paint: ({ c, t }) => {
    const N = Math.max(1, Math.round(param('s03', 'panels', 14)));
    const end = sstep(cue('end card') - 0.6, cue('end card'), t);
    const strip = 1 - end;
    if (strip > 0.001) {
      const cam = orbit([0, 0, 0], lerp(-55, 25, ease(t / cue('end card'))), 12, 11, 32);
      const slide = t * 0.9;
      type Q = { pts: V3[]; depth: number; i: number };
      const quads: Q[] = [];
      for (let i = 0; i < N; i++) {
        const x = (i - N / 2) * 1.25 + slide - 4;
        const z = Math.sin(i * 0.9) * 0.4;
        const pts: V3[] = [[x - 0.5, -0.7, z], [x + 0.5, -0.7, z], [x + 0.5, 0.7, z], [x - 0.5, 0.7, z]];
        const depth = pts.reduce((d, p) => d + cam.project(p)[2], 0) / 4;
        quads.push({ pts, depth, i });
      }
      quads.sort((a, b) => b.depth - a.depth); // far first
      for (const q of quads) {
        const tint = mixc([40, 44, 52], ACCENT, (q.i % 4 === 0 ? 0.85 : 0.15));
        poly3(c, cam, q.pts, rgba(tint, 0.85 * strip));
        // a thin frame round each panel
        const p = q.pts.map((v) => cam.project(v));
        c.strokeStyle = rgba(WHITE, 0.5 * strip);
        c.lineWidth = 1.5;
        c.beginPath();
        p.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y)));
        c.closePath();
        c.stroke();
      }
    }
    if (end > 0) {
      typed(c, param('s03', 'endCard', 'this edit is code.'), 960, 540, t, cue('end card') + 0.2, { size: 72, a: end, cps: 16 });
      text(c, param('s03', 'credit', 'starter film · papertalk engine · Remotion'), 960, 640, { family: 'body', size: 26, a: end * sstep(cue('end card') + 1.6, cue('end card') + 2.2, t), c: WHITE });
    }
  },
};
