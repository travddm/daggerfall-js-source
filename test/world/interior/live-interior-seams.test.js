import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followInteriorSeams } from '../../../src/world/interior/live-interior-seams.js';
import { createPlaceHolds } from '../../../src/scenes/placeHolds.js';
import { setPref, _resetForTests as forgetPrefs } from '../../../src/systems/uiPrefs.js';

const KIT_WALL = 3010;

/** The data pipeline's place doors over the real place holds, with every model free recorded. */
function pipelineOverHolds() {
  const freed = [];
  const holds = createPlaceHolds({
    free: {
      mesh: (key) => {
        freed.push(key);
        return true;
      },
      tex: () => {},
      tile: () => {},
    },
  });
  const pipeline = {
    holdPlace(kind, key) {
      const hold = holds.place(kind, key);
      return {
        getGpuMesh: (modelId) => hold.hold('mesh', modelId),
        release: () => hold.release(),
      };
    },
    keepPlaces: (kind, n) => holds.keep(kind, n),
    placeStats: () => holds.stats(),
  };
  return { pipeline, freed };
}

test('a changed Close interior gaps row lets the kept kit walls go before the next building, never under a standing one', () => {
  forgetPrefs();
  try {
    setPref('interiorSeams', 'on');
    const { pipeline, freed } = pipelineOverHolds();
    let forgotten = 0;
    followInteriorSeams(pipeline, { forget: () => forgotten++ });

    const tavern = pipeline.holdPlace('interior', 'tavern');
    tavern.getGpuMesh(KIT_WALL);
    setPref('interiorSeams', 'off');

    const cellar = pipeline.holdPlace('interior', 'cellar');
    assert.equal(forgotten, 0, 'the tavern still stands: its walls are not touched');
    assert.deepEqual(freed, []);
    cellar.release();
    tavern.release();

    pipeline.holdPlace('interior', 'smithy');
    assert.equal(forgotten, 1, 'the patch reads the row again for the smithy');
    assert.deepEqual(freed, [KIT_WALL], 'the wall the kept tavern held is freed, to be built again');

    pipeline.holdPlace('interior', 'temple');
    assert.equal(forgotten, 1, 'once for each change');
  } finally {
    forgetPrefs();
  }
});

test('a row left alone drops nothing kept', () => {
  forgetPrefs();
  try {
    const { pipeline, freed } = pipelineOverHolds();
    let forgotten = 0;
    followInteriorSeams(pipeline, { forget: () => forgotten++ });
    const tavern = pipeline.holdPlace('interior', 'tavern');
    tavern.getGpuMesh(KIT_WALL);
    tavern.release();
    setPref('grassStyle', 'pixel');
    pipeline.holdPlace('interior', 'smithy');
    pipeline.holdPlace('pixel', '1,1');
    assert.equal(forgotten, 0);
    assert.deepEqual(freed, [], 'the tavern stays kept for a step back inside');
  } finally {
    forgetPrefs();
  }
});

test('the place holds count the places that stand, by kind', () => {
  const holds = createPlaceHolds({ free: { mesh: () => true, tex: () => {}, tile: () => {} } });
  const room = holds.place('interior', 'room');
  holds.place('pixel', 'a');
  assert.deepEqual(holds.stats().liveBy, { interior: 1, pixel: 1 });
  room.release();
  assert.deepEqual(holds.stats().liveBy, { interior: 0, pixel: 1 });
});
