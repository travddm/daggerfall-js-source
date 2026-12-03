// A host's boot puts the shipped texture packs on the texture-mod door before it can ask for its first ground set.
// The ground keeps the first tile set it uploads for the session, so an ask that comes before the packs draws
// Daggerfall's own tiles until the page is reloaded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groundSource, dfmodMaxSize, DFMOD_DETAIL_DEFAULT } from '../../src/systems/dfmodTextures.js';
import { setPref } from '../../src/systems/uiPrefs.js';

// Loaded by a computed path: the type pass for tests has no DOM library, and the hosts' shared module reaches modules
// that need it.
const SHARED = '../../src/scenes/shared.js';
const VE_BASE = 'dfmod/vanilla enhanced - base.dfmod';
// Daggerfall's temperate ground archive, which the Vanilla Enhanced Base carries as one texture array.
const TEMPERATE_GROUND = 302;
const CHOSEN_DETAIL = 1024;

test('the boot seam answers the shipped ground and the chosen detail with no wait', async () => {
  assert.notEqual(CHOSEN_DETAIL, DFMOD_DETAIL_DEFAULT);
  setPref('dfmodTextureDetail', CHOSEN_DETAIL);
  const { ensureAudio } = await import(SHARED);
  const noGameData = async (): Promise<never> => {
    throw new Error('this test has no game data');
  };

  const booted = ensureAudio(noGameData);
  // No await between the boot and the ask: a host's first ground set can be asked for in the same turn.
  const source = groundSource(TEMPERATE_GROUND);
  const detail = dfmodMaxSize();
  await booted.catch(() => null);

  assert.equal(source?.kind, 'array');
  assert.equal(source?.key, VE_BASE);
  assert.equal(detail, CHOSEN_DETAIL);
});
