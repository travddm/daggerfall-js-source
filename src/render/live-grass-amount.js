// @ts-check
// The Grass row's amount, applied while the game runs. The world host builds its grass renderer only when the game
// starts with grass on, so the amount is live only when that renderer exists; from Off at the start it still waits for
// the next start. A change drops the grass field (the host's `onChange`), and the host builds a new field at the new
// amount, a cell or two a frame, as it does after a teleport. Off stops the field's walk and its draw.
import { watchPref } from '../systems/pref-watch.js';
import { LAB_GRASS } from './labGrass.js';

export const GRASS_AMOUNT_PREF = 'grassDensity';

/** The row's stored value as a share of the lab's field, 0 to 1; anything that is not a number is none. @param {unknown} stored */
export function grassShare(stored) {
  return Math.max(0, Math.min(1, Number(stored) || 0));
}

/**
 * @typedef {object} LiveGrassAmount
 * @property {() => boolean} growsThisFrame Once a frame: follows the row, and answers whether any grass grows.
 * @property {() => number} share The row's share of the lab's field, 0 to 1.
 * @property {() => number} density The field's density in the lab's units (LAB_GRASS.density at Full).
 */

/**
 * @param {{ onChange?: () => void, watch?: import('../systems/pref-watch.js').PrefWatch }} deps
 *   `onChange` runs on the frame the amount changes, before the frame's grass.
 * @returns {LiveGrassAmount}
 */
export function createLiveGrassAmount({ onChange = () => {}, watch = watchPref(GRASS_AMOUNT_PREF) } = {}) {
  let share = grassShare(watch.value());
  return {
    growsThisFrame() {
      if (watch.changed()) {
        share = grassShare(watch.value());
        onChange();
      }
      return share > 0;
    },
    share: () => share,
    density: () => share * LAB_GRASS.density,
  };
}
