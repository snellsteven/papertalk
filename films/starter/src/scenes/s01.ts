// 1. HELLO. "hi." types out on black, then a title rises with its letters drawing together.
import { SceneDef, WHITE, ease, lerp, sstep, text } from 'papertalk/kit/3d';
import { cuesOf, param } from '../timing';
import { ACCENT, typed } from './common';

const cue = cuesOf('s01');

export const s01: SceneDef = {
  id: 's01',
  key: 3.2,
  paint: ({ c, t }) => {
    const TITLE = param('s01', 'title', 'Made in code');
    const out = sstep(cue('title') - 0.3, cue('title'), t);
    typed(c, param('s01', 'greeting', 'hi.'), 960, 560, t, cue('hi'), { size: 96, a: 1 - out, cps: 8 });

    const k = ease(sstep(cue('title'), cue('title') + 1.2, t));
    if (k <= 0) return;
    text(c, TITLE, 960, lerp(600, 560, k), { family: 'serif', size: 130, weight: 500, c: WHITE, a: k, track: lerp(40, 2, k) });
    // an accent rule that grows under the title
    const w = 520 * ease(sstep(cue('title') + 0.6, cue('title') + 1.6, t));
    c.fillStyle = `rgba(${ACCENT.join(',')},${k})`;
    c.fillRect(960 - w / 2, 610, w, 3);
  },
};
