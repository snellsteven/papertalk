# papertalk fork: films in code + the film editor

## Director mode

The user directs films from the editor (`editor/`, see `editor/README.md`) while talking to Claude in the chat.

Starting a session ("open the editor", "director mode", "let's edit the film"):
1. Start the editor in the background: `npm run editor` (or `FILM=<name> npm run editor`). It serves http://localhost:5199.
2. Open it in the preview pane beside the chat, so the user can see and drag things.

During the session:
- Before acting on "this", "here", "that scene", "now": read `films/<film>/.editor/selection.json`. It holds the
  selected scene or beat and the playhead (film seconds, scene, seconds into the scene).
- Timing, order, lengths, beats and scene settings live in `films/<film>/film.json` (`params`) and
  `films/<film>/voice/cues.json`. Edit those files; the open editor picks the change up live.
- Visual changes (colour, camera, motion, new elements) go in the scene code `films/<film>/src/scenes/sNN.ts`.
  When a value is likely to be tweaked again, move it into `params` and read it with `param('sNN', 'key', fallback)`
  so it appears in the inspector.
- A new scene: add `sNN.ts`, register it in `src/scenes/index.ts`, add it to `film.json` `scenes` and give it a
  clip in `cues.json` (`dur` and beat `cues`).
- Engine rules (docs/film.md): a frame is a pure function of its time; no `Math.random`, `Date` or state between
  frames; beats are cue names, never bare seconds.
- Check with `npx tsc --noEmit -p . && npx tsc --noEmit -p editor`.

## Git

- Push to the fork as the `snellsteven` GitHub account (not the active gh account): use
  `gh auth token --user snellsteven` for the push credential, and commit as snellsteven.
- Work on the `starter-film` branch; `main` mirrors upstream (AmirMakir/papertalk).
