import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLiveTownLooks, holdsMill } from '../../src/scenes/live-town-looks.js';
import { createSwapBehind } from '../../src/scenes/swapBehind.js';
import { WINDMILL_MODEL_ID, layoutRmbBlock } from '../../src/world/rmbLayout.js';
import { tinyRmb } from '../wd3Fakes.mjs';
import { WINDMILLS_KEY } from '../../src/systems/features.js';
import { setPref, _resetForTests as forgetPrefs } from '../../src/systems/uiPrefs.js';
import { setUiSkin, uiSkin } from '../../src/systems/uiSkin.js';

const gateTown = { px: 10, py: 10, cityGates: [{}], locBlocks: [{ layout: { windmills: [], models: [] } }] };
const farm = { px: 11, py: 10, cityGates: [], locBlocks: [{ layout: { windmills: [{}], models: [] } }] };
const wilds = { px: 12, py: 10, cityGates: [], locBlocks: null };

/** The streamed world as the world host hands it to its swap: the standing pixels, the ones in flight, the queue. */
function streamedWorld(pixels) {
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
    state: { current: { x: 10, y: 10 } },
    walkMode: () => false,
    playerSpawned: () => true,
    seasonHold: () => {},
  });
  const looks = createLiveTownLooks({ built, inFlight, swap });
  const queued = () => queue.map((at) => `${at.px},${at.py}`).sort();
  return { built, inFlight, queue, swap, looks, queued };
}

test('a town look changed in the settings rebuilds the standing pixels that show it, and nothing else', () => {
  forgetPrefs();
  try {
    const world = streamedWorld([gateTown, farm, wilds]);
    assert.equal(world.looks.frame(), 0, 'nothing changed');

    setPref('gateFloorHidden', false);
    assert.equal(world.looks.frame(), 1);
    assert.deepEqual(world.queued(), ['10,10'], 'the town with a gate, built again');
    assert.equal(world.swap.owes('10,10'), true, 'behind the view that stands');

    world.queue.length = 0;
    setPref('gateFloorHidden', false);
    assert.equal(world.looks.frame(), 0, 'the same value written again is no change');

    setPref(WINDMILLS_KEY, false);
    assert.equal(world.looks.frame(), 1);
    assert.deepEqual(world.queued(), ['11,10'], 'the farm with a mill');

    setPref('someOtherSetting', 3);
    world.queue.length = 0;
    assert.equal(world.looks.frame(), 0, 'another setting rebuilds no town');
    assert.deepEqual(world.queued(), []);
  } finally {
    forgetPrefs();
  }
});

test('a town pixel in flight as the look changes is built again once it stands', () => {
  forgetPrefs();
  try {
    const world = streamedWorld([]);
    world.inFlight.set('10,10', {});
    world.inFlight.set('12,10', {});
    setPref('gateFloorHidden', false);
    world.looks.frame();
    assert.equal(world.looks.waiting, 2);

    world.inFlight.clear();
    world.built.set('10,10', gateTown);
    world.built.set('12,10', wilds);
    world.looks.frame();
    assert.deepEqual(world.queued(), ['10,10'], 'the town is built again; the wilderness pixel is left alone');
    assert.equal(world.looks.waiting, 0);
  } finally {
    forgetPrefs();
  }
});

test('a town block that places the mill model in its own records counts as a mill with the switch off', () => {
  const townMod = {
    px: 0,
    py: 0,
    locBlocks: [{ layout: { windmills: [], models: [{ modelIdNum: WINDMILL_MODEL_ID }] } }],
  };
  assert.equal(holdsMill(townMod), true);
  assert.equal(holdsMill(wilds), false);
});

test("Daggerfall's own farm built with the switch off stands no mill, and still counts as a mill, so turning the switch on rebuilds it", () => {
  const classicFarm = tinyRmb(7, 'FARMAA01.RMB');
  classicFarm.rmbBlock.misc3dObjectRecords = [];
  const layout = layoutRmbBlock(classicFarm, { enhanced: true, windmills: false });
  assert.deepEqual(layout.windmills, []);
  const builtOff = { px: 0, py: 0, locBlocks: [{ dfBlock: classicFarm, layout }] };
  assert.equal(holdsMill(builtOff), true);

  const servedFarm = { ...classicFarm, fromWorldData: true };
  const servedLayout = layoutRmbBlock(servedFarm, { enhanced: true, windmills: false });
  assert.equal(holdsMill({ px: 0, py: 0, locBlocks: [{ dfBlock: servedFarm, layout: servedLayout }] }), false);
});

test('the living world turned off rebuilds the towns that stand people, and leaves the rest', () => {
  const skin = uiSkin();
  forgetPrefs();
  setUiSkin('enhanced');
  try {
    const peopled = { px: 13, py: 10, cityGates: [], locBlocks: null, population: {} };
    const world = streamedWorld([peopled, wilds]);
    setPref('livingWorld', false);
    assert.equal(world.looks.frame(), 1);
    assert.deepEqual(world.queued(), ['13,10']);
  } finally {
    setUiSkin(skin);
    forgetPrefs();
  }
});
