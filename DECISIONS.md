# Decisions

Numbered decisions. **Approved** = creative director said so; **Proposed** = my call, open to veto.

| # | Decision | Status |
|---|---|---|
| D-01 | Start fresh in `tinymana/flock-and-conquer` (repo was empty). | Approved (Dec 8 2026) |
| D-02 | First pass builds the Phase 1 herding prototype **and** a 1v1 skirmish slice, both for review. | Approved (Dec 8 2026) |
| D-03 | PixiJS 8 renderer + custom deterministic sim (see ARCHITECTURE.md), not Phaser. | Proposed |
| D-04 | Simulation at 30 Hz with render interpolation; only `+ - * / sqrt` in sim maths for cross-engine determinism. | Proposed |
| D-05 | Fences and gates live on tile **edges**, not as tile obstacles, so pens are true enclosures. | Proposed |
| D-06 | Sprites re-extracted from `original_atlas.png` with edge-connected background removal instead of using the pack's black-keyed crops (which punched holes in black fur). | Proposed |
| D-07 | The pack's human rows are treated as three facings, not a walk cycle: one frame, procedural bob. | Proposed |
| D-08 | Zone capture needs an **outpost**; presence alone only neutralises enemy zones or contests. | Proposed |
| D-09 | Wool growth depends on grazing rights: own zone 100%, neutral 55%, enemy 25%. | Proposed |
| D-10 | Sheep driven into a pen or HQ corral are branded for that player (rustling). | Proposed |
| D-11 | Farmhands sabotage outposts/fences, but not while enemy dogs or people stand within 4 tiles. | Proposed |
| D-12 | Overgrazing: grazing below 0.30 grass damages soil fertility; it only recovers above 0.55. | Proposed |
| D-13 | HQ includes a water trough; individual sheep metabolism spreads hunger and thirst so they don't hit the whole flock at once. | Proposed |
| D-14 | Domination = 70% of zones held 60 s (configurable in skirmish setup); 30-minute time limit by score. | Proposed |
| D-15 | Locked menu entries (Campaign, Career, Multiplayer, Trials, Sandbox, Leaderboards) are shown but disabled, labelled LOCKED. | Proposed |
| D-16 | No audio in this build rather than placeholder noise; the pack contains none. | Proposed |
| D-17 | Studio 3D models (trees, rocks, fences, gate, well) are rendered to isometric pixel sprites; fantasy items discarded (Silver Sentinel knight). | Approved in part: user asked to discard fantasy characters (Dec 8 2026) |
| D-18 | Cattle are **wandering obstacles**: neutral, unownable and unherdable cows that amble and graze near home. They physically block sheep, dogs, people and predators, and sheep steer round them without panicking. Mirrored herds on skirmish maps; the Herding Trial is unchanged while its Gold time is being tested. | Approved (Dec 8 2026) |
| D-19 | Factions keep **identical starting units**. | Approved (Dec 8 2026) |
| D-20 | Sheep art comes from the studio's 3D sheep (creative director: the 2D pack sheep "look weird"): rigged White Sheep → animated Merino; Latxa → Blackface; Woolly Wanderer → black sheep; Lanolin → shorn look. Pack sheep kept as fallback. | Approved (Dec 8 2026) |

## Open questions for the creative director
1. Herding trial difficulty: is Gold ≤ 3:30 right? (Creative director is play-testing.)
2. Should cattle also wander the Herding Trial pasture, once its Gold time is settled?
