import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLiveWorldSwitches } from '../../src/scenes/live-world-switches.js';
import { createSwapBehind } from '../../src/scenes/swapBehind.js';
import { BAY_W } from '../../src/world/tamriel/tamrielFrame.js';
import { getPref, setPref, _resetForTests as forgetPrefs } from '../../src/systems/uiPrefs.js';
import { setUiSkin, uiSkin } from '../../src/systems/uiSkin.js';

const inTheBay = { px: 100, py: 100 };
const besideIt = { px: 101, py: 100 };
const pastTheBay = { px: BAY_W + 20, py: 100 };

/** The streamed world as the world host hands it to its swap: the standing pixels, the ones in flight, the queue. */
function streamedWorld(pixels, options = {}) {
  const built = new Map(pixels.map((pixel) => [`${pixel.px},${pixel.py}`, pixel]));
  const inFlight = new Map();
  const queue = [];
  const swap = createSwapBehind({
    built,
    destroyPixel: () => {},
    collider: { hold() {}, wake() {}, unhold() {} },
    buildingDoors: [],
    doorsMoved: () => {},
    queue,
    nearestFirst: () => () => 0,
    state: { current: { x: 100, y: 100 } },
    walkMode: () => false,
    playerSpawned: () => true,
    seasonHold: () => {},
  });
  const switches = createLiveWorldSwitches({ built, inFlight, swap }, options);
  const queued = () => queue.map((at) => `${at.px},${at.py}`).sort();
  return { built, inFlight, queue, swap, switches, queued };
}

/** Runs `body` on the enhanced skin with fresh preferences, the skin the four switches need. */
function onTheEnhancedSkin(body) {
  const skin = uiSkin();
  forgetPrefs();
  setUiSkin('enhanced');
  try {
    body();
  } finally {
    setUiSkin(skin);
    forgetPrefs();
  }
}

test('a world switch changed offline rebuilds every standing pixel behind its view, and builds read the new value only after the frame', () => {
  onTheEnhancedSkin(() => {
    const world = streamedWorld([inTheBay, besideIt, pastTheBay], { live: true });
    assert.deepEqual(
      { ...world.switches.now },
      { forests: true, verges: true, ecotones: true, lands: true },
      'the rows on by default',
    );
    assert.equal(world.switches.frame(), 0, 'nothing changed');

    setPref('realForests', false);
    assert.equal(world.switches.now.forests, true, 'a build started before the frame reads the old value');
    assert.equal(world.switches.frame(), 3);
    assert.equal(world.switches.now.forests, false);
    assert.deepEqual(world.queued(), ['100,100', '101,100', `${BAY_W + 20},100`]);
    assert.equal(world.swap.owes('100,100'), true, 'built behind the view that stands');
    assert.equal(world.switches.changes, 1);

    world.queue.length = 0;
    setPref('realForests', false);
    assert.equal(world.switches.frame(), 0, 'the same value written again is no change');
    setPref('someOtherSetting', 3);
    assert.equal(world.switches.frame(), 0, 'another setting rebuilds nothing');
    assert.deepEqual(world.queued(), []);
  });
});

test('each of the four rows moves its own value', () => {
  onTheEnhancedSkin(() => {
    const world = streamedWorld([], { live: true });
    setPref('roadVerges', false);
    world.switches.frame();
    setPref('climateBlend', false);
    world.switches.frame();
    setPref('tamrielLands', false);
    world.switches.frame();
    assert.deepEqual({ ...world.switches.now }, { forests: true, verges: false, ecotones: false, lands: false });
    assert.equal(world.switches.changes, 3);
  });
});

test('Lands of Tamriel rebuilds only the pixels past the Bay', () => {
  onTheEnhancedSkin(() => {
    const world = streamedWorld([inTheBay, pastTheBay], { live: true });
    setPref('tamrielLands', false);
    assert.equal(world.switches.frame(), 1);
    assert.deepEqual(world.queued(), [`${BAY_W + 20},100`]);
  });
});

test('a pixel in flight as a switch changes is built again once it stands', () => {
  onTheEnhancedSkin(() => {
    const world = streamedWorld([], { live: true });
    world.inFlight.set('100,100', {});
    setPref('roadVerges', false);
    world.switches.frame();
    assert.equal(world.switches.waiting, 1);

    world.inFlight.clear();
    world.built.set('100,100', inTheBay);
    world.switches.frame();
    assert.deepEqual(world.queued(), ['100,100']);
    assert.equal(world.switches.waiting, 0);
  });
});

test('a pixel already owed a build behind its view is not marked again', () => {
  onTheEnhancedSkin(() => {
    const world = streamedWorld([inTheBay, besideIt], { live: true });
    world.swap.rebuild([{ px: 100, py: 100 }]);
    world.queue.length = 0;
    setPref('realForests', false);
    assert.equal(world.switches.frame(), 1);
    assert.deepEqual(world.queued(), ['101,100']);
  });
});

test('online the switches keep the values the world mounted with, and nothing is rebuilt', () => {
  onTheEnhancedSkin(() => {
    const world = streamedWorld([inTheBay, pastTheBay], { live: false });
    setPref('realForests', false);
    setPref('tamrielLands', false);
    assert.equal(world.switches.frame(), 0);
    assert.deepEqual({ ...world.switches.now }, { forests: true, verges: true, ecotones: true, lands: true });
    assert.deepEqual(world.queued(), []);
  });
});

test('an online page is not live by default', () => {
  const page = globalThis.location;
  onTheEnhancedSkin(() => {
    try {
      Object.defineProperty(globalThis, 'location', {
        value: { search: '?online=1' },
        configurable: true,
        writable: true,
      });
      // a row the online lane does not force, so only the page decides whether the change is taken
      const row = { key: 'forests', read: () => getPref('unforcedTestRow') !== false, reaches: () => true };
      const world = streamedWorld([inTheBay], { rows: [row] });
      setPref('unforcedTestRow', false);
      assert.equal(world.switches.frame(), 0);
      assert.equal(world.switches.now.forests, true);
    } finally {
      Object.defineProperty(globalThis, 'location', { value: page, configurable: true, writable: true });
    }
  });
});
