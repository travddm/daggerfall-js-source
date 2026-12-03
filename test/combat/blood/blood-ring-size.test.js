import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBloodDecalPool, DECAL_FLOATS } from '../../../src/combat/blood/bloodDecals.js';
import { resizeBloodRing, ringCapacity } from '../../../src/combat/blood/blood-ring-size.js';
import { createBloodMarks } from '../../../src/combat/blood/bloodMarks.js';
import { bloodDecalDeps, BLOOD_GORE_PREF, GORE_TIERS } from '../../../src/combat/blood/bloodSwitch.js';
import { setPref, _resetForTests as forgetPrefs } from '../../../src/systems/uiPrefs.js';

/** A renderer that keeps what the ring asks of it. */
function stubRenderer() {
  const made = [];
  const destroyed = [];
  const uploads = [];
  return {
    made,
    destroyed,
    uploads,
    createDecalBatch(capacity) {
      const batch = { capacity, id: made.length };
      made.push(batch);
      return batch;
    },
    destroyDecalBatch(batch) {
      destroyed.push(batch);
    },
    writeDecalSlot(batch, slot, floats) {
      uploads.push({ batch, slot, marks: floats.length / DECAL_FLOATS });
      return true;
    },
    drawDecals() {},
  };
}

function poolWithMarks(capacity, count) {
  const pool = createBloodDecalPool({ capacity, rng: () => 0 });
  for (let i = 0; i < count; i++) pool.place([i, 0, 0], [0, 1, 0]);
  return pool;
}

test('a smaller ring keeps the newest marks, as the same objects, oldest first from slot 0', () => {
  const pool = poolWithMarks(4, 4);
  const newest = pool.decals().slice(-2);
  const renderer = stubRenderer();
  const dirty = [3, 1];
  const ring = resizeBloodRing({ pool, batch: { capacity: 4 }, renderer, capacity: 2, dirty });
  assert.equal(ring.pool.capacity, 2);
  assert.deepEqual(ring.pool.decals(), newest, 'the same two objects');
  assert.equal(ring.pool.at(0), newest[0]);
  assert.equal(ring.pool.at(1), newest[1]);
  assert.equal(renderer.destroyed.length, 1, 'the old batch is freed');
  assert.deepEqual(
    renderer.uploads.map((upload) => [upload.batch.capacity, upload.slot, upload.marks]),
    [[2, 0, 2]],
    'the kept marks go up in one call',
  );
  assert.deepEqual(dirty, [], 'the old slot numbers are dropped');
  const next = ring.pool.place([9, 0, 0], [0, 1, 0]);
  assert.equal(next.slot, 0, 'the ring is full, so the oldest kept mark is reused first');
  assert.ok(next.serial > newest[1].serial, 'serials keep rising');
});

test('a larger ring keeps every mark, and the same size builds nothing', () => {
  const pool = poolWithMarks(3, 5);
  const marks = pool.decals();
  const renderer = stubRenderer();
  const ring = resizeBloodRing({ pool, batch: null, renderer, capacity: 8, dirty: [] });
  assert.deepEqual(ring.pool.decals(), marks);
  assert.equal(ring.pool.place([0, 0, 0], [0, 1, 0]).slot, 3, 'the next mark takes the first free slot');
  assert.equal(resizeBloodRing({ pool: ring.pool, batch: null, renderer, capacity: 8, dirty: [] }), null);
  assert.equal(renderer.made.length, 1);
});

test('the bag every host hands its marks follows the gore tier at the next draw', () => {
  forgetPrefs();
  try {
    const renderer = stubRenderer();
    const marks = createBloodMarks({ renderer, collider: () => null, settings: bloodDecalDeps });
    assert.equal(marks._pool().capacity, ringCapacity(bloodDecalDeps));
    const before = marks._pool().capacity;
    const kept = marks._pool().place([1, 0, 0], [0, 1, 0]);

    setPref(BLOOD_GORE_PREF, 'abattoir');
    marks.draw();
    assert.equal(marks._pool().capacity, GORE_TIERS.abattoir.capacity);
    assert.notEqual(marks._pool().capacity, before);
    assert.equal(marks._pool().at(kept.slot), kept, 'the mark on the floor stays');
    assert.equal(renderer.made.at(-1).capacity, GORE_TIERS.abattoir.capacity, 'the GPU ring is the new size');

    setPref(BLOOD_GORE_PREF, 'light');
    marks.draw();
    assert.equal(marks._pool().capacity, GORE_TIERS.light.capacity);
  } finally {
    forgetPrefs();
  }
});
