// A .js test: it loads the HUD, which is browser code the Node type check (tsconfig.node.json) must not pull in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHud } from '../../../src/ui/hud/hud.js';
import { _resetGuiFilterFollowers, followGuiFilterMode } from '../../../src/ui/hud/hud-picture.ts';
import { setValue, _resetForTests as resetSettings } from '../../../src/systems/settings/settings.js';
import { E, stateGl } from '../../retroGl.mjs';

/** A renderer whose uploads are textures on a recording GL, as the HUD's loader asks for them. */
function recordingRenderer() {
  const { gl } = stateGl();
  const byRecord = new Map();
  let forgotten = 0;
  const renderer = {
    gl,
    uploadTexture: (archive, record) => {
      const tex = gl.createTexture();
      byRecord.set(record, tex);
      return tex;
    },
    _forgetTextureShadows: () => forgotten++,
  };
  return { renderer, byRecord, forgotten: () => forgotten };
}

class ImgFile {
  load() {}
  getDFBitmap() {
    return { width: 2, height: 2, data: new Uint8Array(4) };
  }
}

const filterOf = (tex) => [tex.params[E.TEXTURE_MIN_FILTER], tex.params[E.TEXTURE_MAG_FILTER]];

test('the compass pictures follow GUI/GUIFilterMode while the game runs; the bars keep theirs', async () => {
  resetSettings();
  _resetGuiFilterFollowers();
  try {
    const { renderer, byRecord, forgotten } = recordingRenderer();
    await loadHud({
      fetchBytes: async () => new Uint8Array(0),
      ImgFile,
      palette: { get: () => ({ r: 0, g: 0, b: 0 }) },
      renderer,
    });
    const compass = byRecord.get('COMPASS.IMG');
    const box = byRecord.get('COMPBOX.IMG');
    const bar = byRecord.get('MAIN03I0.IMG');

    setValue('GUI', 'GUIFilterMode', '1');
    assert.deepEqual(filterOf(compass), [E.LINEAR, E.LINEAR], 'Bilinear at once');
    assert.deepEqual(filterOf(box), [E.LINEAR, E.LINEAR]);
    assert.deepEqual(filterOf(bar), [undefined, undefined], 'a bar is not the compass');
    assert.ok(forgotten() > 0, 'the renderer is told its texture bindings moved');

    setValue('GUI', 'GUIFilterMode', '0');
    assert.deepEqual(filterOf(compass), [E.NEAREST, E.NEAREST], 'Point again');
  } finally {
    _resetGuiFilterFollowers();
    resetSettings();
  }
});

test('a followed picture takes the current filter at once, whatever sampler it was made with', () => {
  resetSettings();
  _resetGuiFilterFollowers();
  try {
    setValue('GUI', 'GUIFilterMode', '2');
    const { renderer } = recordingRenderer();
    const tex = renderer.uploadTexture('img', 'COMPASS.IMG');
    tex.params[E.TEXTURE_MIN_FILTER] = E.NEAREST;
    followGuiFilterMode(renderer, tex);
    assert.deepEqual(filterOf(tex), [E.LINEAR, E.LINEAR]);
  } finally {
    _resetGuiFilterFollowers();
    resetSettings();
  }
});

test('a renderer with no GL (a test stub) leaves the picture alone', () => {
  _resetGuiFilterFollowers();
  const tex = { params: {} };
  followGuiFilterMode({ uploadTexture: () => tex }, tex);
  assert.deepEqual(tex.params, {});
});
