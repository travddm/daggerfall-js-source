// @ts-check
// The Water quality row, applied while the game runs. Simple draws the water with no copy of what lies under it and no
// ripple field; Full draws both. The renderer reads `waterSimple` each frame, and the ripple field reaches the water
// only when a host hands it over that frame, so the row takes effect on the next frame after a change. The field is
// built the first time Full is chosen, so a game started on Simple pays for it only if the player turns Full on.
import { watchPref } from '../../systems/pref-watch.js';
import { createRipples, createRippleStir } from './waterRipples.js';

export const WATER_QUALITY_PREF = 'waterQuality';

/** @typedef {ReturnType<typeof createRippleStir>} RippleStir */

/**
 * @typedef {object} LiveRippleStir
 * @property {(dt: number, x: number, z: number) => void} begin Starts a frame; the row is read here.
 * @property {RippleStir['stir']} stir
 * @property {(dt: number) => number} end
 * @property {ReturnType<typeof createRipples> | null} field The field to hand the renderer this frame, or null on Simple.
 */

/**
 * The hosts' ripple stir, following the Water quality row. Null when the enhanced water is off: then there is no
 * water for the row to change.
 * @param {{ renderer: { waterSimple: boolean }, waterOn: boolean, makeStir?: () => RippleStir,
 *   watch?: import('../../systems/pref-watch.js').PrefWatch }} deps
 * @returns {LiveRippleStir | null}
 */
export function createLiveRippleStir({
  renderer,
  waterOn,
  makeStir = () => createRippleStir(createRipples()),
  watch = watchPref(WATER_QUALITY_PREF),
}) {
  renderer.waterSimple = watch.value() === 'simple';
  if (!waterOn) return null;
  /** @type {RippleStir | null} */
  let fullStir = renderer.waterSimple ? null : makeStir();
  /** @type {RippleStir | null} */
  let active = fullStir;
  return {
    begin(dt, x, z) {
      if (watch.changed()) {
        renderer.waterSimple = watch.value() === 'simple';
        if (!renderer.waterSimple && !fullStir) fullStir = makeStir();
        active = renderer.waterSimple ? null : fullStir;
      }
      active?.begin(dt, x, z);
    },
    stir(key, pos, swimming, nowMs, force, minSpeed) {
      active?.stir(key, pos, swimming, nowMs, force, minSpeed);
    },
    end(dt) {
      return active ? active.end(dt) : 0;
    },
    get field() {
      return active ? active.field : null;
    },
  };
}
