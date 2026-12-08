/**
 * Every tunable number in Flock & Conquer lives here (brief: "All numerical balancing values should
 * be configurable rather than hardcoded"). Units: distances in tiles, times in seconds, speeds in
 * tiles/second, rates per second unless noted. The simulation reads only from a Balance object, so
 * a match can be started with overrides (custom match rules, tests, future balance patches).
 */

export interface SheepBreed {
  id: string;
  name: string;
  sprite: 'sheep' | 'black_sheep' | 'ram';
  /** Mean and spread of each 0..1 behavioural attribute; each sheep rolls its own value. */
  fear: [number, number];
  stubbornness: [number, number];
  loyalty: [number, number];
  curiosity: [number, number];
  awareness: [number, number];
  dogFamiliarity: [number, number];
  walkSpeed: number;
  runSpeed: number;
  /** Fleece grown per unit of grass eaten. */
  woolPerGrass: number;
  maxHealth: number;
}

export interface DogType {
  id: string;
  name: string;
  sprite: 'border_collie' | 'kelpie' | 'aussie' | 'guardian';
  walkSpeed: number;
  runSpeed: number;
  /** Multiplies the pressure a dog puts on sheep. */
  presence: number;
  /** How much panic its pressure causes per unit (lower = calmer "eye", higher precision). */
  panicPerPressure: number;
  /** Random wobble in where it places itself, tiles. Lower = more precise. */
  imprecision: number;
  /** Preferred distance outside the flock edge when working, tiles. */
  workDistance: number;
  /** Stamina, seconds of running before slowing. */
  stamina: number;
  /** How strongly predators fear it. */
  predatorDeterrence: number;
  sight: number;
  influence: number;
  cost: number;
  buildTime: number;
  requires?: string;
}

export interface HumanType {
  id: string;
  name: string;
  sprite: 'shepherd' | 'farmhand' | 'vet';
  speed: number;
  /** Sheep treat humans as mild pressure. */
  presence: number;
  /** Panic removed per second from sheep within calmRadius. */
  calming: number;
  calmRadius: number;
  /** Shepherd: dogs within this radius get a speed/precision bonus. */
  auraRadius: number;
  auraBonus: number;
  sight: number;
  influence: number;
  /** Farmhand: structure damage per second when sabotaging. */
  sabotage: number;
  cost: number;
  buildTime: number;
  requires?: string;
}

export interface VehicleType {
  id: string;
  name: string;
  sprite: 'atv' | 'tractor' | 'livestock_truck';
  speed: number;
  presence: number;
  radius: number;
  sight: number;
  influence: number;
  cost: number;
  buildTime: number;
  requires?: string;
}

export interface BuildingType {
  id: string;
  name: string;
  sprite: string;
  /** Footprint in tiles (square). */
  size: number;
  /** Sprite scale relative to its native pixels. */
  spriteScale: number;
  cost: number;
  buildTime: number;
  hp: number;
  sight: number;
  influence: number;
  requires?: string;
  /** Pen / HQ corral: sheep entering these cells are branded for the owner. */
  captures?: boolean;
  /** Shearing: sheep within radius are shorn. */
  shearRadius?: number;
  shearTime?: number;
  sheepCapacity?: number;
  /** Outposts claim the zone they stand in. */
  claimsZone?: boolean;
  /** Blocks movement (an outpost flag does not). */
  solid: boolean;
  irrigation?: number;
  water?: boolean;
  description: string;
}

export interface Balance {
  sim: { hz: number };
  sheep: {
    radius: number;
    neighbourRadius: number;
    separationRadius: number;
    separationWeight: number;
    alignmentWeight: number;
    cohesionWeight: number;
    fleeWeight: number;
    wallWeight: number;
    wanderWeight: number;
    /** Base flight-zone radius, tiles, scaled by each sheep's fear. */
    flightZone: number;
    predatorFlightZone: number;
    panicGain: number;
    panicDecay: number;
    panicContagion: number;
    /** Panic above which a sheep sprints and stops listening to its stomach. */
    panicRun: number;
    maxAccel: number;
    hungerRate: number;
    thirstRate: number;
    fatigueRate: number;
    fatigueRecover: number;
    eatRate: number;
    grazeMinGrass: number;
    fleeceCapacity: number;
    standOffChance: number;
    standOffTime: number;
    standOffBreakPressure: number;
    lieDownFatigue: number;
  };
  dogs: {
    radius: number;
    /** Pressure multiplier per state. */
    intensity: { lie: number; hold: number; walk: number; run: number };
    flankSpeedFactor: number;
    walkUpSpeedFactor: number;
    getBackDistance: number;
    shedGroupRadius: number;
    clusterLink: number;
    gatherLooseDistance: number;
    gatherRadius: number;
    staminaRecover: number;
    tiredSpeedFactor: number;
  };
  grass: {
    /** Regrowth per second toward full, scaled by fertility. */
    regen: number;
    /** Grazing a tile with less grass than this damages its soil (must be above sheep.grazeMinGrass). */
    overgrazeThreshold: number;
    degradeRate: number;
    recoverRate: number;
    minFertilityFraction: number;
  };
  predators: {
    wolf: PredatorType;
    cougar: PredatorType;
    /** Seconds between predator raids in skirmish (0 = off). */
    raidInterval: number;
    firstRaidAt: number;
    pack: [number, number];
  };
  territory: {
    captureRate: number;
    decayRate: number;
    contestedFlash: boolean;
  };
  economy: {
    startCash: number;
    startSheep: number;
    woolPerFleece: number;
    woolPrice: number;
    marketSwing: number;
    sellFraction: number;
    /** Wool growth multiplier by who owns the zone the sheep grazes in. */
    grazingRights: { own: number; neutral: number; enemy: number };
    hqSheepCapacity: number;
    baseBuildRadius: number;
  };
  fog: { enabled: boolean; updateInterval: number };
  victory: {
    /** Fraction of zones a player must own to start the domination countdown. */
    dominationFraction: number;
    dominationHold: number;
    timeLimit: number;
  };
  herding: { parTime: number; gold: number; silver: number };
  breeds: Record<string, SheepBreed>;
  dogTypes: Record<string, DogType>;
  humanTypes: Record<string, HumanType>;
  vehicleTypes: Record<string, VehicleType>;
  buildings: Record<string, BuildingType>;
  fence: { costPerEdge: number; hp: number; gateCost: number };
  /** Neutral cattle: wandering obstacles (no owner, can't be herded or ordered). */
  cattle: { radius: number; walkSpeed: number; wanderRadius: number; graze: [number, number]; sheepAvoid: number; herdSize: [number, number] };
  ai: { thinkInterval: number; maxDogs: number; maxGuardians: number; maxFarmhands: number };
}

export interface PredatorType {
  id: string;
  name: string;
  sprite: 'wolf' | 'cougar';
  speed: number;
  stalkSpeed: number;
  damage: number;
  /** Fear accumulated per second near dogs/humans, scaled by their deterrence. Flees at 1. */
  fearGain: number;
  hp: number;
  attackRange: number;
  sight: number;
  giveUpTime: number;
}

export const DEFAULT_BALANCE: Balance = {
  sim: { hz: 30 },
  sheep: {
    radius: 0.24,
    neighbourRadius: 2.6,
    separationRadius: 0.62,
    separationWeight: 2.4,
    alignmentWeight: 0.55,
    cohesionWeight: 0.45,
    fleeWeight: 3.2,
    wallWeight: 6,
    wanderWeight: 0.35,
    flightZone: 5.2,
    predatorFlightZone: 8,
    panicGain: 1.25,
    panicDecay: 0.22,
    panicContagion: 1.6,
    panicRun: 0.55,
    maxAccel: 7,
    hungerRate: 0.012,
    thirstRate: 0.0028,
    fatigueRate: 0.05,
    fatigueRecover: 0.02,
    eatRate: 0.06,
    grazeMinGrass: 0.18,
    fleeceCapacity: 1,
    standOffChance: 0.0025,
    standOffTime: 2.6,
    standOffBreakPressure: 0.75,
    lieDownFatigue: 0.75,
  },
  dogs: {
    radius: 0.22,
    intensity: { lie: 0.22, hold: 0.7, walk: 0.95, run: 1.35 },
    flankSpeedFactor: 1,
    walkUpSpeedFactor: 0.45,
    getBackDistance: 4,
    shedGroupRadius: 2.6,
    clusterLink: 2.4,
    gatherLooseDistance: 4.5,
    gatherRadius: 26,
    staminaRecover: 0.35,
    tiredSpeedFactor: 0.6,
  },
  grass: {
    regen: 0.012,
    overgrazeThreshold: 0.3,
    degradeRate: 0.01,
    recoverRate: 0.004,
    minFertilityFraction: 0.25,
  },
  predators: {
    wolf: { id: 'wolf', name: 'Grey Wolf', sprite: 'wolf', speed: 6.4, stalkSpeed: 2.2, damage: 18, fearGain: 1.1, hp: 60, attackRange: 0.7, sight: 12, giveUpTime: 75 },
    cougar: { id: 'cougar', name: 'Cougar', sprite: 'cougar', speed: 7.2, stalkSpeed: 1.6, damage: 30, fearGain: 0.7, hp: 80, attackRange: 0.8, sight: 10, giveUpTime: 60 },
    raidInterval: 150,
    firstRaidAt: 240,
    pack: [1, 3],
  },
  territory: { captureRate: 4.5, decayRate: 6, contestedFlash: true },
  economy: {
    startCash: 1500,
    startSheep: 20,
    woolPerFleece: 12,
    woolPrice: 6,
    marketSwing: 0.25,
    sellFraction: 0.1,
    grazingRights: { own: 1, neutral: 0.55, enemy: 0.25 },
    hqSheepCapacity: 30,
    baseBuildRadius: 7,
  },
  fog: { enabled: true, updateInterval: 0.25 },
  victory: { dominationFraction: 0.7, dominationHold: 60, timeLimit: 1800 },
  herding: { parTime: 300, gold: 210, silver: 330 },
  breeds: {
    merino: {
      id: 'merino', name: 'Merino', sprite: 'sheep',
      fear: [0.55, 0.15], stubbornness: [0.25, 0.12], loyalty: [0.75, 0.12], curiosity: [0.3, 0.15],
      awareness: [0.6, 0.12], dogFamiliarity: [0.35, 0.15], walkSpeed: 1.25, runSpeed: 4.6, woolPerGrass: 1.6, maxHealth: 100,
    },
    blackface: {
      id: 'blackface', name: 'Highland Blackface', sprite: 'sheep',
      fear: [0.45, 0.15], stubbornness: [0.55, 0.15], loyalty: [0.5, 0.15], curiosity: [0.45, 0.15],
      awareness: [0.7, 0.1], dogFamiliarity: [0.25, 0.1], walkSpeed: 1.4, runSpeed: 5, woolPerGrass: 1.1, maxHealth: 120,
    },
    blacksheep: {
      id: 'blacksheep', name: 'Black Sheep', sprite: 'black_sheep',
      fear: [0.35, 0.1], stubbornness: [0.8, 0.1], loyalty: [0.25, 0.1], curiosity: [0.75, 0.1],
      awareness: [0.6, 0.1], dogFamiliarity: [0.2, 0.1], walkSpeed: 1.5, runSpeed: 5.2, woolPerGrass: 1.3, maxHealth: 110,
    },
  },
  dogTypes: {
    collie: {
      id: 'collie', name: 'Border Collie', sprite: 'border_collie', walkSpeed: 2.4, runSpeed: 7.4,
      presence: 1, panicPerPressure: 0.75, imprecision: 0.15, workDistance: 2.6, stamina: 40, predatorDeterrence: 1,
      sight: 8, influence: 1, cost: 400, buildTime: 12,
    },
    kelpie: {
      id: 'kelpie', name: 'Australian Kelpie', sprite: 'kelpie', walkSpeed: 2.8, runSpeed: 8.6,
      presence: 1.05, panicPerPressure: 1.05, imprecision: 0.45, workDistance: 3.1, stamina: 90, predatorDeterrence: 1.1,
      sight: 9, influence: 1, cost: 450, buildTime: 14, requires: 'kennel',
    },
    aussie: {
      id: 'aussie', name: 'Australian Shepherd', sprite: 'aussie', walkSpeed: 2.5, runSpeed: 7.6,
      presence: 1.15, panicPerPressure: 0.9, imprecision: 0.3, workDistance: 3.3, stamina: 60, predatorDeterrence: 1.3,
      sight: 8, influence: 1, cost: 420, buildTime: 13, requires: 'kennel',
    },
    guardian: {
      id: 'guardian', name: 'Great Pyrenees', sprite: 'guardian', walkSpeed: 2, runSpeed: 5.6,
      presence: 0.25, panicPerPressure: 0.3, imprecision: 0.8, workDistance: 2, stamina: 50, predatorDeterrence: 3.5,
      sight: 9, influence: 1.5, cost: 500, buildTime: 16, requires: 'kennel',
    },
  },
  humanTypes: {
    shepherd: {
      id: 'shepherd', name: 'Shepherd', sprite: 'shepherd', speed: 2.6, presence: 0.35, calming: 0.18, calmRadius: 4,
      auraRadius: 12, auraBonus: 0.15, sight: 9, influence: 1, sabotage: 0, cost: 300, buildTime: 10,
    },
    farmhand: {
      id: 'farmhand', name: 'Farmhand', sprite: 'farmhand', speed: 2.8, presence: 0.4, calming: 0, calmRadius: 0,
      auraRadius: 0, auraBonus: 0, sight: 7, influence: 0.5, sabotage: 12, cost: 150, buildTime: 8,
    },
  },
  vehicleTypes: {
    atv: { id: 'atv', name: 'ATV', sprite: 'atv', speed: 9.5, presence: 0.9, radius: 0.45, sight: 13, influence: 0.5, cost: 350, buildTime: 10, requires: 'garage' },
    tractor: { id: 'tractor', name: 'Tractor', sprite: 'tractor', speed: 3.2, presence: 0.6, radius: 0.7, sight: 7, influence: 1, cost: 600, buildTime: 18, requires: 'garage' },
  },
  buildings: {
    ranch_hq: {
      id: 'ranch_hq', name: 'Ranch HQ', sprite: 'ranch_hq', size: 3, spriteScale: 1.5, cost: 0, buildTime: 0, hp: 2000, sight: 10,
      influence: 4, captures: true, claimsZone: true, shearRadius: 7, shearTime: 2.5, sheepCapacity: 30, solid: true, water: true,
      description: 'Command centre with a water trough. Trains shepherds and farmhands, shears nearby sheep and brands sheep driven into its corral.',
    },
    outpost: {
      id: 'outpost', name: 'Outpost', sprite: 'outpost_flag', size: 1, spriteScale: 0.75, cost: 250, buildTime: 10, hp: 300, sight: 7,
      influence: 3, claimsZone: true, solid: false,
      description: 'Plant your flag in a neutral grazing zone to claim it.',
    },
    sheep_pen: {
      id: 'sheep_pen', name: 'Sheep Pen', sprite: 'sheep_pen', size: 2, spriteScale: 1, cost: 300, buildTime: 12, hp: 500, sight: 4,
      influence: 1, captures: true, sheepCapacity: 15, solid: false,
      description: '+15 flock capacity. Sheep driven into it are branded yours — including your rival\'s.',
    },
    shearing_shed: {
      id: 'shearing_shed', name: 'Shearing Shed', sprite: 'shearing_shed', size: 2, spriteScale: 1, cost: 450, buildTime: 15, hp: 700, sight: 5,
      influence: 1, shearRadius: 9, shearTime: 1.2, solid: true,
      description: 'Shears woolly sheep grazing within 9 tiles. Graze your flock beside it.',
    },
    kennel: {
      id: 'kennel', name: 'Dog Kennel', sprite: 'kennel', size: 2, spriteScale: 1, cost: 400, buildTime: 14, hp: 700, sight: 5,
      influence: 1, solid: true, description: 'Unlocks Kelpies, Australian Shepherds and Great Pyrenees guardians.',
    },
    watchtower: {
      id: 'watchtower', name: 'Watchtower', sprite: 'watchtower', size: 1, spriteScale: 0.75, cost: 300, buildTime: 12, hp: 400, sight: 14,
      influence: 2, solid: true, description: 'Long sight lines through the fog and a strong hold on its zone.',
    },
    garage: {
      id: 'garage', name: 'Equipment Garage', sprite: 'garage', size: 2, spriteScale: 1, cost: 500, buildTime: 16, hp: 800, sight: 5,
      influence: 1, solid: true, description: 'Unlocks the ATV (scouting) and the Tractor (blockades).',
    },
    irrigation_pump: {
      id: 'irrigation_pump', name: 'Irrigation Pump', sprite: 'irrigation_pump', size: 2, spriteScale: 0.95, cost: 400, buildTime: 14, hp: 500, sight: 4,
      influence: 1, irrigation: 1.8, water: true, solid: true, requires: 'outpost',
      description: 'Waters its zone: grass regrows 80% faster and thirsty sheep drink here.',
    },
  },
  fence: { costPerEdge: 8, hp: 120, gateCost: 40 },
  cattle: { radius: 0.5, walkSpeed: 0.55, wanderRadius: 6, graze: [6, 18], sheepAvoid: 0.9, herdSize: [2, 3] },
  ai: { thinkInterval: 1.5, maxDogs: 4, maxGuardians: 2, maxFarmhands: 2 },
};

/** Deep-merge overrides (custom match rules) onto the defaults. */
export function makeBalance(overrides: DeepPartial<Balance> = {}): Balance {
  return merge(structuredClone(DEFAULT_BALANCE), overrides) as Balance;
}

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

function merge(a: any, b: any): any {
  for (const k of Object.keys(b ?? {})) {
    if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') merge(a[k], b[k]);
    else a[k] = b[k];
  }
  return a;
}
