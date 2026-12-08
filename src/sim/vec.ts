// Small allocation-free helpers. Only + - * / and sqrt are used in the simulation (no trig), so
// results are bit-identical across JS engines (IEEE-754 guarantees correctly rounded sqrt).
export const hyp = (x: number, y: number) => Math.sqrt(x * x + y * y);
export const len = (x: number, y: number) => Math.sqrt(x * x + y * y);
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export function norm(x: number, y: number): [number, number] {
  const l = Math.sqrt(x * x + y * y);
  return l > 1e-9 ? [x / l, y / l] : [0, 0];
}
/** Rotate unit-ish vector (x,y) by a small step toward its perpendicular; sign +1 = clockwise on screen. */
export function rotateStep(x: number, y: number, step: number, sign: 1 | -1): [number, number] {
  const px = -y * sign, py = x * sign;
  return norm(x + px * step, y + py * step);
}
