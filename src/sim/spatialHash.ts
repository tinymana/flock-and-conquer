/**
 * Uniform-grid spatial hash for proximity queries (sheep neighbours, threats). Rebuilt each tick:
 * O(n) insert, queries touch only nearby buckets. Buckets are flat arrays reused across ticks.
 */
export class SpatialHash {
  private buckets: number[][];
  readonly cols: number; readonly rows: number;
  constructor(readonly width: number, readonly height: number, readonly cell: number) {
    this.cols = Math.ceil(width / cell) + 1; this.rows = Math.ceil(height / cell) + 1;
    this.buckets = Array.from({ length: this.cols * this.rows }, () => []);
  }
  clear() { for (const b of this.buckets) b.length = 0; }
  private key(x: number, y: number) {
    const cx = Math.min(this.cols - 1, Math.max(0, Math.floor(x / this.cell)));
    const cy = Math.min(this.rows - 1, Math.max(0, Math.floor(y / this.cell)));
    return cy * this.cols + cx;
  }
  insert(id: number, x: number, y: number) { this.buckets[this.key(x, y)].push(id); }
  /** Calls fn for every id in buckets overlapping the circle (caller does exact distance test). */
  query(x: number, y: number, r: number, fn: (id: number) => void) {
    const x0 = Math.max(0, Math.floor((x - r) / this.cell)), x1 = Math.min(this.cols - 1, Math.floor((x + r) / this.cell));
    const y0 = Math.max(0, Math.floor((y - r) / this.cell)), y1 = Math.min(this.rows - 1, Math.floor((y + r) / this.cell));
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const b = this.buckets[cy * this.cols + cx];
      for (let i = 0; i < b.length; i++) fn(b[i]);
    }
  }
}
