// The Land view distance row, applied while the world runs. The row writes two stores (landView.js landViewWrite):
// the enhanced lane's preference and Daggerfall Unity's Experimental/TerrainDistance, which the classic Video row
// also writes alone. Each frame this asks whether either store moved, and when the radius the lane reads differs from
// the streamed grid's, it resizes the grid the way a pixel crossing does: the pixels now out of range are torn down at
// once, and the new ones join the build queue and stream in, nearest first, while the far ring keeps drawing the land
// that is not built yet. Daggerfall Unity sets the radius before play; changing it live is the port's addition.
//
// The lane (enhanced or classic outdoors) is fixed when the world mounts, because the switches that choose it still
// apply at the next start. Reading the lane again here would swap stores and caps under a running world.
import { enhancedOutdoors, landViewRead } from './landView.js';
import { prefsGeneration } from '../systems/uiPrefs.js';
import { onSettingChange } from '../systems/settings/settings.js';

export interface MapPixel {
  px: number;
  py: number;
}

/** The world host's StreamingWorldState (world/streamingWorld.js), as far as this module uses it. */
export interface StreamedGrid {
  terrainDistance: number;
  resize(terrainDistance: number): { load: MapPixel[]; unload: MapPixel[] };
  release(px: number, py: number): void;
}

/** What the world host lends once its grid stands. */
export interface LandViewHost {
  /** The streamed grid. */
  state: StreamedGrid;
  /** The build queue the frame's pump spends. */
  queue: MapPixel[];
  /** Frees a pixel's drawing, as a crossing's teardown does; the grid releases the pixel after. */
  tearDown(px: number, py: number): void;
  /** The place cache's size per kind (scenes/dataPipeline.js keepPlaces). */
  keepPlaces(kind: string, count: number): void;
  /** Runs after the grid moved, for the host's own holders of the radius (the haze, World of Daggerfall's slots). */
  resized(distance: number): void;
}

export interface LiveLandView {
  /** The radius the world uses now. */
  distance(): number;
  /** Hands over the grid; frames before it change nothing. */
  attach(host: LandViewHost): void;
  /** Once a frame: follows the row, and answers whether the grid moved. */
  frame(): boolean;
}

type ReadLandView = (options: { enhanced: boolean }) => number;
type SettingListener = (section: string, key: string, value: string) => void;

/** The place cache keeps one whole view's worth of pixels warm: the (2d+1)^2 grid. */
export function viewPixelCount(distance: number): number {
  return (2 * distance + 1) ** 2;
}

/**
 * Whether either store moved since the last call: the preferences' change counter, or a write of the classic key.
 * The counter does not see a settings write, so that one is heard through the settings store's listener.
 */
export function watchLandViewStores({
  generation = prefsGeneration,
  subscribe = onSettingChange,
}: {
  generation?: () => number;
  subscribe?: (listener: SettingListener) => unknown;
} = {}): () => boolean {
  let seenGeneration = generation();
  let settingWritten = false;
  subscribe((section, key) => {
    if (section === 'Experimental' && key === 'TerrainDistance') settingWritten = true;
  });
  return () => {
    const now = generation();
    const moved = now !== seenGeneration || settingWritten;
    seenGeneration = now;
    settingWritten = false;
    return moved;
  };
}

/** `enhanced` is the lane at mount; `read` and `storesMoved` are for tests. */
export function createLiveLandView({
  enhanced = enhancedOutdoors(),
  read = landViewRead as ReadLandView,
  storesMoved = watchLandViewStores(),
}: {
  enhanced?: boolean;
  read?: ReadLandView;
  storesMoved?: () => boolean;
} = {}): LiveLandView {
  let distance = read({ enhanced });
  let host: LandViewHost | null = null;
  return {
    distance: () => distance,
    attach(lent) {
      host = lent;
    },
    frame() {
      if (host === null || !storesMoved()) return false;
      const wanted = read({ enhanced });
      if (wanted === host.state.terrainDistance) return false;
      distance = wanted;
      const { load, unload } = host.state.resize(wanted);
      for (const pixel of unload) {
        host.tearDown(pixel.px, pixel.py);
        host.state.release(pixel.px, pixel.py);
      }
      host.queue.push(...load);
      host.keepPlaces('pixel', viewPixelCount(wanted));
      host.resized(wanted);
      return true;
    },
  };
}
