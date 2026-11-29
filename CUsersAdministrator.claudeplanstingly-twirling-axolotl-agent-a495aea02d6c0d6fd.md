Exploration plan for MyWorld performance audit:
1. Read light.js/world.js/save.js/storage.js/redstone.js/main.js/chunk.js.
2. Analyze incremental light cost, explosion bulk path, dirty flags, neighbor rebuilds.
3. Analyze save serialization frequency, diff growth, storage fallback.
4. Analyze redstone propagation complexity, crop/spawner iteration, fluid throttle.
5. Report concrete lines/functions and quick-win optimizations.
