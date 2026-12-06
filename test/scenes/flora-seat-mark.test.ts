// How scenes/floraSeat.js marks a centre that stands on the ground: the far ring lifts marked centres only, the mark
// stays with the array and off every copy and serialised form, and marking keeps no collection that grows with the
// world (a global hash table rehashed inside one add and stalled a frame).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ringLifts, standsOnGround } from '../../src/scenes/floraSeat.js';
import {
  HEIGHTMAP_DIMENSION,
  MAX_TERRAIN_HEIGHT,
  SCALED_BEACH_ELEVATION,
  TERRAIN_SIZE,
} from '../../src/world/terrain/terrainSampler.js';

const FAR_RING_STRIDE = 4;

/** A rippled field that the far ring's coarse quads cannot follow, so its drawn ground parts from the walk ground. */
function rippledField(): Float32Array {
  const samples = new Float32Array(HEIGHTMAP_DIMENSION * HEIGHTMAP_DIMENSION);
  const beach = SCALED_BEACH_ELEVATION / MAX_TERRAIN_HEIGHT;
  for (let row = 0; row < HEIGHTMAP_DIMENSION; row++) {
    for (let column = 0; column < HEIGHTMAP_DIMENSION; column++) {
      samples[row * HEIGHTMAP_DIMENSION + column] = beach * 1.6 + 0.003 * Math.sin(row / 2.3) * Math.sin(column / 2.9);
    }
  }
  return samples;
}

/** Centres spread over the pixel, none on a sample point, so each one's far-ring lift is not zero. */
function centresOverPixel(count: number): number[][] {
  const centres: number[][] = [];
  for (let k = 0; k < count; k++) {
    const x = 3 + ((k * 0.3819660113) % 1) * (TERRAIN_SIZE - 6);
    const z = 3 + ((k * 0.569840291) % 1) * (TERRAIN_SIZE - 6);
    centres.push([x, 0, z]);
  }
  return centres;
}

test('the far ring lifts the marked centres and leaves the unmarked ones where they stand', () => {
  const samples = rippledField();
  const centres = centresOverPixel(200);
  centres.forEach((centre, index) => {
    if (index % 3 !== 0) standsOnGround(centre);
  });
  const lifts = ringLifts(samples, centres, FAR_RING_STRIDE, null);
  assert.ok(lifts);
  let liftedCount = 0;
  centres.forEach((_centre, index) => {
    if (index % 3 === 0) assert.equal(lifts[index], 0, `unmarked centre ${index} was lifted`);
    else if (lifts[index] !== 0) liftedCount++;
  });
  assert.ok(liftedCount > 100, `only ${liftedCount} marked centres were lifted`);
});

test('a centre marked twice is still marked once', () => {
  const samples = rippledField();
  const [centre] = centresOverPixel(1);
  standsOnGround(centre);
  standsOnGround(centre);
  const lifts = ringLifts(samples, [centre], FAR_RING_STRIDE, null);
  assert.ok(lifts && lifts[0] !== 0);
});

test('a copy of a marked centre is not marked, as a copy was never a member of the set before', () => {
  const samples = rippledField();
  const [centre] = centresOverPixel(1);
  standsOnGround(centre);
  const copies = [
    centre.slice(),
    [...centre],
    centre.map((value) => value),
    Array.from(centre),
    Object.assign([], centre),
    structuredClone(centre),
    JSON.parse(JSON.stringify(centre)),
  ];
  assert.equal(ringLifts(samples, copies, FAR_RING_STRIDE, null), null);
});

test('the mark stays out of JSON, keys, object copies and deep equality', () => {
  const centre = [1.5, 2.5, 3.5];
  standsOnGround(centre);
  assert.equal(JSON.stringify(centre), '[1.5,2.5,3.5]');
  assert.deepEqual(Object.keys(centre), ['0', '1', '2']);
  assert.deepEqual({ ...centre }, { 0: 1.5, 1: 2.5, 2: 3.5 });
  assert.deepStrictEqual(centre, [1.5, 2.5, 3.5]);
  assert.deepStrictEqual(structuredClone({ centre }), { centre: [1.5, 2.5, 3.5] });
});

test('marking a centre adds nothing to a set or map that grows with every flat of the world', (context) => {
  const collectionWrites = { count: 0 };
  type Writer = (...args: unknown[]) => unknown;
  type Writers = Record<string, Writer>;
  const methods: [Writers, string][] = [
    [WeakSet.prototype as unknown as Writers, 'add'],
    [Set.prototype as unknown as Writers, 'add'],
    [WeakMap.prototype as unknown as Writers, 'set'],
    [Map.prototype as unknown as Writers, 'set'],
  ];
  for (const [prototype, name] of methods) {
    const original = prototype[name];
    context.mock.method(prototype, name, function (this: unknown, ...args: unknown[]) {
      collectionWrites.count++;
      return original.apply(this, args);
    });
  }
  for (const centre of centresOverPixel(1000)) standsOnGround(centre);
  context.mock.restoreAll();
  assert.equal(collectionWrites.count, 0);
});
