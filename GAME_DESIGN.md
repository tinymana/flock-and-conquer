# Game Design — Flock & Conquer

*Easy to learn. Difficult to master. Ridiculously serious about sheep.*

## Pillars
1. **The sheep have minds of their own.** You command people, dogs and machines. Sheep respond to pressure, hunger, thirst, fear and each other.
2. **Competitive RTS first, farm second.** Grazing land is the contested resource, like resource fields in Command & Conquer (design revision, Dec 2026).
3. **Deadpan presentation.** Military-grade UI and announcer lines about sheep.

## Sheep intelligence (implemented)
Each sheep rolls individual **fear, stubbornness, flock loyalty, curiosity, predator awareness, familiarity with dogs, walk/run speed, metabolism**, and tracks **hunger, thirst, fatigue, health, panic, fleece**. Breeds (Merino, Highland Blackface, the rare Black Sheep) set the means and spreads.

Steering is a sum of urges, never a destination:
- **Separation / alignment / cohesion** (Reynolds), weighted by loyalty. Frightened sheep bunch up and follow runners.
- **Threat avoidance**: every dog, person, vehicle and predator has a flight zone. Pressure rises with closeness *and* approach speed, so a dog sprinting in scatters the flock and a dog walking up steadily moves it.
- **Panic propagation**: panic spreads from frightened neighbours, so one spooked sheep can set off the whole flock.
- **Environmental attraction**: hungry sheep seek better grass; thirsty sheep seek water.
- **Obstacle avoidance**: fences, water, rock and buildings repel, so sheep slide along fence lines.
- **Quirks**: stubborn sheep stand off and face the dog until pressure breaks them; tired sheep lie down; lone sheep go looking for a flock.

## Sheepdog commands (implemented)
| Command | Behaviour in this build |
|---|---|
| Gather | Fetch outlying groups into the main group, then bring the whole flock to the clicked point; lie down at the balance point when done |
| Drive | Hold the balance point behind the nearest flock and push it to the clicked point, flanking round rather than through, easing off if sheep run |
| Come Bye / Away to Me | Circle the flock clockwise / counter-clockwise at working distance |
| Walk Up | Walk steadily at the flock |
| Lie Down | Drop; pressure falls to ~20% |
| Hold | Stand; normal pressure |
| Get Back | Back off 4 tiles from the flock |
| Shed | Run through the gap between the clicked sheep and the rest, then hold the main flock off |
| Recall | Return to the shepherd |

Dogs never "attach" sheep. Commands only choose where the dog stands, how fast it moves and how much pressure it radiates. Positioning near a shepherd makes dogs quicker and steadier. Balance points automatically swing round water and fences.

**Dogs:** Border Collie (precise, calm), Kelpie (fast, tireless, rougher), Australian Shepherd (balanced, strong presence), Great Pyrenees (guardian: stays with the flock, drives off predators, barely herds).

## Herding Trial (Phase 1)
44×44 pasture, stream and footbridge, 25 sheep in three groups plus two loners. Win: all sheep in the pen **and** the gate closed (it won't close on a sheep). Medal by time (Gold ≤ 3:30, Silver ≤ 5:30); average panic-seconds per sheep is reported as a calm-handling score.

## Skirmish (competitive slice)
- **Map:** seeded, mirror-symmetric about a diagonal river with three bridges; 9 grazing zones (2 home ranges, 4 flank pastures, 3 river pastures that are more fertile and contested).
- **Zones** have fertility, water and value. **Territory:** influence = units/buildings in the zone (outposts weigh most). If both sides are present, the zone is **contested** and frozen. Alone in an enemy zone, you drain it to neutral and its outposts fall. Alone in a neutral zone with your outpost, you claim it.
- **Grass economy:** grass regrows by fertility (and irrigation). Grazing short grass damages soil (overgrazing), which only recovers with rest, so you rotate pastures. Wool grows from grass eaten, at 100% in your zones, 55% in neutral and 25% in enemy zones.
- **Shearing:** Shearing Sheds (9-tile reach) and the HQ (7) shear woolly sheep; wool sells steadily at a drifting market price.
- **Branding & rustling:** sheep driven into your pen or HQ corral become yours, including your rival's.
- **Construction (C&C sidebar):** pay, build over time, place when ready. Outpost, Shearing Shed, Sheep Pen, Kennel, Watchtower, Irrigation Pump, Garage, plus fences (per panel) and gates. Units: Collie, Kelpie, Aussie, Pyrenees, Shepherd, Farmhand, ATV, Tractor.
- **Competitive tools:** rival flock raids/rustling, counter-herding, guardian dogs, fence construction **and sabotage** (farmhands, blocked while guarded), gate control, vehicle blockades, outposts, fog of war, scouting (ATV, watchtower).
- **Cattle:** neutral Holstein, Hereford and Ayrshire cows wander and graze near home in mirrored herds. They're obstacles: sheep flow round them, dogs and vehicles get shoved aside, and nobody can own or herd them.
- **Predators:** wolf packs and cougars raid on a timer, stalk the most isolated sheep, and flee from dogs (guardians most).
- **Victory:** domination (configurable share of zones held for 60 s) or highest score at the time limit.

## Not yet built (by design)
Faction asymmetry beyond colours and names, tech tree, campaign, career, breeding, weather, multiplayer, audio. See ROADMAP.md.
