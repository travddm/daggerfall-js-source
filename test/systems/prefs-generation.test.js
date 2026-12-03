// A .js test: it imports the settings screen, which is browser code that the Node type check (tsconfig.node.json) must
// not pull in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../src/world/landView.js';
import '../../src/world/outdoors.js';
import '../../src/systems/featureLanes.js';
import { _resetForTests as resetSettings } from '../../src/systems/settings/settings.js';
import {
  getPref,
  prefsGeneration,
  resetPrefs,
  setOpen,
  setPref,
  _resetForTests as forgetPrefs,
} from '../../src/systems/uiPrefs.js';
import { _resetModSettings } from '../../src/systems/modSettings.js';
import { _resetRenderScaleDoor } from '../../src/systems/renderScale.js';
import { GRAPHICS_PRESETS } from '../../src/systems/graphicsPresets.js';
import { applyGraphicsPreset, tileStates } from '../../src/ui/enhanced/enhancedMenu.js';
import { classicRenderingRow } from '../../src/ui/enhanced/classic-rendering-row.ts';

function fresh() {
  forgetPrefs();
  resetSettings();
  _resetModSettings();
  _resetRenderScaleDoor();
}

/** Just enough of an element for the Classic rendering row's builder. */
function fakeNode() {
  const node = {
    className: '',
    textContent: '',
    type: '',
    dataset: {},
    attrs: {},
    children: [],
    onclick: null,
    append: (...nodes) => node.children.push(...nodes),
    setAttribute: (name, value) => {
      node.attrs[name] = value;
    },
  };
  return node;
}

test('every write of a preference moves the generation, and a read does not', () => {
  fresh();
  try {
    const start = prefsGeneration();
    getPref('enhancedLighting');
    assert.equal(prefsGeneration(), start, 'a read is no change');
    setPref('enhancedLighting', false);
    const afterWrite = prefsGeneration();
    assert.ok(afterWrite > start, 'a write moves it');
    setPref('enhancedLighting', false);
    assert.ok(prefsGeneration() > afterWrite, 'every write moves it, as modSettingsGeneration does');
    const beforeReset = prefsGeneration();
    resetPrefs();
    assert.ok(prefsGeneration() > beforeReset, 'a reset to the defaults moves it');
    const beforeOpen = prefsGeneration();
    setOpen('graphics', 'sky', true);
    assert.equal(prefsGeneration(), beforeOpen, 'an open group on the settings screen is not a setting');
  } finally {
    fresh();
  }
});

test('the Quality preset moves the generation: it writes through the preference store', () => {
  fresh();
  globalThis.location = { search: '' };
  try {
    for (const preset of GRAPHICS_PRESETS) {
      const before = prefsGeneration();
      applyGraphicsPreset(preset);
      assert.ok(prefsGeneration() > before, `${preset.id} moves it`);
    }
  } finally {
    delete globalThis.location;
    fresh();
  }
});

test('the Classic rendering row moves the generation, On and Off', () => {
  fresh();
  globalThis.document = { createElement: fakeNode };
  globalThis.location = { search: '' };
  const press = (button) => button.onclick({ stopPropagation() {} });
  const drawBar = () => classicRenderingRow(tileStates, () => {}).children[1].children[0];
  try {
    const beforeOn = prefsGeneration();
    press(drawBar().children[1]);
    assert.equal(getPref('enhancedLighting'), false, 'Classic is on');
    assert.ok(prefsGeneration() > beforeOn, 'On moves it');
    const beforeOff = prefsGeneration();
    press(drawBar().children[0]);
    assert.equal(getPref('enhancedLighting'), true, 'the standard look is back');
    assert.ok(prefsGeneration() > beforeOff, 'Off moves it');
  } finally {
    delete globalThis.document;
    delete globalThis.location;
    fresh();
  }
});
