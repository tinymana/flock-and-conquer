# Changelog

## 0.1.2 — 2026-12-08 · New sheep
- **Improved:** Sheep are now rendered from the studio's 3D sheep in 8 directions. Merinos have real walk, run, graze and lie-down animation from a procedural rig; Highland Blackface, the rare black sheep and freshly shorn sheep each have their own model. They face the way they move instead of sliding sideways, and sit at the same scale as the dogs.
- **Fixed:** The 3D render tool placed off-origin models wrongly when rendering at reduced scale.

## 0.1.1 — 2026-12-08 · Cattle on the range
- **New:** Neutral cattle (Holstein, Hereford, Ayrshire) wander and graze on skirmish maps as obstacles, in mirrored herds so it's fair. Sheep flow round them calmly; dogs, people, vehicles and wolves get shoved aside. Rendered from the studio's 3D cows in 8 directions.

## 0.1.0 — 2026-12-08 · Phase 0, Phase 1 herding trial, skirmish slice
- **New:** Herding Trial: one Border Collie, a shepherd, 25 autonomous sheep, a fenced pen with a gate, medals for time.
- **New:** Sheep brains: individual fear, stubbornness, loyalty, curiosity, awareness, dog-familiarity, hunger, thirst, fatigue and panic; flocking, flight zones, panic chain reactions, stand-offs, lying down.
- **New:** All ten sheepdog commands (Gather, Drive, Come Bye, Away to Me, Walk Up, Hold, Lie Down, Get Back, Shed, Recall), all done by dog positioning.
- **New:** Skirmish vs an AI rancher: grazing zones, outposts, contested territory, renewable grass and overgrazing, shearing and a wool market, C&C-style construction sidebar, fences and gates, branding and rustling, sabotage, wolves and cougars, fog of war, domination victory, custom match rules.
- **New:** Classic RTS controls, minimap, command queues, control groups, debug overlay (vectors, influence, cohesion, panic, paths, performance, entity counts).
- **New:** Sprites re-extracted from the art pack with black fur restored and labels removed; studio 3D trees, rocks, fences, gate and well rendered into isometric pixel art.
- **New:** Public website (`site/`) with dev notes; GitHub Pages deploys the site with the game under `/play/`.
- **Fixed:** Invisible overlays could swallow clicks (CSS `display` overrode `hidden`).
