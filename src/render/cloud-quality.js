// @ts-check
// The volumetric clouds' quality tiers, and the Cloud quality row applied while the game runs.
//
// A tier sets the march's steps, which the clouds read each frame, and the size of three render targets: the sky map and
// the shadow map with its scratch. A change re-creates the three targets at the new size, in the clouds' own draw path
// (VolumetricClouds.update), so no texture is bound outside the frame's own passes:
// - The old sky map is scaled into the new one, so the sky keeps its clouds while the next sweep marches them again.
// - The shadow map starts all light and is marched whole in the same update, so the ground never shows a lit frame.
import { watchPref } from '../systems/pref-watch.js';
import { createRenderTarget, withTarget, frameTarget } from './renderTarget.js';

/** The quality tiers: the sky map's texels, the march's steps, the shadow map's texels and steps. */
export const QUALITY = Object.freeze({
  lo: Object.freeze({ width: 512, height: 128, steps: 32, light: 4, shadow: 256, shadowSteps: 8, cells: 3 }),
  default: Object.freeze({ width: 1024, height: 256, steps: 56, light: 5, shadow: 512, shadowSteps: 12, cells: 8 }),
  hi: Object.freeze({ width: 2048, height: 512, steps: 80, light: 6, shadow: 1024, shadowSteps: 16, cells: 8 }),
});

export const CLOUD_QUALITY_PREF = 'cloudQuality';

/**
 * One tier: the sky map's size, the march's steps and light steps, the shadow map's size and steps, the most cells drawn.
 * @typedef {{ width: number, height: number, steps: number, light: number, shadow: number, shadowSteps: number, cells: number }} CloudTier
 */
/** @typedef {ReturnType<typeof createRenderTarget>} RenderTarget */

/**
 * The part of VolumetricClouds a tier change reads and writes.
 * @typedef {object} CloudTargets
 * @property {WebGL2RenderingContext} gl
 * @property {CloudTier} q
 * @property {RenderTarget} map
 * @property {RenderTarget} shadowMap
 * @property {RenderTarget} shadowScratch
 * @property {Uint8Array} white
 * @property {number} sweeps
 * @property {number} stripe
 * @property {boolean} shadowFull
 * @property {unknown} pendingShift
 * @property {unknown} shadowStrips
 * @property {import('../systems/pref-watch.js').PrefWatch | null} qualityWatch
 */

/** The tier a stored value names; an unknown value is the default tier. @param {unknown} name */
export function cloudTier(name) {
  return Object.hasOwn(QUALITY, String(name)) ? QUALITY[/** @type {keyof typeof QUALITY} */ (name)] : QUALITY.default;
}

/** A follower of the Cloud quality row for clouds built from it. Clouds built at a tier a page door forced get none. */
export const watchCloudQuality = () => watchPref(CLOUD_QUALITY_PREF);

/** @param {WebGL2RenderingContext} gl @param {RenderTarget} target */
function deleteTarget(gl, target) {
  gl.deleteFramebuffer(target.fbo);
  gl.deleteTexture(target.tex);
}

/**
 * DRAW PATH. Moves the clouds to `tier`: three new targets, the old sky map scaled into the new one when it holds a
 * finished sweep, the shadow map marched whole again.
 * @param {CloudTargets} clouds
 * @param {CloudTier} tier
 * @param {number[]} viewport the caller's rect, restored after the copy
 */
export function resizeCloudTargets(clouds, tier, viewport) {
  const gl = clouds.gl;
  const oldMap = clouds.map;
  const map = createRenderTarget(gl, tier.width, tier.height, {
    filter: 'LINEAR',
    wrapS: 'REPEAT',
    wrapT: 'CLAMP_TO_EDGE',
  });
  if (clouds.sweeps > 0) {
    withTarget(gl, map, viewport, () => {});
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, oldMap.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, map.fbo);
    gl.blitFramebuffer(0, 0, oldMap.width, oldMap.height, 0, 0, map.width, map.height, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, frameTarget());
  }
  deleteTarget(gl, oldMap);
  deleteTarget(gl, clouds.shadowMap);
  deleteTarget(gl, clouds.shadowScratch);
  // Both shadow targets are born all light, as the constructor makes them: nothing samples an unmarched texel as shadow.
  const white = new Uint8Array(tier.shadow * tier.shadow * 4).fill(255);
  const shadowOptions = { filter: 'LINEAR', wrap: 'CLAMP_TO_EDGE', data: white };
  clouds.map = map;
  clouds.white = white;
  clouds.shadowMap = createRenderTarget(gl, tier.shadow, tier.shadow, shadowOptions);
  clouds.shadowScratch = createRenderTarget(gl, tier.shadow, tier.shadow, shadowOptions);
  clouds.q = tier;
  clouds.stripe = 0;
  clouds.shadowFull = true;
  clouds.pendingShift = null;
  clouds.shadowStrips = null;
}

/**
 * DRAW PATH, once a frame from VolumetricClouds.update: applies a changed Cloud quality row. Answers whether the
 * targets were re-created.
 * @param {CloudTargets} clouds
 * @param {number[]} viewport
 */
export function applyCloudQualityChange(clouds, viewport) {
  const watch = clouds.qualityWatch;
  if (!watch || !watch.changed()) return false;
  const tier = cloudTier(watch.value());
  if (tier === clouds.q) return false;
  resizeCloudTargets(clouds, tier, viewport);
  return true;
}
