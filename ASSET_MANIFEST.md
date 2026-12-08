# Asset Manifest

Everything visual or audible the game uses, where it came from, its state, and what's still needed. **Nothing here is presented as final art.**

Sources:
- **Pack** = *Flock & Conquer Claude Asset Pack v1* (`art/source-pack-v1/`: atlas images, manifest.json, notes).
- **3D** = studio Meshy models (`PLANT-ASSETS` folder and uploads), rendered by `tools/assets/isorender.mjs` + `postrender.py` into `public/assets/sprites/rendered/`.
- **Proc** = drawn in code (original placeholder).

## Findings on the supplied pack (inspected Dec 8 2026)
- The pack's 132 PNGs are approximate crops with a **global black colour key**. That removed the Border Collie's and Kelpie's black fur (see-through holes). 63 extracted frames also needed baked label text, panel lines or neighbour fragments removed — e.g. label text ("BREEDING", "SILO", "TRUCK"…).
- **Fix:** `tools/assets/extract.py` re-cuts the same rectangles from `original_atlas.png`. It treats only edge-connected near-black as background, drops stray components, labels and border lines, and pads each animation to a common foot-anchored canvas. Every frame was inspected on a magenta contact sheet. Per-frame notes: `public/assets/sprites/extraction_audit.txt`.
- **Two frames skipped** as unusable: `kelpie_herd_01` (fused neighbour fragment) and `cougar_run_04` (wrong pose crop).
- `alternate_atlas.png` (the "showcase" sheet) advertises 8-direction animation, terrain tiles, UI icons, effects and guide docs. **None of these are in the zip.** Its sprites sit on a glowing textured background, so it can't be used for clean-up.
- All pack sprites face **right only**. The game mirrors for left. There are no up/down facings.

## In use
| Asset | Source | State | Notes |
|---|---|---|---|
| **Merino sheep, 8 directions** — idle 4, walk 8, run 6, graze 4, lie 1 frames per direction | **3D** White_Sheep_3D (rigged, no clips) | Good | Animated by a procedural rig in `tools/assets/isorender.html` (diagonal-pair walk, bounding gallop, head-down graze, folded lie-down); `public/assets/sprites/sheep3d/merino.*` |
| **Highland Blackface sheep, 8 directions** | **3D** Latxa_Lamb | Good (static pose) | Not rigged: walking is a trot-bob |
| **Black sheep (rare), 8 directions** | **3D** Woolly_Wanderer | Good (static pose) | Brown-black shaggy fleece |
| **Shorn sheep, 8 directions** | **3D** Lanolin_The_Sheep | Good (static pose) | Shown briefly after shearing until the fleece regrows |
| Sheep idle/walk/run/graze/lie, black sheep idle | Pack, re-keyed | Fallback only | Used if the 3D sheep atlases fail to load |
| Ram idle | Pack atlas, extracted | Prototype | Not yet in gameplay |
| Border Collie idle/run/herd/bark/lie | Pack, re-keyed | Prototype | Black fur restored |
| Kelpie idle/run/herd/bark/lie | Pack, re-keyed | Prototype | Atlas "lie down" frames are drawn black-and-white, not kelpie tan (atlas error) |
| Australian Shepherd, Great Pyrenees (5 anims) | Pack atlas, extracted | Prototype | Not cropped by the pack; extracted by component detection |
| Wolf, Cougar idle/walk/run/attack | Pack, re-keyed | Prototype | |
| Shepherd, Farmhand, Vet | Pack atlas, extracted | Prototype | The rows look like 3 facings, not a walk cycle: one frame + bob |
| Ranch HQ, Sheep Pen, Shearing Shed, Kennel, Watchtower, Garage, Irrigation Pump | Pack, re-keyed | Prototype | Labels removed; one direction only (atlas claims 4) |
| Barn, Silo, Feed Mill, Water Tower, Generator, Vet Clinic, Research Center, Training Ground, Breeding Facility | Pack, re-keyed | Prototype | Extracted, not yet in gameplay |
| ATV, Tractor | Pack, re-keyed | Prototype | One facing (mirrored) |
| Livestock Truck, Mobile Pen, Fence Builder | Pack, re-keyed | Prototype | Not yet in gameplay |
| Outpost flags (Highland blue, Outback red, Alpine green) | Pack atlas, extracted | Prototype | Static (no wave animation) |
| Fence (weathered timber), both iso directions | **3D** Weathered_Wooden_Fence | Good | Exactly one tile edge long |
| Gate closed/open, both directions | **3D** Rustic_Timber_Fence | Good | Open = rendered swung 72° on its hinge |
| Trees: pine ×3 angles, broadleaf ×3 angles | **3D** Realistic_Pine_Tree, Verdant_Canopy | Good | Foliage colour-graded to sit with the pack |
| Rocks ×4 | **3D** Fractured_Monolith (a boulder), Mossy_Angular_Rock | Good | |
| Well | **3D** Thatched_Roof_Well | Good | Scenery and water point by the pen and each ranch |
| Cattle: Holstein, Hereford, Ayrshire × 8 facings | **3D** | Good (static pose) | Wandering obstacles in skirmish (D-18). Models aren't rigged, so walking is a gentle bob, not a walk cycle |
| Title art | Pack `reference/title.png` | Branding | Baked buttons covered by the live menu panel |
| Winged crest logo | Supplied PNG | Final | Menu, HUD, loading, favicon |
| Ground (grass/dirt/mud/water/bridge) | Proc | Placeholder | Pack terrain is reference-only. Tile-blended, grass reflects grazing |
| Command icons, minimap, radar, UI chrome | Proc (SVG/CSS/canvas) | Placeholder | Original, matched to the reference look |
| Procedural trees/rocks/shadow | Proc | Fallback only | Used if rendered sprites fail to load |

## Rendered but not in gameplay
| Asset | Source | Why not used |
|---|---|---|
| Dry-stone wall, both directions | **3D** Stone_Wall_Asset | Possible Highland wall type / map borders |

## Received, not yet processed
From `PLANT-ASSETS`: Realistic_Tree_Model, Stylized_European_Pine_Tree, pine_tree_3d (very large files, 255–338 MB), cobblestone wall, Mossy Stone Rampart, Mossbound Monolith, palisade, barrel, crate, handcart, burlap sack, harvest stall, campfire, lantern post, ember ring, garden rows, daisies. Plus 7 more cattle models.
**Discarded:** Silver Sentinel (armoured knight, fantasy). **Skipped:** opium poppy plants (out of place in this setting).

## Needed for production (asks)
1. **True 8-direction animation** for sheep, each dog breed, predators and people. The cleanest route is **rigged 3D models with walk/run/idle animations** (e.g. Meshy rigged exports); the render pipeline above already makes 8-direction iso sprites from GLB.
2. Building art in the **4 directions** the atlas promises, plus construction stages.
3. Terrain tiles (grass, dirt, mud, water edges, bridges) matching the 2:1 projection.
4. Iso **gate** art matching the fence (the 3D rustic fence stands in).
5. Faction portraits for the unit panel (sprite frames stand in).
6. **Audio:** music, sheepdog whistles, bleats, engines, announcer voice. None exists; the game is silent rather than faked.
