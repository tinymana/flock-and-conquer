/** Isometric projection: 2:1 diamonds, 64x32 px per tile at zoom 1. World y grows down-right. */
export const TW = 64, TH = 32;
export const toScreen = (x: number, y: number): [number, number] => [(x - y) * (TW / 2), (x + y) * (TH / 2)];
export const toWorld = (sx: number, sy: number): [number, number] => {
  const a = sx / (TW / 2), b = sy / (TH / 2);
  return [(a + b) / 2, (b - a) / 2];
};
/** A world-space circle of radius r is an axis-aligned screen ellipse with these radii. */
export const ellipseR = (r: number): [number, number] => [r * TW / Math.SQRT2, r * TH / Math.SQRT2];
