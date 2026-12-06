// @ts-check
// LW2: THE LIVING WORLD'S SWITCH - the Features row `living-world`
// (systems/features.js), on by default, the enhanced lane's alone: the classic skin, and the row off,
// keep DFU's PopulationManager walkers 1:1 (systems/town/townPopulation.js). Read where a town is built; a change builds the towns in
// sight again (scenes/live-town-looks.js).
import { getPref } from '../uiPrefs.js';
import { isEnhanced } from '../uiSkin.js';

export const LIVING_WORLD_KEY = 'livingWorld';

/** Whether the streets are the living world's (an override for a pin). */
export const LIVING_WORLD_TUNING = { override: /** @type {boolean|null} */ (null) };
export const livingWorldOn = () => LIVING_WORLD_TUNING.override ?? (isEnhanced() && getPref(LIVING_WORLD_KEY) !== false);
