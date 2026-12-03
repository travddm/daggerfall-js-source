// @ts-check
// The world switches a player can change offline while the game runs: Real forests, Clear roadsides, Blended climates
// and Lands of Tamriel. Each one changes only where the wild's flats stand, the ground's tiles and the landmarks past the
// Bay, never a ground height, so the pixels that stand can be built again behind their view (scenes/swapBehind.js).
//
// A build reads the switches from `now`, which moves only in `frame()`. The world host asks `frame()` between builds,
// so a build started before a change reads the old values throughout. A pixel still building when the values moved is
// built again once it stands, as scenes/live-town-looks.js does for the town looks.
//
// Online the room decides these switches (systems/online/onlineLane.js forces them), so the values stay as the world
// mounted them. Daggerfall Unity has none of these switches; applying them live adds to the port and changes no rule.
import { pageHas } from '../systems/pageQuery.js';
import { prefsGeneration } from '../systems/uiPrefs.js';
import { tamrielLandsOn } from '../systems/landsSwitch.js';
import { isOnlinePage } from '../systems/online/onlineLane.js';
import { inBay } from '../world/tamriel/tamrielFrame.js';
import { climateBlendOn, realForestsOn, roadVergesOn } from './shared.js';

/**
 * @typedef {{ forests: boolean, verges: boolean, ecotones: boolean, lands: boolean }} WorldSwitchValues
 * @typedef {{ px: number, py: number }} BuiltPixel
 * @typedef {object} WorldSwitchRow
 * @property {keyof WorldSwitchValues} key the name a build reads the value by
 * @property {() => boolean} read the switch, as the page reads it now
 * @property {(pixel: BuiltPixel) => boolean} reaches whether a standing pixel draws something the switch changes
 * @typedef {object} WorldSwitchesHost
 * @property {Map<string, BuiltPixel>} built the standing pixels, by "x,y" (a live getter)
 * @property {Map<string, unknown>} inFlight the pixels posted and not yet standing (a live getter)
 * @property {{ rebuild: (again: Array<{ px: number, py: number }>) => void, owes: (key: string) => boolean, owed: number }} swap
 */

const everyPixel = () => true;

/** The lands dress only the zones past the Bay; a pixel on the Bay's own map wears its climate either way. */
const pastTheBay = (/** @type {BuiltPixel} */ pixel) => !inBay(pixel.px, pixel.py);

/** @type {readonly WorldSwitchRow[]} */
export const WORLD_SWITCH_ROWS = Object.freeze([
  Object.freeze({ key: 'forests', read: () => realForestsOn(), reaches: everyPixel }),
  Object.freeze({ key: 'verges', read: () => roadVergesOn(), reaches: everyPixel }),
  // The blend also decides how the lands' zones border each other, so it reaches the pixels past the Bay as well.
  Object.freeze({ key: 'ecotones', read: () => climateBlendOn(), reaches: everyPixel }),
  Object.freeze({ key: 'lands', read: () => tamrielLandsOn(), reaches: pastTheBay }),
]);

/** @param {readonly WorldSwitchRow[]} rows @returns {Readonly<WorldSwitchValues>} */
function readAll(rows) {
  /** @type {Record<string, boolean>} */
  const values = {};
  for (const row of rows) values[row.key] = !!row.read();
  return Object.freeze(/** @type {WorldSwitchValues} */ (values));
}

/**
 * @param {WorldSwitchesHost} host
 * @param {{ rows?: readonly WorldSwitchRow[], generation?: () => number, live?: boolean }} [options] tests hand in
 *   their own rows and generation; `live` false keeps the values the world mounted with (online)
 */
export function createLiveWorldSwitches(
  host,
  { rows = WORLD_SWITCH_ROWS, generation = prefsGeneration, live = !isOnlinePage() } = {},
) {
  let values = readAll(rows);
  let seenGeneration = generation();
  /** Pixels in flight when the values moved, with the rows that moved: each built again once it stands.
   *  @type {Map<string, WorldSwitchRow[]>} */
  const stale = new Map();
  let changes = 0;

  /** The rows whose value differs from the one builds read now. @param {Readonly<WorldSwitchValues>} next */
  const movedRows = (next) => rows.filter((row) => next[row.key] !== values[row.key]);

  /** @param {BuiltPixel} pixel @param {WorldSwitchRow[]} moved */
  const reached = (pixel, moved) => moved.some((row) => row.reaches(pixel));

  /** @param {WorldSwitchRow[]} moved */
  function rebuildReached(moved) {
    const again = [];
    for (const [key, pixel] of host.built) {
      if (host.swap.owes(key)) continue;
      if (reached(pixel, moved)) again.push({ px: pixel.px, py: pixel.py });
    }
    for (const key of host.inFlight.keys()) stale.set(key, moved);
    if (again.length) host.swap.rebuild(again);
    return again.length;
  }

  function rebuildStale() {
    const again = [];
    for (const [key, moved] of stale) {
      const pixel = host.built.get(key);
      if (pixel) {
        stale.delete(key);
        if (host.swap.owes(key)) continue;
        if (reached(pixel, moved)) again.push({ px: pixel.px, py: pixel.py });
      } else if (!host.inFlight.has(key)) {
        stale.delete(key);
      }
    }
    if (again.length) host.swap.rebuild(again);
  }

  const api = {
    /** The values a build reads, taken once at its start. */
    get now() {
      return values;
    },
    /** Asked on the frame, between builds. Answers how many standing pixels it sent to be built again for a change. */
    frame() {
      if (!live) return 0;
      if (stale.size) rebuildStale();
      const generationNow = generation();
      if (generationNow === seenGeneration) return 0;
      seenGeneration = generationNow;
      const next = readAll(rows);
      const moved = movedRows(next);
      if (!moved.length) return 0;
      values = next;
      changes += 1;
      return rebuildReached(moved);
    },
    /** Pixels waiting to stand before they are built again (tests, probes). */
    get waiting() {
      return stale.size;
    },
    /** How many times the values moved since the world mounted (probes). */
    get changes() {
      return changes;
    },
    /** Every pixel owed a build behind its view, for any reason (probes time a change's rebuild by it). */
    get owed() {
      return host.swap.owed;
    },
    /** The standing pixels (probes read what a build made of them). */
    get built() {
      return host.built;
    },
  };
  if (pageHas('shot')) globalThis.__worldSwitches = api;
  return api;
}
