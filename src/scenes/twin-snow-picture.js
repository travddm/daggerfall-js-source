// @ts-check
// The picture Snowfall's snow layer wears where the ground is a texture pack's.
//
// Snowfall draws its snow with its own 64-pixel albedo (snow_albedo.png, tiled every Surface.TextureWorldSize metres),
// whatever dresses the ground (DynamicSnow's material takes it from its own bundle through Mod.GetAsset). Over a pack's
// 256-pixel ground that puts two resolutions on one field. So where the snow lane's twin is one pack's set, summer and
// winter halves at one size, the snow wears that set's own winter grass record, tiled at the ground's tile size: the
// snow and the ground beside it then have one grain. Elsewhere it keeps the mod's albedo. This departs from DFU with
// Snowfall, which keeps the mix; it belongs to Snowfall on the snow lane, and Daggerfall's own ground (the Classic
// texture choice, or the default ground pack switched off) keeps the mod's picture.
//
// The picture is taken from the layers the ground set uploaded (scenes/groundSets.js makeSet), never from the texture
// door: a set built before the packs were ready is Daggerfall's own records, and a 256-pixel snow over it would be the
// same mix the other way round.

import { getWorldClimateSettings } from '../formats/mapsFile.js';

/** The ground record the picture is: Daggerfall's grass (DFU TerrainTexturing.cs `const byte grass = 2`). Its winter
 *  record is the snow-covered grass, snow from edge to edge in Snowfall's own surface masks. */
export const SNOW_PICTURE_RECORD = 2;

/**
 * @typedef {{ width: number, height: number, colors: Uint8Array }} GroundLayer
 * A ground set's layer, bottom row first (getColor32's order).
 */

/** The picture for each summer ground archive whose twin a pack dressed whole, by the archive's number. Module state,
 *  as the renderer's tile arrays outlive a scene. */
const pictures = new Map();

/**
 * Remember what the snow wears over the twin of `summerArchive`, from the halves that went up.
 * @param {number} summerArchive the summer ground archive (a zone's dress counts as its archive)
 * @param {{ modLayers: GroundLayer[] | null }} summerHalf the summer half as groundSets builds it
 * @param {{ modLayers: GroundLayer[] | null }} winterHalf the winter half as groundSets builds it
 */
export function keepTwinSnowPicture(summerArchive, summerHalf, winterHalf) {
  const summer = summerHalf.modLayers?.[SNOW_PICTURE_RECORD];
  const winter = winterHalf.modLayers?.[SNOW_PICTURE_RECORD];
  const oneSize = summer && winter && summer.width === winter.width && summer.height === winter.height;
  if (!oneSize) {
    pictures.delete(summerArchive);
    return;
  }
  // A copy, opaque: the set's own layers carry the puddle mask in their alpha, and the ground cache may drop them.
  const colors = new Uint8Array(winter.colors);
  for (let i = 3; i < colors.length; i += 4) colors[i] = 255;
  pictures.set(summerArchive, { width: winter.width, height: winter.height, colors });
}

/**
 * The picture Snowfall's snow wears over `summerArchive`'s ground, or null for the mod's own albedo.
 * @param {number} summerArchive
 * @returns {GroundLayer | null}
 */
export function twinSnowPicture(summerArchive) {
  return pictures.get(summerArchive) ?? null;
}

/**
 * The picture for the ground of the climate at `climateIndex` (the map's climate index), read each frame: the ground set
 * is built after the climate is first met, and built again when its pack changes. A neighbouring climate's ground
 * under the same snow keeps this climate's picture.
 * @param {number} climateIndex
 * @returns {GroundLayer | null}
 */
export function twinSnowPictureOfClimate(climateIndex) {
  if (climateIndex !== lastClimate.index) {
    lastClimate.index = climateIndex;
    lastClimate.groundArchive = getWorldClimateSettings(climateIndex)?.groundArchive ?? -1;
  }
  return twinSnowPicture(lastClimate.groundArchive);
}

/** The last climate asked and its ground archive: the climate settings are a new object each time they are read. */
const lastClimate = { index: Number.NaN, groundArchive: -1 };

/** Test seam. */
export function _resetTwinSnowPictures() {
  pictures.clear();
}
