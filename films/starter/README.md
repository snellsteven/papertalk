# Starter film

A 20-second film made in code on papertalk's engine (`src/kit/3d`, see `docs/film.md`). Three scenes, one technique each:

| Scene | Technique | File |
|---|---|---|
| s01 | Typed text with a blinking cursor, a title that tracks in | `src/scenes/s01.ts` |
| s02 | A WebGL2 ocean shader whose uniforms (night, storm, lightning) follow typed commands | `src/scenes/s02.ts` |
| s03 | A strip of 3D panels, depth-sorted under an orbiting camera, then an end card | `src/scenes/s03.ts` |

```bash
npm run starter:studio   # live preview in the browser, scrub the timeline
npm run starter:render   # out/starter.mp4 (picture only)
```

Timing lives in `voice/cues.json`: each scene's length and the beat times. It is silent for now. To add a voice,
record one clip per scene as `voice/<id>.wav`, put its word times in `cues.json`, and follow docs/film.md from step 3.

Rule of the engine: a frame is a pure function of its time. No `Math.random`, no `Date`, no state between frames.
