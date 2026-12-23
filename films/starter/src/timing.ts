// The film's clock, live: film.json (order, lengths, params) and voice/cues.json (beat times).
// Renders read the files as they are; the editor swaps them while it runs with T.set(film, cues).
import { FilmSpec, liveTiming } from 'papertalk/kit/3d';
import cues from '../voice/cues.json';
import film from '../film.json';

export const T = liveTiming(film as FilmSpec, cues);
export const cuesOf = T.cuesOf;
export const param = T.param;
