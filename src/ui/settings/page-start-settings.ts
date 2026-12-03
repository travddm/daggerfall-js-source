// Settings in the live tier that the game reads only once, when a page starts. The live tier means that something
// reads the key (systems/settings/settings.js LIVE), and the settings screen's help card says "This works now." for
// it. For these keys that is not true: a change waits for the next start.
import { t } from '../../systems/textManager.js';

/** The keys, with where each is read once. */
const READ_AT_PAGE_START: ReadonlySet<string> = new Set([
  // The streamed grid's size, read when the world host mounts (scenes/world.js, StreamingWorldState).
  'Experimental/TerrainDistance',
  // The compass pictures' filter, read when the HUD loads them (ui/hud/hud-picture.ts compassPictureOptions).
  'GUI/GUIFilterMode',
]);

/** Whether a change to the key waits for the next start of the game. */
export function readAtPageStart(key: string): boolean {
  return READ_AT_PAGE_START.has(key);
}

/** The help card's line on when the key takes effect, or null when the tier's own line is true for it. */
export function pageStartNote(key: string): string | null {
  if (!readAtPageStart(key)) {
    return null;
  }
  return t('features.effect.nextStart', 'Takes effect the next time you start the game from the main menu.');
}
