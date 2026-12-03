// @ts-check
// The size of the blood marks' ring. The gore tier sets how many marks stay before the oldest is reused. The ring is a
// GPU vertex buffer of that many quads, so a new tier builds a new ring: the newest marks move into it, oldest first,
// as the same objects, so the pools still spreading and the prints still drying keep their marks.
import { createBloodDecalPool, writeDecalQuad, DECAL_FLOATS } from './bloodDecals.js';

/**
 * @typedef {object} BloodRing
 * @property {any} pool the ring of marks (bloodDecals.js createBloodDecalPool)
 * @property {any} batch the renderer's decal batch the ring draws from
 * @property {Float32Array} mirror every slot's floats, as uploaded
 */

/**
 * How many marks the ring holds for the settings as they are now.
 * @param {{ capacity?: () => number } | null | undefined} settings
 * @returns {number}
 */
export function ringCapacity(settings) {
  return Math.max(1, Math.floor(settings?.capacity?.() ?? 1000));
}

/**
 * Builds the ring again at `capacity` when that differs from the ring's size, and answers the new ring, or null when
 * the size is unchanged. The old batch is destroyed. The kept marks are written to the new mirror and uploaded in one
 * call, and `dirty` is emptied, because its slot numbers belong to the old ring.
 * @param {{ pool: any, batch: any, renderer: any, capacity: number, rng?: () => number, dirty: number[] }} ring
 * @returns {BloodRing | null}
 */
export function resizeBloodRing({ pool, batch, renderer, capacity, rng = Math.random, dirty }) {
  if (!pool || capacity === pool.capacity) return null;
  const kept = pool.decals().slice(-capacity);
  const next = createBloodDecalPool({ capacity, rng });
  for (const mark of kept) next.adopt(mark);
  renderer.destroyDecalBatch?.(batch);
  const nextBatch = renderer.createDecalBatch(capacity);
  const mirror = new Float32Array(capacity * DECAL_FLOATS);
  for (const mark of kept) writeDecalQuad(mirror, mark.slot * DECAL_FLOATS, mark, mark.uv);
  if (kept.length) renderer.writeDecalSlot(nextBatch, 0, mirror.subarray(0, kept.length * DECAL_FLOATS));
  dirty.length = 0;
  return { pool: next, batch: nextBatch, mirror };
}
