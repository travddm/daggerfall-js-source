# Rendering

The hand-written WebGL2 renderer in `src/render/`: its frame, shaders, lighting, shadows, outdoor passes and
performance.

No graphics regressions (decision 104): a change that could make the game look worse, or cost more to draw, for a
player than it does today ships as an option, and the current look stays reachable. This covers rendering changes,
splits and moves, and features that leave core as mods (a look that leaves with a mod stays reachable by loading that
mod). Measure the default path against the base commit ([performance.md](performance.md#measuring)), and name in the
pull request description the options that hold the old look.

The pages are listed in [INDEX.md](INDEX.md).
