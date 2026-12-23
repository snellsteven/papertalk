import { makeTiming } from 'papertalk/kit/3d';
import cues from '../voice/cues.json';
import film from '../film.json';

export const T = makeTiming(film, cues);
export const cuesOf = T.cuesOf;
