# Test Plan

## Automated (run before every commit)
| Suite | Command | What it proves |
|---|---|---|
| Simulation unit tests (17) | `npm test` | RNG determinism; spatial hash; fences block movement and A* routes round them; a sheep flees an approaching dog; panic chain reaction; flock clustering; **same seed + commands ⇒ same state hash**; **command-log replay reproduces a match**; **herding emerges** (a scripted handler using only Gather/Drive pens ≥ 8 of 25 sheep); gate refuses to close on a sheep; penning everything + closing wins Gold; grass eaten/regrows/overgrazing; shearing → wool → cash; outpost claim, contested freeze, neutralisation; construction cost/time/placement rules; rustling via corral; wolf kills unguarded sheep; guardian drives a wolf off; AI expands, earns and builds in 6 minutes |
| Browser smoke test | `npm run build && node tests/e2e/smoke.mjs` | Headless Chrome boots the built game: menu has 10 live buttons; herding loads 25 sheep and ticks; keyboard + map click issues Gather; debug overlay renders; skirmish sidebar builds, readies and places a structure; AI expands; **no console errors**. Screenshots in `tests/e2e/out/` |
| Website check | `npm run build && node tests/e2e/site.mjs` | Site renders, dev-note filters work, **Play here** boots the game in a frame, phone layout, no console errors |
| Sim performance | `npx vitest run tests/perf.bench.ts --silent=false` | ms per tick at 25–800 sheep (results in ARCHITECTURE.md) |

Latest run (Dec 8 2026, cloud VM): 17/17 unit tests pass; smoke test all checks pass.

## Manual review checklist (creative director)
- [ ] Herding feels like a skill: fast approaches scatter, steady pressure moves the flock, lie-down calms it.
- [ ] A badly placed dog can split the flock at the gate.
- [ ] Stubborn sheep stand off; one spooked sheep can set the flock running.
- [ ] Gate can't be shut on a sheep; trial completes and reports a medal.
- [ ] Skirmish: claim a zone with an outpost; watch it contest when the rival arrives.
- [ ] Rustle rival sheep into your pen; sabotage an undefended outpost with a farmhand.
- [ ] Wolves raid; a Pyrenees drives them off.
- [ ] Domination countdown triggers and resolves.
- [ ] Performance on your desktop: F3 → "+100 SHEEP" a few times; note FPS.

## Not yet covered
Rendering FPS on real GPUs; long-match AI balance; cross-browser determinism (same-engine determinism is tested); save/load (not implemented).
