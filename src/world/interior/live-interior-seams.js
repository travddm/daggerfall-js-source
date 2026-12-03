// @ts-check
// The Close interior gaps row, applied while the game runs, from the next building the player enters.
//
// The doors and the slit fill are read at each building already (scenes/interiorContext.js). The wall models are built
// once and kept in the data pipeline's shared cache, which every building of the same kit reuses. So when the row has
// changed and a building or a dungeon is about to be built:
// 1. If another building or dungeon still stands, nothing happens yet: no model in use is freed under a draw.
// 2. The patch forgets its reading, so a model built from now on reads the new value.
// 3. The buildings and dungeons the pipeline keeps warm for a step back inside are dropped. The kit walls only they held
//    are freed, and the new building builds its walls again under the new value.
// The building the player stands in when the row changes keeps its walls until the player leaves it.
import { watchPref } from '../../systems/pref-watch.js';
import { INTERIOR_SEAMS_PREF } from '../../systems/interior-seams-row.ts';
import { PLACES_KEPT } from '../../scenes/placeHolds.js';
import { forgetInteriorModelPatches } from './interior-model-patches.js';

/** The kinds of place a kit wall can stand in. */
const INDOOR_KINDS = Object.freeze(['interior', 'dungeon']);

/**
 * The part of the data pipeline this reads and drives.
 * @typedef {object} PlaceCache
 * @property {(kind: string, key: any) => any} holdPlace
 * @property {(kind: string, n: number) => void} keepPlaces
 * @property {() => { liveBy?: Record<string, number> }} placeStats
 */

/**
 * Makes the pipeline's `holdPlace` apply a changed Close interior gaps row before a building or a dungeon is built.
 * Answers the same pipeline.
 * @template {PlaceCache} P
 * @param {P} pipeline
 * @param {{ watch?: import('../../systems/pref-watch.js').PrefWatch, forget?: () => void,
 *   kept?: Record<string, number> }} [deps]
 * @returns {P}
 */
export function followInteriorSeams(
  pipeline,
  { watch = watchPref(INTERIOR_SEAMS_PREF), forget = forgetInteriorModelPatches, kept = PLACES_KEPT } = {},
) {
  let waiting = false;
  const indoorPlaceStands = () => {
    const liveBy = pipeline.placeStats().liveBy ?? {};
    return INDOOR_KINDS.some((kind) => (liveBy[kind] ?? 0) > 0);
  };
  const holdPlace = pipeline.holdPlace;
  pipeline.holdPlace = (kind, key) => {
    if (INDOOR_KINDS.includes(kind)) {
      if (watch.changed()) waiting = true;
      if (waiting && !indoorPlaceStands()) {
        forget();
        for (const indoorKind of INDOOR_KINDS) {
          pipeline.keepPlaces(indoorKind, 0);
          pipeline.keepPlaces(indoorKind, kept[indoorKind] ?? 0);
        }
        waiting = false;
      }
    }
    return holdPlace(kind, key);
  };
  return pipeline;
}
