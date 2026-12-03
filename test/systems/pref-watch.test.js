import { test } from 'node:test';
import assert from 'node:assert/strict';
import { watchPref } from '../../src/systems/pref-watch.js';
import { setPref, _resetForTests as forgetPrefs } from '../../src/systems/uiPrefs.js';

test('a watch reports a new value of its own key once, and nothing for a write of another key', () => {
  forgetPrefs();
  try {
    setPref('waterQuality', 'full');
    const watch = watchPref('waterQuality');
    assert.equal(watch.changed(), false, 'nothing written since the watch began');
    setPref('grassStyle', 'pixel');
    assert.equal(watch.changed(), false, 'another key moved the counter, not this value');
    setPref('waterQuality', 'simple');
    assert.equal(watch.changed(), true);
    assert.equal(watch.value(), 'simple');
    assert.equal(watch.changed(), false, 'reported once');
    setPref('waterQuality', 'simple');
    assert.equal(watch.changed(), false, 'the same value written again is no change');
  } finally {
    forgetPrefs();
  }
});

test('a watch reads the value again only when the change counter moved', () => {
  let reads = 0;
  let generation = 0;
  let stored = 'lo';
  const watch = watchPref(
    'cloudQuality',
    () => {
      reads++;
      return stored;
    },
    () => generation,
  );
  const readsAtStart = reads;
  stored = 'hi';
  for (let frame = 0; frame < 5; frame++) assert.equal(watch.changed(), false, 'the counter did not move');
  assert.equal(reads, readsAtStart, 'no read while the counter stands');
  generation++;
  assert.equal(watch.changed(), true);
  assert.equal(watch.value(), 'hi');
});
