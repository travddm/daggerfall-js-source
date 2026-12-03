// @ts-check
// A mod's sky whose dials (its fog density, its pixel snow) change in the settings window while the game runs. The mod
// reads them once, when it starts; this follows the mod settings' change counter and hands the sky the dials again.
// The fog reaches the frame through the sky controller's live `fogSettings`; the falling snow is told through
// `onPixelSnow`, because the host builds its precipitation renderer with the snow it read at boot.
import { modSettingsGeneration } from '../systems/modSettings.js';

/**
 * @typedef {object} DialSky
 * @property {(settings: object) => boolean} applySettings takes the dials, answers whether the pixel snow changed
 * @typedef {object} LiveSkyDials
 * @property {() => boolean} follow asked each sky frame; answers whether the dials were read again
 * @property {(listener: () => void) => void} onPixelSnow called after a change of the pixel snow
 */

/**
 * @param {{ sky: DialSky | null, readDials: () => object, generation?: () => number }} options
 * @returns {LiveSkyDials}
 */
export function createLiveSkyDials({ sky, readDials, generation = modSettingsGeneration }) {
  let seenGeneration = generation();
  /** @type {Array<() => void>} */
  const listeners = [];
  return {
    follow() {
      if (!sky) return false;
      const now = generation();
      if (now === seenGeneration) return false;
      seenGeneration = now;
      const snowChanged = sky.applySettings(readDials());
      if (snowChanged) for (const listener of listeners) listener();
      return true;
    },
    onPixelSnow(listener) {
      listeners.push(listener);
    },
  };
}
