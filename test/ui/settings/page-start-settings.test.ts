import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageStartNote, readAtPageStart } from '../../../src/ui/settings/page-start-settings.ts';
import { tierOf } from '../../../src/systems/settings/settings.js';

const READ_ONCE_KEYS = ['Experimental/TerrainDistance', 'GUI/GUIFilterMode'];

test('a live key read once when the page starts says it waits for the next start', () => {
  for (const key of READ_ONCE_KEYS) {
    assert.equal(tierOf(key), 'live', `${key} has a consumer`);
    assert.equal(readAtPageStart(key), true, key);
    assert.equal(pageStartNote(key), 'Takes effect the next time you start the game from the main menu.', key);
  }
});

test('a key read while the game runs keeps its tier line', () => {
  assert.equal(tierOf('Video/FieldOfView'), 'live');
  assert.equal(readAtPageStart('Video/FieldOfView'), false);
  assert.equal(pageStartNote('Video/FieldOfView'), null);
});
