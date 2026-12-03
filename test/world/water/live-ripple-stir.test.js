import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLiveRippleStir } from '../../../src/world/water/live-ripple-stir.js';
import { setPref, _resetForTests as forgetPrefs } from '../../../src/systems/uiPrefs.js';

/** One frame as the hosts run it: begin, stir the player, end, and what the renderer is handed. */
function frame(stir, player) {
  stir.begin(1 / 60, 0, 0);
  stir.stir(player, [0, 0, 0], true, 0);
  stir.end(1 / 60);
  return stir.field;
}

test('the Water quality row applies on the next frame, both ways, with no reload', () => {
  forgetPrefs();
  try {
    setPref('waterQuality', 'full');
    const renderer = { waterSimple: true };
    const stir = createLiveRippleStir({ renderer, waterOn: true });
    const player = {};
    assert.equal(renderer.waterSimple, false, 'the start reads the row');
    const fullField = frame(stir, player);
    assert.ok(fullField, 'Full hands the renderer a ripple field');

    setPref('waterQuality', 'simple');
    assert.equal(frame(stir, player), null, 'Simple hands it none on the next frame');
    assert.equal(renderer.waterSimple, true, 'and the renderer takes no copy under the water');

    setPref('waterQuality', 'full');
    assert.equal(frame(stir, player), fullField, 'Full again: the same field, not a second one');
    assert.equal(renderer.waterSimple, false);
  } finally {
    forgetPrefs();
  }
});

test('a game started on Simple builds the ripple field only when Full is chosen', () => {
  forgetPrefs();
  try {
    setPref('waterQuality', 'simple');
    let built = 0;
    const renderer = { waterSimple: false };
    const stir = createLiveRippleStir({
      renderer,
      waterOn: true,
      makeStir: () => {
        built++;
        return { begin() {}, stir() {}, end: () => 0, field: { fake: true } };
      },
    });
    assert.equal(renderer.waterSimple, true);
    frame(stir, {});
    frame(stir, {});
    assert.equal(built, 0, 'nothing built while Simple stands');
    setPref('waterQuality', 'full');
    assert.deepEqual(frame(stir, {}), { fake: true });
    assert.equal(built, 1);
  } finally {
    forgetPrefs();
  }
});

test('with the enhanced water off there is no stir, and the renderer still takes the row', () => {
  forgetPrefs();
  try {
    setPref('waterQuality', 'simple');
    const renderer = { waterSimple: false };
    assert.equal(createLiveRippleStir({ renderer, waterOn: false }), null);
    assert.equal(renderer.waterSimple, true);
  } finally {
    forgetPrefs();
  }
});
