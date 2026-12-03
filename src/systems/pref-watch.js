// @ts-check
// One preference followed while the game runs. A host that applies a preference live asks `changed()` once a frame.
// The preferences' change counter (uiPrefs.js prefsGeneration) moves on a write of any key, so the value is read again
// only when the counter moved, and `changed()` is true only when this key's value differs from the last one seen.
import { getPref, prefsGeneration } from './uiPrefs.js';

/**
 * @typedef {object} PrefWatch
 * @property {() => boolean} changed True once for each new value of the key; false on every other call.
 * @property {() => unknown} value The value last seen.
 */

/**
 * @param {string} key the preference's key
 * @param {(key: string) => unknown} [read] how the value is read (tests hand in a fake)
 * @param {() => number} [generation] the change counter (tests hand in a fake)
 * @returns {PrefWatch}
 */
export function watchPref(key, read = getPref, generation = prefsGeneration) {
  let seenGeneration = generation();
  let seenValue = read(key);
  return {
    changed() {
      const now = generation();
      if (now === seenGeneration) return false;
      seenGeneration = now;
      const value = read(key);
      if (Object.is(value, seenValue)) return false;
      seenValue = value;
      return true;
    },
    value: () => seenValue,
  };
}
