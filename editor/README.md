# Film editor

A timeline editor for films made in code (`docs/film.md`), built to sit beside a chat with Claude: you move
things with the mouse, Claude changes what the mouse can't reach, and both edit the same two files.

```bash
npm run editor                 # http://localhost:5199, opens films/starter
FILM=<name> npm run editor     # another film in films/ or examples/ (its timing.ts must use liveTiming)
```

## What it does

| Part | What you can do |
|---|---|
| Player | The film's own scenes through papertalk's Stage, the same frames a render makes. Space plays, ←/→ step a frame (⇧ ten). |
| Scenes track | Drag a scene to reorder it. Drag its right edge to change its length (a scene with a voice clip changes its hold, a silent one its own length). |
| Beats track | Drag a beat to retime it. It snaps to frames, and to the playhead within 6 px. |
| Inspector | Film: breath, crossfade, fade out, grain. Scene: lead, hold, its settings (`params`), its beats, add a beat at the playhead. Beat: rename, retime, delete. |
| Undo | ⌘Z / ⇧⌘Z, 100 steps. A drag is one step. An edit from disk is one step too. |
| Render MP4 | Renders the film to `out/<film>.mp4` in the background. |

## Director mode: the editor and the chat

- **Everything is two files.** The editor saves every change to the film's `film.json` and `voice/cues.json`.
  Claude edits the same files, or the scene code. An outside edit shows up in the editor at once ("Updated from
  disk") without losing the playhead or selection. A change to scene code reloads the page and restores both.
- **"This" has a meaning.** What you select and where the playhead stands is written to
  `<film>/.editor/selection.json` (git-ignored). Select a scene and say "make this darker", or put the playhead on
  a moment and say "start the storm here": Claude reads that file first.
- **Settings are data.** A scene reads its words, numbers and switches with `param('s02', 'waveSpeed', 1)`; their
  values live in `film.json` under `params`, so they appear in the inspector. Anything still hard-coded in a
  scene can be pulled out the same way.

## How it is built

```
editor/
  vite.config.ts      dev server + the editor's API (project, selection, render) and the file watcher
  src/model.ts        the project (film.json + cues.json) and every edit, as pure functions
  src/Timeline.tsx    ruler, scenes track, beats track, drags with a draft and one commit
  src/Inspector.tsx   settings of what is selected
  src/App.tsx         player, undo, saving, the selection file, keys, render
```

The kit gained `liveTiming()` (`src/kit/3d/timing.ts`): timing that can be swapped while the page runs, so a
timing change replays at once with no reload. CLI renders never swap it, so they read the files as they are.

The timeline is written from scratch. Its interactions follow the usual editor conventions (as in OpenCut and
FreeCut, both MIT), but no code was copied from any editor.
