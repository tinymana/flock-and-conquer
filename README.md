# FLOCK & CONQUER

**A real-time strategy game that takes sheep herding ridiculously seriously.** Tiny Mana Studios.

Command shepherds, sheepdogs and tractors in a late-'90s isometric RTS where the sheep have minds of their own. You never control a sheep: you position dogs, and the flock reacts to their pressure.

> Status: **Phase 0 + Phase 1 (herding prototype) + a 1v1 skirmish slice**, built for creative-director review. Campaign, career, multiplayer and the tech tree are deliberately not started (see [ROADMAP.md](ROADMAP.md)).

## Play

```bash
npm install
npm run dev          # http://localhost:5173
```

- **Herding Trial**: one Border Collie, one shepherd, 25 sheep, one pen. Pen them all and close the gate. Medals for time.
- **Skirmish**: Highland Union vs an AI Outback Collective on a seeded river map. Claim grazing zones with outposts, shear wool, rustle rival sheep, fight off wolves, and win by holding 70% of the pastures for 60 s.
- Direct links: `?mode=herding` · `?mode=skirmish&seed=any-text&ai=expansionist`

Controls: left-click/drag select · right-click move · `Shift` queue · `Ctrl+1-9` groups · `WASD`/edges pan · wheel zoom · dog commands `F` Gather, `T` Drive, `Z` Come Bye, `X` Away to Me, `C` Walk Up, `H` Hold, `V` Lie Down, `B` Get Back, `Y` Shed, `R` Recall · `G` gate · `F3` debug overlay · `F1` field manual.

## Develop

```bash
npm test                     # simulation unit tests (vitest)
npm run build                # type-check + production build into dist/
node tests/e2e/smoke.mjs     # headless-Chrome smoke test of the built game (after build)
npm run assets               # re-extract 2D sprites from the art pack (needs python3, pillow, scipy)
```

Documentation: [GAME_DESIGN](GAME_DESIGN.md) · [ARCHITECTURE](ARCHITECTURE.md) · [ROADMAP](ROADMAP.md) · [DECISIONS](DECISIONS.md) · [ASSET_MANIFEST](ASSET_MANIFEST.md) · [TEST_PLAN](TEST_PLAN.md) · [CHANGELOG](CHANGELOG.md) · [CLAUDE.md](CLAUDE.md)
