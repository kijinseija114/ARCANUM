export const lanes = [
  [0, -28, 0, 28, 2.14], [-15, -8, 15, 8, 1.65], [-15, 8, 15, -8, 1.65],
  [-11, 8, 11, 8, 1.27], [-13, -7, -14, 8, 1.37], [13, -7, 14, 8, 1.37],
  [-11, 8, -11, 15, 1.22], [11, 8, 11, 15, 1.22], [-14, -7, -16, -17, 1.05], [14, -7, 16, -17, 1.05],
  [-13, -7, -1, -16, 1.03], [13, -7, 1, -16, 1.03], [-9, 13, 8, 12, 1.1],
  [-11, -1.5, 11, -1.5, 1.2], [-19, 2, -11, 2, .95], [8, 3, 19, 4, .9],
  [-18, -7, 18, -7, 1.15],
] as const
export const yards = [[0, 0, 7.89], [0, -14, 2.87], [-13, -7, 2.84], [13, -7, 2.94], [-11, 8, 2.84], [11, 8, 2.84]]

// The same plan controls the grass cards and the stone border on the ground.
export function verge(x: number, z: number) {
  let near = 80
  for (const [a, b, r] of yards) near = Math.min(near, Math.hypot(x - a, z - b) - r)
  for (const [a, b, c, d, w] of lanes) {
    const u = c - a, v = d - b
    const k = Math.max(0,Math.min(1,((x-a)*u+(z-b)*v)/(u*u+v*v)))
    near = Math.min(near, Math.hypot(x - a - k * u, z - b - k * v) - w)
  }
  return near
}
