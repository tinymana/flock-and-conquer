# CLAUDE.md — working on Flock & Conquer

You are the lead developer; the user is the creative director of Tiny Mana Studios and approves major gameplay, architecture and art decisions.

## Ground rules (from the master brief, §22)
- Do not silently change approved gameplay mechanics; record changes in DECISIONS.md.
- Do not remove functionality or add paid dependencies without approval.
- Never fabricate test results or performance numbers. Say where a number was measured.
- Request approval at phase checkpoints. Campaign, career, breeding and multiplayer wait until competitive skirmish is proven fun.
- Sheep are never directly controlled. All flock movement comes from autonomous behaviour and pressure.
- All balance numbers live in `src/config/balance.ts`.
- Playable functionality over decorative UI. UI buttons are live HTML, never baked into art.
- Don't present missing assets as finished; no emoji stand-ins. Log gaps in ASSET_MANIFEST.md.

## Layout
- `src/sim/` — deterministic simulation (no DOM, no Pixi). `world.ts` runs the fixed 30 Hz tick; systems: `sheep.ts`, `units.ts` (dog commands + movement), `predators.ts`, `economy.ts`, `territory.ts`, `fog.ts`, `ai.ts`, `mission.ts`; maps in `mapgen.ts`.
- `src/render/` — PixiJS renderer reading the sim; never writes to it.
- `src/ui/` — DOM HUD, menu, input → `Command`s submitted to the World.
- `src/game/session.ts` — the loop tying them together.
- `tools/assets/` — art pipelines (2D atlas re-extraction; 3D model → isometric sprite renders).
- `site/` — the public website; the game is published under `/play/`.

## Determinism
The sim uses only `Rng` (seeded) and `+ - * / sqrt`: no Math.random, no trig, no Date. Every input is a `Command` applied at a tick boundary and logged in `world.commandLog`. Tests check same seed + same commands = same `world.hash()`, and that replaying the log reproduces a match. Keep it that way.

## Before you commit
`npm test && npm run build && node tests/e2e/smoke.mjs`, then update CHANGELOG.md and the website's dev notes (`site/devnotes.json`).
