# Rendering performance

This page covers what keeps the renderer fast, how to measure a change, the switches that turn features off for
comparison, retro mode and render scale, and GPU memory release.

## Rules that hold

- **No graphics regressions** (decision 104). A change that could make a player's game look worse, or cost more to
  draw, ships as an option, and the current look stays reachable. Measure the default path on the base commit and on
  the change, on the same machine ([Measuring](#measuring)), and name in the pull request description the options that
  hold the old look.
- **No shader compile inside a frame.** A compile and link is a driver call that can stall for tens of milliseconds.
  - Every program is built with `buildProgram(gl, vs, fs, label)` in `src/render/glProgram.js`. A failure throws the
    driver's log.
  - Where the browser has `KHR_parallel_shader_compile` (`parallelCompile(gl)`), a pass starts its programs with
    `startPrograms` and builds them only when they report complete, without waiting.
  - Programs the renderer builds on demand are compiled ahead of use on idle time: `renderer.warmSteps()` lists them
    and `src/render/warmPrograms.js` runs one per `requestIdleCallback`. `renderer.lazyWarmSteps()` starts the feature
    passes the game meets later (`src/render/playPrograms.js`).
  - A new on-demand program goes into one of these lists.
  - The boot's longest links start as soon as the renderer exists: `src/render/boot-programs.ts` starts the lighting
    lane's world set and the volumetric clouds by the switches their hosts read later, and the terrain clip when a
    session before built it (`src/render/terrain-clip-hint.ts`). A world set starts its five programs together before it
    builds them (`worldSetPrograms` in `src/render/world-set-programs.ts`).
- **No per-frame allocation on hot paths.** Reuse typed arrays and scratch objects. Billboard batches mint every
  field at creation so each has one hidden class for life (`src/render/contract.js`).
- **Fewer state changes.** The renderer caches the bound program, VAO and textures and skips redundant binds. A
  foreign pass that changes them must call `markForeignPass()` ([renderer.md](renderer.md#foreign-passes)).
- **Frustum culling.** `src/render/frustum.js` tests bounds against the view planes (`localAabb`, `transformedAabb`,
  `flatBatchAabb`); `src/render/bounds.js` measures spheres at upload (`boundsOf`, `batchVisible`). The test is
  conservative: a box that straddles the frustum is drawn, so padding bounds generously is safe. `?cull=off` disables
  it to check a suspected wrong bound.
- **Static batching.** A map pixel's static models are merged into one mesh per texture at build time
  (`src/render/staticBatch.js`).
- **Billboard arena.** Billboard quads come from shared index arenas (`BB_ARENA_QUADS`, `arenaTake`, `arenaGive`)
  instead of one buffer per batch.
- **Work off the frame.** Terrain grids, horizon rings and texture decodes are built on workers or in steps across
  frames (`uploadTileArraySteps`). The frame only draws.
- **Textures are evicted.** The texture cache tracks which place uses which texture and evicts unused ones
  (`evictTexture`). A draw that finds a texture still decoding asks again on a later frame.

## Measuring

| Tool | How | Gives |
| --- | --- | --- |
| FPS counter | `?fps`, or the Show FPS preference | Frames per second, frame time, draws and binds from `renderer.stats`, GPU name and frame size. |
| Perf meter | `?perf` (`src/render/perfMeter.js`) | One console line every `PERF_EVERY` world frames: GPU time from `beginFrame` to the resolve, and pass counts. `?perf=zones` splits GPU time by pass (shadow, world, air ...). Needs `EXT_disjoint_timer_query_webgl2` (Chrome has it; Firefox and Safari mostly do not). `?perf=cpu` times the same zones on the page's main thread, on every browser, and adds a second row: each zone's draws and program, VAO and texture binds as `renderer.stats` counts them, then the context's texture binds and distinct textures (`src/render/pass-counts.ts`). The counting adds about 0.6 ms of main-thread time a frame while it is on; without `?perf=cpu` nothing is installed. |
| Perf probe | `ARENA2_PATH=... npm run perf` (`tools/perfProbe.mjs`) | Boots the real game in Playwright and logs FPS, frame time, script time, draws and texture binds for a city, the open road and a dungeon. `HEADED=1` uses the machine's GPU; headless runs on SwiftShader and its numbers are relative only. `SCENES=` picks scenes; `OUT=` appends JSON rows. |
| Frame stats in a probe | `window.__renderer.stats` with `?shot` | The same counters, read by a script. |

Run the probe before and after a change on the same machine; the difference is the change. A headless number is not
a real GPU number.

## Switches for comparison

Each switch reads the URL once at scene build through `src/systems/pageQuery.js`.

| Switch | Turns off or changes |
| --- | --- |
| `?lighting=classic` | The enhanced lighting lane (and with it shadows and the air pass). |
| `?air=off` | The air pass: ambient occlusion, bloom, shafts, eye adaptation. |
| `?contact=off` | Contact shadows. |
| `?clusters=off` | Clustered lights; every fragment loops over every light. |
| `?shadowcache=off` | The static shadow-caster cache. |
| `?sky=classic` / `?sky=dynamic` | The enhanced sky; or forces Dynamic Skies. |
| `?clouds=off` | Volumetric clouds. |
| `?water=off` | The enhanced water surface. |
| `?wisps=off` | Wind wisps. |
| `?cull=off` | Frustum culling. |
| `?renderscale=<tier>` | Render scale ([below](#render-scale-and-retro-mode)). |
| `?exposure=<n>` | The enhanced lane's exposure, for tuning. |

## Render scale and retro mode

Both draw the world into a smaller image and present it to the canvas. They share one path in the renderer
(`_retroBegin`, `_presentRetroFrame`, using `src/render/retroPass.js`). The renderer asks for both settings once per
world frame, so a change applies on the next frame.

- **Render scale** (`src/systems/renderScale.js`, preference `renderScale`, tiers in `RENDER_SCALES`, override
  `?renderscale=`). Below 1, the world image is the world viewport times the scale, presented with linear filtering
  and no effects. At 1 there is no extra image. Screen-space kernels (bloom blur, bolt width) are sized in the image's
  pixels.
- **Retro mode** (`src/systems/retroMode.js`, Daggerfall Unity's settings `Video.RetroRenderingMode`,
  `PostProcessingInRetroMode`, `UseMipMapsInRetroMode`, `RetroModeAspectCorrection`, `PalettizationLUTShift`). The world
  draws into 320x200 or 640x400 (320x154 or 640x308 with the docked large HUD) and is point-sampled up, with optional
  posterize or palettize post-processing. Retro mode wins over render scale. The settings screen shows the first three
  keys as the Classic picture, Classic aspect and Classic colours rows (`src/systems/features.js`); the rows write the
  keys themselves, so a Daggerfall Unity settings file keeps its meaning. 640x400 is labelled "(sharper)", not classic:
  no source shows the original game drew at that size. The Classic rendering preset in the Quality section
  (`src/systems/classic-rendering-preset.ts`) sets 320x200, 4:3, palettization, no mip maps, ground sharpness Off, Mip
  quality Standard, land view distance 3, Enhanced lighting Off, Enhanced environments Off (the painted sky),
  `FieldOfView` 60 and the Point texture filter the first time it is turned on. It switches between two graphics
  profiles, standard and classic, stored in the `graphicsProfiles` preference: each holds every Graphics tab setting and
  Features row, and the choices in their drawers (a row's parts, a mod's modules and dials). Both share the display
  settings the machine needs (resolution, fullscreen, frame rate, VSync, run in background) and a mod's sound dials
  (`src/ui/enhanced/classic-rendering-row.ts` `graphicsProfileScope`). On stores the standard settings and puts the
  classic ones in place; Off stores the classic ones and puts the standard ones back exactly. A change made under either
  profile stays with it, across reloads.
- **Classic distance shading** (`src/render/classic-distance-shading.ts`, source
  `src/systems/distance-shading-setting.ts`). Before the present, a full-screen pass reads the image's depth and
  draws up to two fades over it:
  - the row's To fog colour (preference `classicDistanceShading`, `off` by default, or `fog`): each pixel moves in 64
    steps toward the frame's fog colour over the fog's own distance, or over 30 m under a black fog;
  - Daggerfall Unity's Color Boost dungeon falloff (`Effects/ColorBoostDungeonFalloff`, 0 to 8, read while
    `Effects/ColorBoostEnable` is on, as in DFU): in dungeons only, each pixel moves toward black by
    min(eye depth / 90 m, 1) x falloff. A dungeon is an indoor frame (opaque black clear) without DFU's interior fog
    (exponential 0.001, black).

  It needs the world in an image, so with retro mode and render scale off it opens a full-size one (the cost of the
  option, on top of the pass). With both off, nothing of it is built; the renderer asks its source once per world
  frame.
- Leaving all three returns to drawing straight to the canvas, and the renderer frees the image and depth it used.

## GPU memory and context loss

- `src/render/glRelease.js` releases GL contexts when the page goes away (`onPageGone`, `loseGlContext` through
  `WEBGL_lose_context`), so a closed tab gives back its GPU memory. `main.js` registers the game's context; a pass or
  lab that creates its own context must register it too.
- Owners release what they create: textures, meshes, batches, render targets. A scene's `dispose` releases its
  resources; leaving that out leaks GPU memory across scene changes.

## Tests for rendering

- `test/render/` holds the renderer's unit tests (about 140 files). They import render modules and test their pure
  functions: bounds, culling, light lists, cluster assignment, retro sizes, shader maths through `test/glsl.mjs`.
- A WebGL2 context is not available under `node --test`. Code that needs one is checked by Playwright probes in
  `tools/` (for example `tools/lightClusterProbe.mjs`, `tools/cloudNoiseProbe.mjs`), which compile, draw and read the
  frame back in headless Chromium.
- A visible change is verified in the running game, on a real GPU, in each lane the change can reach (classic and
  enhanced), and at the sizes it affects.
