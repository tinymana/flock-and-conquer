# Architecture

## Engine choice: PixiJS 8 (not Phaser 3)
Evaluated against the brief (§4: TypeScript, WebGL, fixed-timestep sim separate from rendering/UI, ECS, spatial hashing, authoritative multiplayer later):
- **PixiJS** is a renderer only. Our simulation owns time, physics, pathing and state; Pixi just draws it. Nothing in the engine competes with the sim loop, and the sim runs unchanged in Node (tests now, an authoritative server later).
- **Phaser** brings scenes, physics, input and its own update loop. That's useful for small games, but here we'd bypass most of it to keep a deterministic server-runnable sim, and its Arcade/Matter physics aren't deterministic across machines.
- The UI is DOM/HTML (brief §5: functional buttons, never baked into art), which Pixi doesn't fight.

## Layers
```
            ┌──────────── src/ui (DOM HUD, menu, input) ───────────┐
 player ──▶ │  Input → Command{order|build|place|fence|gate...}    │
            └───────────────┬──────────────────────────────────────┘
                            ▼ world.submit(cmd)   (applied at next tick, logged)
            ┌──────────── src/sim  (pure TS, deterministic) ───────┐
            │ World.step() @ 30 Hz:                                │
            │  commands → hashes → clusters → orders(dogs/units)   │
            │  → movement → sheep → predators → grass → economy    │
            │  → construction → territory → fog → AI → mission     │
            └───────────────┬──────────────────────────────────────┘
                            ▼ read-only
            ┌──────────── src/render (PixiJS) ─────────────────────┐
            │ terrain canvas (iso affine) · fog canvas · sprites   │
            │ (interpolated px→x) · fences · zones · overlays      │
            └──────────────────────────────────────────────────────┘
```
`src/game/session.ts` runs the fixed-timestep accumulator (max 6 catch-up ticks per frame) and renders with interpolation alpha.

## Entities & components
`Entity` (types.ts) is a bag of optional components (`sheep`, `dog`, `mover`, `pred`, `bld`, `human`, `veh`) plus shared transform/health/owner. Systems iterate entities and act on the components they care about. Entity order is stable, so iteration is deterministic. Dead entities are compacted every 150 ticks.

## Spatial queries
Two uniform-grid spatial hashes are rebuilt every tick: sheep (2-tile cells) and agents (4-tile cells). Neighbour, threat, capture and shearing queries touch only nearby buckets. Flocks are connected components of sheep within 2.4 tiles (union-find), recomputed every 3 ticks.

## Map
`GameMap`: terrain, grass, fertility (current/base), zone ids and building occupancy per tile. **Fences and gates live on tile edges** (`vEdge`/`hEdge` with owner and HP), so they physically split space: `resolve()` prevents tunnelling and pushes circles out of edges and solid cells; `wallForce()` gives steering repulsion; `canStep()` feeds A*.

## Pathfinding
A* (8-neighbour, no corner cutting through fences) with string-pulling. Straight-line checks run first, so most moves skip A*. Re-pathing is throttled per unit.

## Determinism & networking readiness
- Seeded `Rng` (sfc32) per world, plus a separate stream for AI so AI decisions never shift world randomness.
- Only `+ - * / sqrt` in the sim (IEEE-exact across engines); no trig, `Math.hypot`, `Math.random` or wall-clock reads.
- All input is `Command`s applied at tick boundaries and recorded in `commandLog`. `world.hash()` digests state.
- Tests prove: same seed + commands ⇒ identical hash; replaying the log reproduces the match.
- Multiplayer plan (Phase 5): authoritative server runs this same `World` in Node; clients send Commands and receive snapshots or hashes. Supabase is reserved for profiles, rankings and cloud saves only.

## Rendering
- **Ground:** painted top-down into one canvas (24 px/tile, procedural, colour-blended between tiles) and shown through an isometric affine matrix, so every tile is a true 2:1 diamond. Grass tiles repaint as they're eaten and regrow.
- **Fog:** one pixel per tile, linear-filtered, same transform.
- **Sprites:** foot-anchored, depth-sorted by screen y, mirrored by screen-space facing (the pack's art faces right only). Building sprites are anchored to the footprint's bottom vertex.
- **Animated 3D sheep:** the rigged sheep export has no animation clips, so `isorender.html` poses its skeleton procedurally (joint rotations about the body's sideways axis) and renders each frame in 8 directions; `packatlas.py` packs one atlas per breed with per-frame ground anchors.
- **Studio 3D models → sprites:** `tools/assets/isorender.mjs` renders GLBs with an orthographic camera matched to the game (45.25 px per tile, 30° elevation), and `postrender.py` pixelates them and records exact ground anchors. Fences render exactly one tile edge long in both directions.

## Performance (measured, not claimed)
Simulation only, Node 22, 2-core Intel Xeon @ 2.30 GHz (cloud VM), `tests/perf.bench.ts`:

| sheep | ms per sim tick | CPU ms per second @ 30 Hz |
|---:|---:|---:|
| 25 | 0.19 | 5.7 |
| 100 | 0.49 | 14.7 |
| 200 | 0.90 | 27.1 |
| 400 | 1.57 | 47.0 |
| 800 | 4.52 | 135.6 |

Rendering FPS has **not** been benchmarked on a real GPU; headless Chrome with software rendering (SwiftShader) is not representative. Use the in-game debug overlay (F3, "+100 sheep") on a desktop to measure.

## Saves
IndexedDB saves are not implemented yet (no persistent modes exist). `world.commandLog` plus seed is already a complete, compact replay format.
