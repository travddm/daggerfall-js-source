// Per-pass GL work counts for the `?perf=cpu` readout.
//
// The renderer already counts its draws and its program, VAO and texture binds in `renderer.stats`, and resets them
// at the start of each frame. This module turns those four counters into accessors while the readout is on, so each
// increment is credited to the perf zone open at that moment. It also wraps the context's `bindTexture`, because a
// pass's distinct textures need the texture objects, which the renderer's counters do not keep.
//
// Nothing here is installed unless `?perf=cpu` builds a meter, so a normal frame pays nothing for it.

/** The renderer counters this module credits to zones, in the order the readout prints them. */
export const COUNTED_STATS = ['draws', 'programBinds', 'vaoBinds', 'texBinds'] as const;

export type CountedStat = (typeof COUNTED_STATS)[number];

/**
 * The renderer writes the shadow maps' draw total once a frame, after the shadow pass and while another zone may be
 * open. Its rises are credited to the zone the replays ran in, as that zone's draws.
 */
const SHADOW_DRAWS_ZONE = 'shadow';

/** The part of `renderer.stats` this module reads. Other fields are left alone. */
export type RendererCounters = Record<CountedStat, number> & { shadowDraws?: number; [other: string]: unknown };

/** The part of a WebGL context this module wraps. */
export type TextureBinder = { bindTexture(target: number, texture: unknown): void };

/** One zone's totals over a readout window, and its textures in the current frame. */
type ZoneTally = Record<CountedStat, number> & {
  glTextureBinds: number;
  distinctTextureFrames: number;
  frameTextures: Set<unknown>;
};

/** One zone's means per frame over a window, rounded to whole numbers. */
export type ZoneCounts = Record<CountedStat, number> & { glTextureBinds: number; distinctTextures: number };

function emptyTally(): ZoneTally {
  return {
    draws: 0,
    programBinds: 0,
    vaoBinds: 0,
    texBinds: 0,
    glTextureBinds: 0,
    distinctTextureFrames: 0,
    frameTextures: new Set(),
  };
}

export class PassCounts {
  private readonly tallies = new Map<string, ZoneTally>();
  private open: ZoneTally | null = null;
  private frames = 0;

  constructor(gl: TextureBinder, stats: RendererCounters) {
    for (const name of COUNTED_STATS) this.creditIncrements(stats, name, name, () => this.open);
    if (typeof stats.shadowDraws === 'number') {
      this.creditIncrements(stats, 'shadowDraws', 'draws', () => this.tally(SHADOW_DRAWS_ZONE));
    }
    this.watchTextureBinds(gl);
  }

  /** Credit what is counted from now on to `zone`, until `leave` or the next `enter`. */
  enter(zone: string): void {
    this.open = this.tally(zone);
  }

  /** Stop crediting. Work done between zones is not counted, as the meter does not time it either. */
  leave(): void {
    this.open = null;
  }

  /**
   * Close a frame. A zone marked twice in one frame (the world draws either side of the sky) has one set of textures
   * for the frame, so a texture used in both spans counts once.
   */
  endFrame(): void {
    this.frames++;
    for (const tally of this.tallies.values()) {
      tally.distinctTextureFrames += tally.frameTextures.size;
      tally.frameTextures.clear();
    }
  }

  /** The window's means per frame for each zone that did any counted work, then a fresh window. */
  takeWindow(): Map<string, ZoneCounts> {
    const frames = Math.max(1, this.frames);
    const perFrame = (total: number): number => Math.round(total / frames);
    const means = new Map<string, ZoneCounts>();
    for (const [zone, tally] of this.tallies) {
      const counts: ZoneCounts = {
        draws: perFrame(tally.draws),
        programBinds: perFrame(tally.programBinds),
        vaoBinds: perFrame(tally.vaoBinds),
        texBinds: perFrame(tally.texBinds),
        glTextureBinds: perFrame(tally.glTextureBinds),
        distinctTextures: perFrame(tally.distinctTextureFrames),
      };
      const idle = Object.values(counts).every((n) => n === 0);
      if (!idle) means.set(zone, counts);
    }
    this.tallies.clear();
    this.frames = 0;
    this.open = null;
    return means;
  }

  /**
   * Replace a plain counter with an accessor that credits each rise to a zone's `column`. A fall is the renderer's
   * reset at the frame's start: it credits nothing, and later rises count from the new value.
   */
  private creditIncrements(
    stats: RendererCounters,
    name: CountedStat | 'shadowDraws',
    column: CountedStat,
    creditTo: () => ZoneTally | null,
  ): void {
    let value = stats[name] as number;
    Object.defineProperty(stats, name, {
      configurable: true,
      enumerable: true,
      get: () => value,
      set: (next: number) => {
        const tally = next > value ? creditTo() : null;
        if (tally) tally[column] += next - value;
        value = next;
      },
    });
  }

  private tally(zone: string): ZoneTally {
    let tally = this.tallies.get(zone);
    if (!tally) {
      tally = emptyTally();
      this.tallies.set(zone, tally);
    }
    return tally;
  }

  private watchTextureBinds(gl: TextureBinder): void {
    const bindTexture = gl.bindTexture;
    gl.bindTexture = (target: number, texture: unknown): void => {
      const tally = this.open;
      if (tally && texture) {
        tally.glTextureBinds++;
        tally.frameTextures.add(texture);
      }
      bindTexture.call(gl, target, texture);
    };
  }
}

/**
 * The counts row of the readout, zones in `order` (the time row's order) first, then any others. Per zone:
 * draws, program, VAO and texture binds as the renderer counts them, then the context's own texture binds and the
 * distinct textures they bound. The renderer's counters miss work outside `renderer.js` (the shadow and air passes
 * bind most of their own state), which the context's count includes.
 */
export function passCountsLine(counts: Map<string, ZoneCounts>, order: readonly string[] = []): string {
  const zones = [...order.filter((zone) => counts.has(zone)), ...[...counts.keys()].filter((z) => !order.includes(z))];
  const cells = zones.map((zone) => {
    const c = counts.get(zone);
    return `${zone} d${c.draws} p${c.programBinds} v${c.vaoBinds} t${c.texBinds} gl${c.glTextureBinds}/${c.distinctTextures}`;
  });
  const legend = 'passes per frame: d draws, p program, v VAO, t texture binds; gl texture binds/distinct textures';
  return `[perf] ${[legend, ...cells].join(' | ')}`;
}
