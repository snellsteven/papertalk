// 2. THE SEA. A WebGL ocean that obeys what is typed: "the sea." -> "make it night." -> "a storm." -> "stop."
// The shader gets time, night and storm as uniforms; every one is a function of t, so frames stay pure.
import { SceneDef, drawFrag, ease, sstep, window4 } from 'papertalk/kit/3d';
import { cuesOf, param } from '../timing';
import { typed } from './common';

const cue = cuesOf('s02');

const FRAG = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 R;
uniform float T, NIGHT, STORM, FLASH;

float h(vec2 p){
  float a = 1.0 + 1.8*STORM, w = 0.0;
  w += a*0.30*sin(p.x*0.35 + T*1.1) * cos(p.y*0.27 + T*0.8);
  w += a*0.15*sin(p.x*0.9 - p.y*0.6 + T*1.9);
  w += a*0.06*sin(p.x*2.3 + p.y*1.7 - T*3.1);
  w += 0.025*sin(p.x*6.1 - p.y*5.3 + T*4.7);
  return w;
}
vec3 nrm(vec2 p){
  float e = 0.05;
  return normalize(vec3(h(p-vec2(e,0.))-h(p+vec2(e,0.)), 2.0*e, h(p-vec2(0.,e))-h(p+vec2(0.,e))));
}
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }

void main(){
  vec2 uv = (gl_FragCoord.xy - 0.5*R) / R.y;
  vec3 ro = vec3(0.0, 2.2, T*1.5);
  vec3 rd = normalize(vec3(uv.x, uv.y - 0.12, 1.2));
  vec3 sunDir = normalize(vec3(0.0, mix(0.06, 0.28, NIGHT), 1.0));

  vec3 dayTop = vec3(0.35,0.55,0.85), dayHor = vec3(1.0,0.72,0.45);
  vec3 ngtTop = vec3(0.01,0.02,0.05), ngtHor = vec3(0.06,0.09,0.16);
  vec3 top = mix(dayTop, ngtTop, NIGHT), hor = mix(dayHor, ngtHor, NIGHT);
  top = mix(top, vec3(0.015,0.018,0.025), STORM*0.9);
  hor = mix(hor, vec3(0.05,0.06,0.07), STORM*0.9);

  vec3 col;
  if (rd.y > 0.0) {
    col = mix(hor, top, pow(rd.y*2.0, 0.6));
    float d = max(dot(rd, sunDir), 0.0);
    vec3 disc = mix(vec3(1.0,0.85,0.6), vec3(0.95,0.95,1.0), NIGHT);
    col += disc * (pow(d, mix(900.0, 2500.0, NIGHT))*3.0 + pow(d, 12.0)*0.25*(1.0-NIGHT)) * (1.0 - STORM);
  } else {
    float t = -ro.y / rd.y;
    vec3 p = ro + rd*t;
    vec3 n = nrm(p.xz);
    vec3 r = reflect(rd, n);
    float fres = pow(1.0 - max(dot(-rd, n), 0.0), 4.0);
    vec3 sky = mix(hor, top, clamp(r.y*2.0, 0.0, 1.0));
    vec3 deep = mix(vec3(0.02,0.12,0.18), vec3(0.005,0.01,0.025), NIGHT);
    col = mix(deep, sky, 0.15 + 0.85*fres);
    float spec = pow(max(dot(r, sunDir), 0.0), 220.0);
    col += spec * mix(vec3(1.2,0.9,0.6), vec3(0.8,0.85,1.0), NIGHT) * 2.0 * (1.0 - STORM*0.7);
    col = mix(col, hor, 1.0 - exp(-t*0.012));
  }
  // rain streaks
  if (STORM > 0.0) {
    vec2 q = gl_FragCoord.xy / R.y * vec2(90.0, 6.0) + vec2(0.0, T*28.0);
    vec2 id = floor(q);
    float drop = step(0.93, hash(id)) * smoothstep(0.0, 0.5, fract(q.y)) * (1.0 - fract(q.y));
    col += drop * 0.18 * STORM;
  }
  col += FLASH * vec3(0.75,0.8,1.0) * (0.4 + 0.6*uv.y + 0.4);
  col = pow(col, vec3(0.92));
  o = vec4(col, 1.0);
}`;

export const s02: SceneDef = {
  id: 's02',
  key: 6.2,
  usesGL: true,
  paint: ({ c, t, gl }) => {
    const night = ease(sstep(cue('make it night') + 0.6, cue('make it night') + 2.0, t));
    const storm = ease(window4(cue('a storm') + 0.4, cue('a storm') + 1.4, cue('stop') + 0.5, cue('stop') + 1.3, t));
    // two lightning flashes at fixed times, so every render is identical
    const f1 = window4(cue('a storm') + 1.3, cue('a storm') + 1.35, cue('a storm') + 1.4, cue('a storm') + 1.7, t);
    const f2 = window4(cue('a storm') + 1.9, cue('a storm') + 1.93, cue('a storm') + 1.97, cue('a storm') + 2.3, t);
    const speed = param('s02', 'waveSpeed', 1);
    const flash = param('s02', 'lightning', true) ? Math.max(f1, f2 * 0.7) : 0;
    drawFrag(gl!, 'ocean', FRAG, { R: [1920, 1080], T: t * speed, NIGHT: night, STORM: storm, FLASH: flash });

    const lines: [string, string][] = [
      [param('s02', 'line1', 'the sea.'), 'the sea'],
      [param('s02', 'line2', 'make it night.'), 'make it night'],
      [param('s02', 'line3', 'a storm.'), 'a storm'],
      [param('s02', 'line4', 'stop.'), 'stop'],
    ];
    // a soft shadow keeps white type readable over a bright sky
    c.shadowColor = 'rgba(0,0,0,0.55)';
    c.shadowBlur = 24;
    lines.forEach(([s, k], i) => {
      const t0 = cue(k);
      const next = i + 1 < lines.length ? cue(lines[i + 1][1]) : Infinity;
      const a = 1 - sstep(next - 0.35, next - 0.05, t);
      if (t < next) typed(c, s, 960, 760, t, t0, { size: 64, a, cps: 14 });
    });
  },
};
