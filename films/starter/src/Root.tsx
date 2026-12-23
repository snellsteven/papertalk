// Compositions S01 … S03, Keys, Pick and Film (src/kit/3d/Stage.tsx), drawn from the scenes below.
import { makeFilm } from 'papertalk/kit/3d';
import { SCENES } from './scenes';
import { T } from './timing';

export const { Root } = makeFilm({ scenes: SCENES, timing: T.current() });
