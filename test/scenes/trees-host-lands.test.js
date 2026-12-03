import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTreesHost } from '../../src/scenes/treesHost.js';

test('the landmarks\' host is made the first frame the Lands of Tamriel row is on, and kept after it turns off', () => {
  let landsOn = false;
  const trees = createTreesHost({
    renderer: {},
    getTexture: async () => null,
    seasonsActive: () => false,
    lowPolyTreesOn: false,
    breathe: async () => {},
    yards: () => null,
    landsOn: () => landsOn,
  });
  const eye = [0, 0, 0];
  trees.frame([], eye, null);
  assert.equal(trees.landProps, null, 'off: never made');
  landsOn = true;
  trees.frame([], eye, null);
  const made = trees.landProps;
  assert.notEqual(made, null, 'made when the row turns on');
  landsOn = false;
  trees.frame([], eye, null);
  assert.equal(trees.landProps, made, 'kept: the rebuilt pixels carry no landmarks for it to draw');
});
