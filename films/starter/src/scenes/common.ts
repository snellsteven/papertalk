// Shared bits of the starter: an accent colour and a typewriter with a blinking cursor.
import { Ctx, FONT, RGB, TextOpts, WHITE, rgba, text } from 'papertalk/kit/3d';

export const ACCENT: RGB = [217, 119, 87];

/** Types `s` from time `t0` at `cps` characters a second, with a blinking cursor after it.
 *  Pure function of t: the same t always draws the same frame. */
export function typed(c: Ctx, s: string, x: number, y: number, t: number, t0: number, o: TextOpts & { cps?: number; cursor?: boolean } = {}) {
  if (t < t0 - 0.4) return;
  const n = Math.max(0, Math.min(s.length, Math.floor((t - t0) * (o.cps ?? 16))));
  const shown = s.slice(0, n);
  const size = o.size ?? 72;
  text(c, shown, x, y, { family: 'serif', size, c: WHITE, align: 'center', ...o });
  if (o.cursor === false) return;
  c.font = `${o.weight ?? 500} ${size}px ${FONT[o.family ?? 'serif']}`;
  const full = c.measureText(s).width;
  const part = c.measureText(shown).width;
  const cx = x - full / 2 + part + 10;
  const typing = n < s.length && t >= t0;
  const on = typing || Math.floor(t * 2.2) % 2 === 0;
  if (!on) return;
  c.fillStyle = rgba(ACCENT, o.a ?? 1);
  c.fillRect(cx, y - size * 0.78, 3, size * 0.95);
}
