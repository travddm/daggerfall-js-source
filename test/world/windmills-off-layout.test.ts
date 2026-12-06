import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutRmbBlock } from '../../src/world/rmbLayout.js';
import { tinyRmb } from '../wd3Fakes.mjs';

/** A farm block of Daggerfall's own that the windmills pack stands a mill on. */
function classicFarm() {
  const farm = tinyRmb(7, 'FARMAA01.RMB');
  farm.rmbBlock.misc3dObjectRecords = [];
  return farm;
}

test("with the Windmills switch off, Daggerfall's own farm stands no mill of the pack: no tower, no sails, no building", () => {
  const off = layoutRmbBlock(classicFarm(), { enhanced: true, windmills: false });
  assert.deepEqual(off.windmills, []);
  assert.equal(off.models.filter((model) => model.enhancedOnly).length, 0);
});

test("with the Windmills switch on, Daggerfall's own farm stands the pack's mill with its building", () => {
  const on = layoutRmbBlock(classicFarm(), { enhanced: true, windmills: true });
  assert.ok(on.windmills.length >= 1);
  assert.ok(on.models.some((model) => model.enhancedOnly));
});

test('on the classic skin the farm stands no mill, whatever the switch says', () => {
  const classic = layoutRmbBlock(classicFarm(), { enhanced: false, windmills: true });
  assert.deepEqual(classic.windmills, []);
});
