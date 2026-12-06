// @ts-check
// Three town looks a player can change while the game runs: the open city gates, the windmills and the living world's
// townsfolk. A pixel reads each as it builds (world/city/cityGate.js gateMeshIds, the layout's windmills option and the
// town's population in scenes/pixelBuild.js), so a change
// rebuilds each standing town pixel that shows it, behind the view that stands (scenes/swapBehind.js). A pixel still
// building when the setting moved may have read the old value, so it is built again once it stands. Daggerfall Unity
// sets the first two before play and has no living world; applying them live adds to it and changes no rule.
import { getPref, prefsGeneration } from '../systems/uiPrefs.js';
import { WINDMILLS_KEY } from '../systems/features.js';
import { WINDMILL_MODEL_ID, windmillsFor } from '../world/rmbLayout.js';
import { LIVING_WORLD_KEY, livingWorldOn } from '../systems/livingWorld/livingSwitch.js';

/**
 * @typedef {{ px: number, py: number, cityGates?: unknown[], locBlocks?: Array<{ layout?: any, dfBlock?: { name: string, fromWorldData?: boolean } }> | null, population?: unknown }} BuiltPixel
 * @typedef {object} TownLookRow
 * @property {string} key the preference
 * @property {() => boolean} read its value as a build reads it
 * @property {(pixel: BuiltPixel) => boolean} shows whether a built pixel draws something the value changes
 * @typedef {object} TownLooksHost
 * @property {Map<string, BuiltPixel>} built the standing pixels, by "x,y" (a live getter)
 * @property {Map<string, unknown>} inFlight the pixels posted and not yet standing (a live getter)
 * @property {{ rebuild: (again: Array<{ px: number, py: number }>) => void, owes: (key: string) => boolean }} swap
 */

/** @param {BuiltPixel} pixel */
export const holdsCityGate = (pixel) => (pixel.cityGates?.length ?? 0) > 0;

/** A farm block of the windmills pack, or a town mod's block that places the mill's model in its own records. With
 *  the switch off, the first stands no mill and returns none, so it is found by its name; the second stands the
 *  classic model where the mill would be. @param {BuiltPixel} pixel */
export const holdsMill = (pixel) =>
  (pixel.locBlocks ?? []).some((block) => {
    const layout = block.layout;
    if ((layout?.windmills?.length ?? 0) > 0) return true;
    if (block.dfBlock && !block.dfBlock.fromWorldData && windmillsFor(block.dfBlock.name).length > 0) return true;
    return (layout?.models ?? []).some((model) => model.modelIdNum === WINDMILL_MODEL_ID);
  });

/** A pixel that stands a town's people: the living world's residents or the classic walkers, whichever it was built
 *  with. @param {BuiltPixel} pixel */
export const holdsTownsfolk = (pixel) => pixel.population != null;

/** @type {readonly TownLookRow[]} */
export const TOWN_LOOK_ROWS = Object.freeze([
  Object.freeze({ key: 'gateFloorHidden', read: () => getPref('gateFloorHidden') !== false, shows: holdsCityGate }),
  Object.freeze({ key: WINDMILLS_KEY, read: () => !!getPref(WINDMILLS_KEY), shows: holdsMill }),
  Object.freeze({ key: LIVING_WORLD_KEY, read: livingWorldOn, shows: holdsTownsfolk }),
]);

/**
 * @param {TownLooksHost} host
 * @param {{ rows?: readonly TownLookRow[], generation?: () => number }} [options] tests hand in their own rows
 */
export function createLiveTownLooks(host, { rows = TOWN_LOOK_ROWS, generation = prefsGeneration } = {}) {
  let seenGeneration = generation();
  const seen = new Map(rows.map((row) => [row.key, row.read()]));
  /** Pixels in flight when a value moved, with the rows that moved: each built again once it stands, if it shows one.
   *  @type {Map<string, TownLookRow[]>} */
  const stale = new Map();

  /** The rows whose value differs from the last one seen. */
  function changedRows() {
    const changed = [];
    for (const row of rows) {
      const value = row.read();
      if (value === seen.get(row.key)) continue;
      seen.set(row.key, value);
      changed.push(row);
    }
    return changed;
  }

  /** @param {TownLookRow[]} changed */
  function rebuildShowing(changed) {
    const again = [];
    for (const [key, pixel] of host.built) {
      if (host.swap.owes(key)) continue;
      if (changed.some((row) => row.shows(pixel))) again.push({ px: pixel.px, py: pixel.py });
    }
    for (const key of host.inFlight.keys()) stale.set(key, changed);
    if (again.length) host.swap.rebuild(again);
    return again.length;
  }

  function rebuildStale() {
    const again = [];
    for (const [key, changed] of stale) {
      const pixel = host.built.get(key);
      if (pixel) {
        stale.delete(key);
        if (host.swap.owes(key)) continue;
        if (changed.some((row) => row.shows(pixel))) again.push({ px: pixel.px, py: pixel.py });
      } else if (!host.inFlight.has(key)) {
        stale.delete(key);
      }
    }
    if (again.length) host.swap.rebuild(again);
  }

  return {
    /** Asked on the frame, between builds. Answers how many standing pixels it sent to be built again for a change. */
    frame() {
      if (stale.size) rebuildStale();
      const now = generation();
      if (now === seenGeneration) return 0;
      seenGeneration = now;
      const changed = changedRows();
      return changed.length ? rebuildShowing(changed) : 0;
    },
    /** Pixels waiting to stand before they are built again (tests, probes). */
    get waiting() {
      return stale.size;
    },
  };
}
