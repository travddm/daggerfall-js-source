// The `?perf=cpu` readout's counts row, through the real renderer and meter: the renderer's own bind helpers credit
// the zone open when they run, and with the readout off nothing is installed on the renderer or its context.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Renderer, WORLD_FRAME } from '../../src/render/renderer.js';
import { PERF_EVERY } from '../../src/render/perfMeter.js';
import { stateGl } from '../retroGl.mjs';

const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const SUN = new Float32Array([0, 1, 0]);

/** The shared stateful fake, behind a context that keeps what is assigned to it, as a real WebGL2 context does. */
function assignableContext() {
  const { gl, canvas } = stateGl();
  const context = new Proxy({}, { get: (own, key) => (Object.hasOwn(own, key) ? own[key] : gl[key]) });
  canvas.getContext = () => context;
  return { canvas, context };
}

/** Build a renderer while the page's query is `search`, and capture what the meter prints. */
function rendererAt(search) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'location');
  const info = console.info;
  const lines = [];
  const { canvas, context } = assignableContext();
  Object.defineProperty(globalThis, 'location', { value: { search }, configurable: true, writable: true });
  console.info = (line) => lines.push(String(line));
  const renderer = new Renderer(canvas);
  const restore = () => {
    console.info = info;
    if (saved) Object.defineProperty(globalThis, 'location', saved);
    else delete globalThis.location;
  };
  return { renderer, context, lines, restore };
}

test('?perf=cpu: the counts row credits the renderer binds and the textures a zone used', () => {
  const { renderer, context, lines, restore } = rendererAt('?perf=cpu');
  try {
    const program = context.createProgram();
    const vao = context.createVertexArray();
    const brick = context.createTexture();
    const roof = context.createTexture();
    for (let frame = 0; frame < PERF_EVERY; frame++) {
      renderer.beginFrame(IDENTITY, IDENTITY, SUN, WORLD_FRAME);
      renderer._perf.markCpu('probe');
      renderer._use(program);
      renderer._bindVao(vao);
      renderer._bindTex0(brick);
      renderer._bindTex0(roof);
      renderer._bindTex0(brick);
      renderer._perf.markCpu('after');
      renderer.drawScreenQuad(context.createTexture(), { x: 0, y: 0, w: 10, h: 10 });
    }
  } finally {
    restore();
  }
  const rows = lines.filter((line) => line.startsWith('[perf]')).flatMap((line) => line.split('\n'));
  assert.equal(rows.length, 2, `one window: its time row and its counts row\n${lines.join('\n')}`);
  assert.match(rows[0], /^\[perf\] cpu /, 'the time row is first, as it was');
  const probe = rows[1].split(' | ').find((cell) => cell.startsWith('probe '));
  assert.equal(probe, 'probe d0 p1 v1 t3 gl3/2', rows[1]);
});

test('readout off: no meter, the renderer counters stay plain fields and the context is not wrapped', () => {
  for (const search of ['', '?perf', '?perf=zones']) {
    const { renderer, context, restore } = rendererAt(search);
    try {
      assert.equal(renderer._perf?.passCounts ?? null, null, `no counting under "${search}"`);
      for (const name of ['draws', 'programBinds', 'vaoBinds', 'texBinds', 'shadowDraws']) {
        const field = Object.getOwnPropertyDescriptor(renderer.stats, name);
        assert.ok('value' in field, `stats.${name} is a plain field under "${search}"`);
      }
      assert.equal(Object.hasOwn(context, 'bindTexture'), false, `bindTexture is the context's own under "${search}"`);
    } finally {
      restore();
    }
  }
});
