// The texture packs that ship with the game (Vanilla Enhanced, Sands of the Alik'r, Snowfall), put on the texture-mod
// door synchronously, before a host can ask for its first ground set.
//
// The ground keeps the first tile set it uploads for an archive for the whole session (scenes/groundSets.js
// loadGroundSet, scenes/exterior.js). A ground ask that comes before the packs are on the door draws Daggerfall's own
// 64-px tiles for the session, so the packs cannot wait for the texture store's registration, which reads the
// browser's store first. Daggerfall Unity registers its mods when the game reaches the Start state, before a game can
// begin (ModManager.cs StateManager_OnStateChange).
//
// The install is names and a load order, so it costs no wait. The mods a player attaches are still read from the
// browser's store by scenes/dataSource.js registerTextureStore, which calls this first as well.
import { setDfmodDetailSource } from '../dfmodTextures.js';
import { getPref } from '../uiPrefs.js';
import { installVanillaEnhancedPack } from './vanillaEnhancedPack.js';

/** Put the shipped packs and the player's texture-detail choice on the texture-mod door. Idempotent: the same list
 *  again changes nothing that was built from it. Answers what the door now carries. */
export function installShippedTexturePacks(): number {
  // The detail is read at every decode, so a ground set built before the store's registration uses the player's choice.
  setDfmodDetailSource(() => getPref('dfmodTextureDetail'));
  return installVanillaEnhancedPack();
}
