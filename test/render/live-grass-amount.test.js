import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLiveGrassAmount, grassShare } from '../../src/render/live-grass-amount.js';
import { LAB_GRASS } from '../../src/render/labGrass.js';
import { setPref, _resetForTests as forgetPrefs } from '../../src/systems/uiPrefs.js';

test('a new Grass amount drops the field on the next frame, and Off stops the grass', () => {
  forgetPrefs();
  try {
    setPref('grassDensity', 1);
    let dropped = 0;
    const grass = createLiveGrassAmount({ onChange: () => dropped++ });
    assert.equal(grass.growsThisFrame(), true);
    assert.equal(grass.density(), LAB_GRASS.density);
    assert.equal(dropped, 0, 'no change at the start');

    setPref('grassDensity', 0.25);
    assert.equal(grass.growsThisFrame(), true);
    assert.equal(dropped, 1, 'the field is dropped, to be built again at the new amount');
    assert.equal(grass.density(), 0.25 * LAB_GRASS.density);
    assert.equal(grass.share(), 0.25, 'the jungle floor reads the same share');

    setPref('grassDensity', 0);
    assert.equal(grass.growsThisFrame(), false, 'Off: no walk and no draw');
    assert.equal(dropped, 2);

    setPref('grassStyle', 'smooth');
    grass.growsThisFrame();
    assert.equal(dropped, 2, 'the style is a uniform: it drops nothing');
  } finally {
    forgetPrefs();
  }
});

test('the stored amount is a share from 0 to 1', () => {
  assert.equal(grassShare(0.5), 0.5);
  assert.equal(grassShare(2), 1);
  assert.equal(grassShare(-1), 0);
  assert.equal(grassShare('junk'), 0);
});
