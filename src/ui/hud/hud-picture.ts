// One classic HUD picture (the vitals bars, the compass): the worn UI pack's picture when a pack is worn, at the
// classic size (nativePanel.loadImg's rule), else the IMG file's own. The compass's own pictures follow GUI/GUIFilterMode
// while the game runs; a pack's picture keeps the sampler the pack gave it, at load and after.
import { bitmapToColor32 } from '../../formats/color32Order.js';
import { parseWorldFilterMode, samplerFilterWord } from '../../render/world-texture-filter.ts';
import { getString, onSettingChange } from '../../systems/settings/settings.js';
import { packImgTexture } from '../packArt.js';

type Bitmap = { width: number; height: number; data: ArrayLike<number> };
type Palette = { get(index: number): { r: number; g: number; b: number } };

/** What loadHud hands in: the file reader, the IMG reader, the palette and the renderer. */
export type HudPictureSource = {
  fetchBytes(name: string): Promise<Uint8Array>;
  ImgFile: new () => { load(bytes: Uint8Array, name: string, palette: Palette): void; getDFBitmap(): Bitmap };
  palette: Palette;
  renderer: HudRenderer;
};

/** The renderer as a HUD picture uses it. `gl` and `_forgetTextureShadows` are there in the game; a test's stub may
 *  have neither, and then a picture is not followed. */
type HudRenderer = {
  uploadTexture(archive: string, record: string, color32: unknown, opts?: object): unknown;
  gl?: WebGL2RenderingContext;
  _forgetTextureShadows?(): void;
};

/** Upload options, plus whether the picture follows GUI/GUIFilterMode while the game runs. */
type HudPictureOptions = { followGuiFilter?: boolean } & Record<string, unknown>;

export type HudPicture = { tex: unknown; w: number; h: number };

/** Loads one picture; `opts` are the upload's options (its sampler). */
export async function loadHudPicture(
  source: HudPictureSource,
  name: string,
  opts: HudPictureOptions = {},
): Promise<HudPicture> {
  const { followGuiFilter = false, ...uploadOptions } = opts;
  const img = new source.ImgFile();
  img.load(await source.fetchBytes(name), name, source.palette);
  const bmp = img.getDFBitmap();
  const packed: unknown = await packImgTexture(source.renderer, name);
  const tex = packed ?? source.renderer.uploadTexture('img', name, bitmapToColor32(bmp, source.palette), uploadOptions);
  if (followGuiFilter && packed == null) followGuiFilterMode(source.renderer, tex);
  return { tex, w: bmp.width, h: bmp.height };
}

/** The compass filter as a sampler word. */
const guiFilterWord = (): 'nearest' | 'linear' =>
  samplerFilterWord(parseWorldFilterMode(getString('GUI', 'GUIFilterMode')));

/** DFU's HUDCompass samples its two pictures with GUI/GUIFilterMode, Point by default; the bars keep Point. */
export function compassPictureOptions(): HudPictureOptions {
  return { sampler: { filter: guiFilterWord() }, followGuiFilter: true };
}

/** The pictures that follow GUI/GUIFilterMode, each with the renderer that uploaded it. */
const followed = new Map<unknown, HudRenderer>();
let stopListening: (() => void) | null = null;

/** Sets one picture's filter to the setting's. A HUD picture has no mip chain, so its minification is its magnification. */
function applyGuiFilter(tex: unknown, renderer: HudRenderer): void {
  const gl = renderer.gl;
  if (!gl) return;
  const filter = guiFilterWord() === 'linear' ? gl.LINEAR : gl.NEAREST;
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex as WebGLTexture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.bindTexture(gl.TEXTURE_2D, null);
  // The renderer remembers what each unit holds; this bind made that memory wrong.
  renderer._forgetTextureShadows?.();
}

/**
 * Keeps a picture on GUI/GUIFilterMode from now on. The picture takes the current filter at once, because the upload
 * cache may hand a texture made under another value (its key names the sampler it was made with).
 */
export function followGuiFilterMode(renderer: HudRenderer, tex: unknown): void {
  if (!renderer.gl || tex == null) return;
  followed.set(tex, renderer);
  applyGuiFilter(tex, renderer);
  stopListening ??= onSettingChange((section: string, key: string) => {
    if (section !== 'GUI' || key !== 'GUIFilterMode') return;
    for (const [picture, owner] of followed) applyGuiFilter(picture, owner);
  });
}

/** Forgets every followed picture and the setting listener (tests). */
export function _resetGuiFilterFollowers(): void {
  followed.clear();
  stopListening?.();
  stopListening = null;
}
