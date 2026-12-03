// A .js test: it builds the clouds, which are WebGL code the Node type check (tsconfig.node.json) has no types for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VolumetricClouds } from '../../src/render/volumetricClouds.js';
import { QUALITY, cloudTier } from '../../src/render/cloud-quality.js';
import { WEATHER_SKY, skyState } from '../../src/render/enhancedSky.js';
import { setPref, _resetForTests as forgetPrefs } from '../../src/systems/uiPrefs.js';
import { E, stateGl } from '../retroGl.mjs';

const VIEWPORT = [0, 0, 320, 200];

/** Clouds on a recording GL, given a sunny noon so `update` marches. */
function sunnyClouds(quality, options) {
  const rig = stateGl(320, 200);
  const clouds = new VolumetricClouds(rig.gl, quality, VIEWPORT, options);
  const sky = skyState({ minuteOfDay: 720, weather: 'sunny', classicMinutes: 720 });
  clouds.setState(sky, WEATHER_SKY.sunny, 'sunny', 1e9, [0, 0], 0, [0, 0, 0]);
  return { clouds, rig };
}

/** Frames until the sky map holds a whole sweep. */
function untilSwept(clouds) {
  for (let frame = 0; frame < 64 && clouds.sweeps === 0; frame++) clouds.update(VIEWPORT);
  assert.ok(clouds.sweeps > 0, 'a sweep finished');
}

test('a changed Cloud quality row re-makes the three targets at the new size on the next update', () => {
  forgetPrefs();
  try {
    setPref('cloudQuality', 'default');
    const { clouds, rig } = sunnyClouds('default', { followPref: true });
    untilSwept(clouds);
    const oldTargets = [clouds.map, clouds.shadowMap, clouds.shadowScratch];
    const sweeps = clouds.sweeps;

    setPref('cloudQuality', 'hi');
    rig.s.blits.length = 0;
    clouds.update(VIEWPORT);

    assert.equal(clouds.q, QUALITY.hi);
    assert.deepEqual([clouds.map.width, clouds.map.height], [2048, 512]);
    assert.deepEqual([clouds.shadowMap.width, clouds.shadowScratch.width], [1024, 1024]);
    for (const target of oldTargets) {
      assert.equal(target.tex.deleted, true, 'the old texture is let go');
      assert.equal(target.fbo.deleted, true, 'and its framebuffer');
    }
    const copy = rig.s.blits.find((blit) => blit.args[9] === E.LINEAR);
    assert.ok(copy, 'the old sky map is scaled into the new one');
    assert.deepEqual(copy.args.slice(0, 8), [0, 0, 1024, 256, 0, 0, 2048, 512]);
    assert.equal(clouds.sweeps, sweeps, 'the sky keeps its clouds while the new sweep marches');
    assert.equal(clouds.shadowFull, false, 'the shadow map was marched whole in the same update');
  } finally {
    forgetPrefs();
  }
});

test('clouds a page door forced to a tier keep it whatever the row says', () => {
  forgetPrefs();
  try {
    setPref('cloudQuality', 'default');
    const { clouds } = sunnyClouds('lo');
    untilSwept(clouds);
    setPref('cloudQuality', 'hi');
    clouds.update(VIEWPORT);
    assert.equal(clouds.q, QUALITY.lo);
  } finally {
    forgetPrefs();
  }
});

test('a write of another preference re-makes nothing', () => {
  forgetPrefs();
  try {
    setPref('cloudQuality', 'default');
    const { clouds } = sunnyClouds('default', { followPref: true });
    untilSwept(clouds);
    const map = clouds.map;
    setPref('grassStyle', 'pixel');
    clouds.update(VIEWPORT);
    assert.equal(clouds.map, map);
  } finally {
    forgetPrefs();
  }
});

test('an unknown stored tier reads as the default', () => {
  assert.equal(cloudTier('ultra'), QUALITY.default);
  assert.equal(cloudTier(undefined), QUALITY.default);
  assert.equal(cloudTier('lo'), QUALITY.lo);
});
