import type { BuildingType, DogType, HumanType, PredatorType, VehicleType } from '../config/balance';

export type Kind = 'sheep' | 'dog' | 'human' | 'vehicle' | 'predator' | 'building' | 'cow';
export type Pose = 'idle' | 'walk' | 'run' | 'graze' | 'lie' | 'bark' | 'herd' | 'attack' | 'work' | 'guard';

/** The ten classic sheepdog commands (brief §9) plus RTS basics. */
export type OrderType =
  | 'move' | 'comeBye' | 'awayToMe' | 'walkUp' | 'lieDown' | 'hold' | 'getBack' | 'gather' | 'drive' | 'shed' | 'recall'
  | 'guard' | 'sabotage' | 'stop';

export interface Order {
  type: OrderType;
  x?: number; y?: number;
  targetId?: number;
  /** Internal scratch (e.g. get-back distance), set when the order starts. */
  started?: boolean;
  ax?: number; ay?: number; dist?: number;
}

export interface SheepC {
  breed: string;
  fear: number; stubbornness: number; loyalty: number; curiosity: number; awareness: number; familiarity: number;
  hunger: number; thirst: number; fatigue: number;
  /** Individual metabolism: multiplies hunger/thirst rates so needs don't strike the whole flock at once. */
  metabolism: number;
  walk: number; run: number; woolPerGrass: number;
  panic: number;
  /** Sum of threat pressure felt this tick (debug + behaviour). */
  pressure: number;
  wool: number;
  standOff: number; lying: number;
  grazing: boolean;
  wanderX: number; wanderY: number; wanderT: number;
  /** Accumulated panic-seconds, a stress score for herding results. */
  stress: number;
  shearing: number;
  lastAttacker: number;
}

export interface DogC {
  def: DogType;
  stamina: number;
  /** Pressure state, derived from what the dog is doing this tick. */
  state: 'lie' | 'hold' | 'walk' | 'run';
  /** Tracked flock centroid for the current order. */
  fx: number; fy: number; fr: number; fn: number;
  /** Where the behaviour wants to be this tick (debug line). */
  tx: number; ty: number;
  bark: number;
  wobbleX: number; wobbleY: number;
}

export interface MoverC {
  path: { x: number; y: number }[];
  goalX: number; goalY: number;
  speed: number;
  repathAt: number;
  arrived: boolean;
}

export interface PredatorC {
  def: PredatorType;
  state: 'approach' | 'stalk' | 'attack' | 'flee';
  target: number;
  fear: number;
  age: number;
  exitX: number; exitY: number;
}

export interface CowC { homeX: number; homeY: number; timer: number }

export interface BuildingC {
  def: BuildingType | null;
  /** Footprint top-left cell and size. */
  cx: number; cy: number; size: number;
  shearCooldown: number;
  /** Gates: edges they occupy and open state. */
  gateEdges?: { kind: 'v' | 'h'; x: number; y: number }[];
  open?: boolean;
  zone: number;
}

export interface Entity {
  id: number;
  kind: Kind;
  /** Breed / unit type / building type id. */
  type: string;
  owner: number;
  name: string;
  x: number; y: number;
  /** Previous-tick position for render interpolation. */
  px: number; py: number;
  vx: number; vy: number;
  /** Facing (last meaningful heading). */
  hx: number; hy: number;
  r: number;
  alive: boolean;
  hp: number; maxHp: number;
  pose: Pose;
  orders: Order[];
  sight: number;
  influence: number;
  sheep?: SheepC;
  dog?: DogC;
  mover?: MoverC;
  pred?: PredatorC;
  bld?: BuildingC;
  human?: HumanType;
  veh?: VehicleType;
  cow?: CowC;
  /** Human sabotage progress / misc timers. */
  work: number;
}

export interface BuildJob { item: string; kind: 'structure' | 'unit'; progress: number; total: number; ready: boolean; }

export interface Player {
  id: number;
  name: string;
  faction: string;
  color: number;
  isAI: boolean;
  personality: string;
  cash: number;
  wool: number;
  woolSold: number;
  structureJob: BuildJob | null;
  unitJob: BuildJob | null;
  hqId: number;
  /** 0 unexplored, 1 explored, 2 visible. */
  fog: Uint8Array;
  sheepCapacity: number;
  sheepCount: number;
  stats: { captured: number; lost: number; rustled: number; shorn: number; woolEarned: number; zonesTaken: number };
  defeated: boolean;
}

export type Command =
  | { t: 'order'; player: number; units: number[]; order: Order; queue: boolean }
  | { t: 'gate'; player: number; gateId: number; open?: boolean }
  | { t: 'build'; player: number; item: string }
  | { t: 'cancel'; player: number; kind: 'structure' | 'unit' }
  | { t: 'place'; player: number; item: string; x: number; y: number }
  | { t: 'fence'; player: number; edges: { kind: 'v' | 'h'; x: number; y: number }[] }
  | { t: 'makeGate'; player: number; edge: { kind: 'v' | 'h'; x: number; y: number } };

export interface GameEvent {
  tick: number;
  type: 'announce' | 'alert' | 'info';
  text: string;
  player: number; // -1 = everyone
  x?: number; y?: number;
}
