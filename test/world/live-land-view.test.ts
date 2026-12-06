import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLiveLandView, viewPixelCount, watchLandViewStores } from '../../src/world/live-land-view.ts';
import type { MapPixel } from '../../src/world/live-land-view.ts';
import { StreamingWorldState } from '../../src/world/streamingWorld.js';
import { landViewWrite } from '../../src/world/landView.js';
import { setPref, _resetForTests as forgetPrefs } from '../../src/systems/uiPrefs.js';
import { setValue, resetToDefaults, _resetForTests as forgetSettings } from '../../src/systems/settings/settings.js';

const keyOf = (pixel: MapPixel): string => `${pixel.px},${pixel.py}`;
const ringOf = (pixel: MapPixel, centre: { x: number; y: number }): number =>
  Math.max(Math.abs(pixel.px - centre.x), Math.abs(pixel.py - centre.y));

/** The world host's side, with a real streamed grid centred inside Daggerfall's map and a record of every call. */
function streamedWorld({ enhanced = true, distance = 5 }: { enhanced?: boolean; distance?: number } = {}) {
  const landView = createLiveLandView({ enhanced });
  const state = new StreamingWorldState(landView.distance());
  const queue: MapPixel[] = state.init(200, 200);
  const tornDown: string[] = [];
  const kept: Array<[string, number]> = [];
  const resized: number[] = [];
  landView.attach({
    state,
    queue,
    tearDown: (px, py) => {
      assert.ok(state.loaded.has(`${px},${py}`), 'torn down before the grid lets it go');
      tornDown.push(`${px},${py}`);
    },
    keepPlaces: (kind, count) => kept.push([kind, count]),
    resized: (to) => resized.push(to),
  });
  assert.equal(state.terrainDistance, distance, 'the grid starts at the row');
  return { landView, state, queue, tornDown, kept, resized };
}

function freshStores(): void {
  forgetPrefs();
  forgetSettings();
  resetToDefaults();
}

test('the grid resizes like a crossing: the new pixels nearest first, the ones out of range to unload', () => {
  const state = new StreamingWorldState(3);
  state.init(200, 200);
  const grown = state.resize(5);
  assert.equal(grown.load.length, viewPixelCount(5) - viewPixelCount(3));
  assert.deepEqual(grown.unload, []);
  const rings = grown.load.map((pixel) => ringOf(pixel, state.current));
  assert.deepEqual(
    rings,
    [...rings].sort((a, b) => a - b),
    'ring 4 before ring 5',
  );
  assert.equal(state.loaded.size, viewPixelCount(5));

  const shrunk = state.resize(2);
  assert.deepEqual(shrunk.load, []);
  assert.equal(shrunk.unload.length, viewPixelCount(5) - viewPixelCount(2));
  assert.ok(shrunk.unload.every((pixel) => ringOf(pixel, state.current) > 2));
});

test('a longer view joins the build queue, and a shorter one tears the far pixels down in the same frame', () => {
  freshStores();
  try {
    landViewWrite(5);
    const world = streamedWorld();
    world.queue.length = 0;
    assert.equal(world.landView.frame(), false, 'nothing written');

    landViewWrite(6);
    assert.equal(world.landView.frame(), true);
    assert.equal(world.state.terrainDistance, 6);
    assert.equal(world.landView.distance(), 6, 'the haze reads the new radius');
    assert.equal(world.queue.length, viewPixelCount(6) - viewPixelCount(5), 'the outer ring queued');
    assert.ok(world.queue.every((pixel) => ringOf(pixel, world.state.current) === 6));
    assert.deepEqual(world.tornDown, []);
    assert.deepEqual(world.kept, [['pixel', viewPixelCount(6)]]);
    assert.deepEqual(world.resized, [6]);

    landViewWrite(3);
    assert.equal(world.landView.frame(), true);
    assert.equal(world.tornDown.length, viewPixelCount(6) - viewPixelCount(3));
    assert.equal(world.state.loaded.size, viewPixelCount(3), 'released after the teardown');
    assert.ok(!world.state.owes(world.queue), 'the queued outer ring is no longer owed');
    assert.deepEqual(world.kept.at(-1), ['pixel', viewPixelCount(3)]);
    assert.deepEqual(world.resized, [6, 3]);

    assert.equal(world.landView.frame(), false, 'one change, one resize');
  } finally {
    freshStores();
  }
});

test('a view shrunk and grown again before its builds land owes each pixel once', () => {
  freshStores();
  try {
    landViewWrite(5);
    const world = streamedWorld();
    const queued = world.queue.length;
    landViewWrite(3);
    world.landView.frame();
    landViewWrite(5);
    world.landView.frame();
    assert.equal(world.state.loaded.size, viewPixelCount(5));
    assert.equal(
      world.tornDown.length,
      viewPixelCount(5) - viewPixelCount(3),
      'asked to tear down; the host frees only what stands',
    );
    const owed = new Set(world.queue.filter((pixel) => world.state.loaded.has(keyOf(pixel))).map(keyOf));
    assert.equal(owed.size, viewPixelCount(5), 'every pixel of the grid still owed');
    assert.ok(world.queue.length > queued, 'the outer pixels queued again; the pump builds a key once');
  } finally {
    freshStores();
  }
});

test('the classic lane follows a write of the Video row alone', () => {
  freshStores();
  try {
    setValue('Experimental', 'TerrainDistance', '3');
    const world = streamedWorld({ enhanced: false, distance: 3 });
    setValue('Experimental', 'TerrainDistance', '2');
    assert.equal(world.landView.frame(), true, 'heard without the preferences moving');
    assert.equal(world.state.terrainDistance, 2);
  } finally {
    freshStores();
  }
});

test('the lane chosen at mount holds: the enhanced lane ignores the classic key, and the outdoors switch waits', () => {
  freshStores();
  try {
    landViewWrite(5);
    const world = streamedWorld({ enhanced: true, distance: 5 });
    setValue('Experimental', 'TerrainDistance', '1');
    assert.equal(world.landView.frame(), false, 'the enhanced lane reads its own preference');
    setPref('enhancedEnvironments', false);
    assert.equal(world.landView.frame(), false, 'the lane does not change under a running world');
    assert.equal(world.state.terrainDistance, 5);
  } finally {
    freshStores();
  }
});

test('nothing moves before the grid is lent', () => {
  freshStores();
  try {
    landViewWrite(5);
    const landView = createLiveLandView({ enhanced: true });
    landViewWrite(2);
    assert.equal(landView.frame(), false);
    assert.equal(landView.distance(), 5, 'the mount read stands until the grid follows');
  } finally {
    freshStores();
  }
});

test('the stores watch hears the preferences counter and the classic key, and no other setting', () => {
  let generation = 0;
  let listener: ((section: string, key: string, value: string) => void) | null = null;
  const moved = watchLandViewStores({
    generation: () => generation,
    subscribe: (heard) => {
      listener = heard;
    },
  });
  assert.equal(moved(), false);
  generation += 1;
  assert.equal(moved(), true);
  assert.equal(moved(), false, 'once per change');
  listener!('Video', 'FieldOfView', '70');
  assert.equal(moved(), false);
  listener!('Experimental', 'TerrainDistance', '2');
  assert.equal(moved(), true);
  assert.equal(moved(), false);
});
