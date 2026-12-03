import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLiveSkyDials } from '../../src/scenes/live-sky-dials.js';

/** A sky that records the dials it is handed; `snowChanges` is what its applySettings answers. */
function fakeSky(snowChanges = false) {
  const applied = [];
  return {
    applied,
    applySettings(settings) {
      applied.push(settings);
      return snowChanges;
    },
  };
}

test('the dials are read again only when the mod settings moved', () => {
  let generation = 0;
  let dials = { fog: 1 };
  const sky = fakeSky();
  const follower = createLiveSkyDials({ sky, readDials: () => dials, generation: () => generation });
  for (let frame = 0; frame < 3; frame++) assert.equal(follower.follow(), false);
  assert.deepEqual(sky.applied, []);

  dials = { fog: 5 };
  generation++;
  assert.equal(follower.follow(), true);
  assert.deepEqual(sky.applied, [{ fog: 5 }]);
  assert.equal(follower.follow(), false, 'once for the change');
});

test('the falling snow is told only when the pixel snow changed', () => {
  let generation = 0;
  let told = 0;
  const quiet = createLiveSkyDials({ sky: fakeSky(false), readDials: () => ({}), generation: () => generation });
  const snowing = createLiveSkyDials({ sky: fakeSky(true), readDials: () => ({}), generation: () => generation });
  quiet.onPixelSnow(() => told++);
  snowing.onPixelSnow(() => told++);
  generation++;
  quiet.follow();
  snowing.follow();
  assert.equal(told, 1);
});

test('with no such sky the follower does nothing', () => {
  const follower = createLiveSkyDials({ sky: null, readDials: () => ({}), generation: () => 1 });
  assert.equal(follower.follow(), false);
});
