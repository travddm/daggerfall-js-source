// The per-pass counts of the `?perf=cpu` readout: which zone each renderer counter rise and each texture bind is
// credited to, across the renderer's frame reset, and the row the readout prints.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassCounts, passCountsLine, type RendererCounters } from '../../src/render/pass-counts.ts';

type Bind = [target: number, texture: unknown];

function fakeContext(): { gl: { bindTexture(target: number, texture: unknown): void }; binds: Bind[] } {
  const binds: Bind[] = [];
  return { gl: { bindTexture: (target, texture) => void binds.push([target, texture]) }, binds };
}

function freshStats(): RendererCounters & { bbCulled: number } {
  return { draws: 0, programBinds: 0, vaoBinds: 0, texBinds: 0, bbCulled: 0 };
}

test('each counter rise is credited to the zone open when it happens', () => {
  const { gl } = fakeContext();
  const stats = freshStats();
  const counts = new PassCounts(gl, stats);
  counts.enter('shadow');
  stats.draws++;
  stats.draws++;
  stats.programBinds++;
  counts.enter('batches');
  stats.draws++;
  stats.texBinds += 2;
  stats.vaoBinds++;
  counts.leave();
  stats.draws++;
  counts.endFrame();
  const window = counts.takeWindow();
  assert.deepEqual(window.get('shadow'), {
    draws: 2,
    programBinds: 1,
    vaoBinds: 0,
    texBinds: 0,
    glTextureBinds: 0,
    distinctTextures: 0,
  });
  assert.deepEqual(window.get('batches'), {
    draws: 1,
    programBinds: 0,
    vaoBinds: 1,
    texBinds: 2,
    glTextureBinds: 0,
    distinctTextures: 0,
  });
  assert.equal(window.size, 2, 'a draw outside every zone is credited to none');
  assert.equal(stats.draws, 4, 'the renderer still reads its own totals');
});

test('the frame reset credits nothing, and a zone open across it keeps what came before and after', () => {
  const { gl } = fakeContext();
  const stats = freshStats();
  const counts = new PassCounts(gl, stats);
  counts.enter('hud');
  stats.draws += 50;
  counts.endFrame();
  counts.enter('motor');
  stats.draws += 3;
  stats.draws = 0;
  stats.draws += 2;
  counts.leave();
  counts.endFrame();
  const window = counts.takeWindow();
  assert.equal(window.get('motor').draws, Math.round(5 / 2), 'three before the reset and two after, over two frames');
  assert.equal(window.get('hud').draws, 25);
});

test('the shadow maps draw total, written once after the pass, is credited to the shadow zone', () => {
  const { gl } = fakeContext();
  const stats = { ...freshStats(), shadowDraws: 0 };
  const counts = new PassCounts(gl, stats);
  counts.enter('shadow');
  stats.draws++;
  counts.enter('batches');
  stats.shadowDraws = 280;
  stats.draws += 4;
  counts.leave();
  counts.endFrame();
  stats.shadowDraws = 0;
  const window = counts.takeWindow();
  assert.equal(window.get('shadow').draws, 281);
  assert.equal(window.get('batches').draws, 4);
});

test('distinct textures are counted per frame, and a zone marked twice in a frame counts a texture once', () => {
  const { gl, binds } = fakeContext();
  const counts = new PassCounts(gl, freshStats());
  const brick = { id: 'brick' };
  const roof = { id: 'roof' };
  counts.enter('world');
  gl.bindTexture(1, brick);
  gl.bindTexture(1, roof);
  counts.enter('sky');
  gl.bindTexture(1, { id: 'clouds' });
  counts.enter('world');
  gl.bindTexture(1, brick);
  gl.bindTexture(1, null);
  counts.leave();
  counts.endFrame();
  for (let frame = 0; frame < 3; frame++) {
    counts.enter('world');
    gl.bindTexture(1, brick);
    counts.leave();
    counts.endFrame();
  }
  assert.equal(binds.length, 8, 'every bind still reaches the context');
  assert.deepEqual(binds[4], [1, null]);
  const world = counts.takeWindow().get('world');
  assert.equal(world.glTextureBinds, 2, 'six binds over four frames: an unbind is not a texture bind');
  assert.equal(world.distinctTextures, 1, 'two textures in the first frame, then one a frame: five over four frames');
});

test('a window starts fresh after it is taken', () => {
  const { gl } = fakeContext();
  const stats = freshStats();
  const counts = new PassCounts(gl, stats);
  counts.enter('flats');
  stats.draws += 7;
  counts.leave();
  counts.endFrame();
  counts.takeWindow();
  counts.endFrame();
  assert.equal(counts.takeWindow().size, 0);
});

test('the row lists zones in the time row order, then the rest', () => {
  const counts = new Map([
    ['flats', { draws: 683, programBinds: 3, vaoBinds: 173, texBinds: 280, glTextureBinds: 280, distinctTextures: 90 }],
    ['shadow', { draws: 307, programBinds: 0, vaoBinds: 12, texBinds: 40, glTextureBinds: 230, distinctTextures: 41 }],
    ['sky', { draws: 4, programBinds: 0, vaoBinds: 0, texBinds: 0, glTextureBinds: 17, distinctTextures: 5 }],
  ]);
  assert.equal(
    passCountsLine(counts, ['shadow', 'hud', 'flats']),
    '[perf] passes per frame: d draws, p program, v VAO, t texture binds; gl texture binds/distinct textures' +
      ' | shadow d307 p0 v12 t40 gl230/41 | flats d683 p3 v173 t280 gl280/90 | sky d4 p0 v0 t0 gl17/5',
  );
});
