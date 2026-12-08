/**
 * Seeded deterministic PRNG (sfc32). The simulation never calls Math.random: every random choice
 * comes from an Rng owned by the World, so the same seed + the same command sequence replays the
 * same match (brief §8 determinism requirement, and the basis for lockstep/authoritative netcode).
 */
export class Rng {
  private a: number; private b: number; private c: number; private d: number;
  constructor(seed: number | string) {
    let h = typeof seed === 'number' ? seed >>> 0 : hashString(seed);
    const sm = () => { h = (h + 0x9e3779b9) | 0; let t = h ^ (h >>> 16); t = Math.imul(t, 0x21f0aaad); t ^= t >>> 15; t = Math.imul(t, 0x735a2d97); return (t ^ (t >>> 15)) >>> 0; };
    this.a = sm(); this.b = sm(); this.c = sm(); this.d = sm();
    for (let i = 0; i < 12; i++) this.next();
  }
  /** Uniform in [0, 1). */
  next(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return (t >>> 0) / 4294967296;
  }
  range(lo: number, hi: number): number { return lo + (hi - lo) * this.next(); }
  int(lo: number, hiInclusive: number): number { return lo + Math.floor(this.next() * (hiInclusive - lo + 1)); }
  pick<T>(arr: readonly T[]): T { return arr[Math.floor(this.next() * arr.length)]; }
  chance(p: number): boolean { return this.next() < p; }
  /** Approximately normal (sum of uniforms), clamped to [0,1] — for attribute rolls. */
  attr([mean, spread]: [number, number]): number {
    const n = (this.next() + this.next() + this.next() - 1.5) / 1.5; // ~[-1,1]
    return Math.min(1, Math.max(0, mean + n * spread * 1.6));
  }
  /** A unit vector without trig (rejection sampling keeps it deterministic and engine-independent). */
  dir(): { x: number; y: number } {
    for (;;) {
      const x = this.next() * 2 - 1, y = this.next() * 2 - 1, d = x * x + y * y;
      if (d > 0.01 && d <= 1) { const l = Math.sqrt(d); return { x: x / l, y: y / l }; }
    }
  }
  state(): number[] { return [this.a, this.b, this.c, this.d]; }
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
