import {piles} from './dryingHouse'

// Plan coordinates are metres. +Z is the front of a shop in its local frame.
export interface Obstacle {
  /** Replaced by physical members while the outdoor world is active. */
  living?:boolean
  x: number
  z: number
  halfX: number
  halfZ: number
  height: number
  yaw?: number
}
/** Ceiling in the camera's path, with a walkable gap below it. */
export type Overhang = Obstacle & { base: number }

function site(x: number, z: number, halfX: number, halfZ: number, height: number, yaw: number) {
  return { x, z, halfX, halfZ, height, yaw }
}

// The lanes beside the north road pass behind the two corner shops.
export const houses = [
  site(-10.95, -1, 2.68, 2.12, 7.6, 1.24),
  site(11, -.55, 2.59, 2.09, 6.9, -1.31),
  site(-7.97, -11.54, 2.61, 2.22, 7.28, .57),
  site(8.68, -11.86, 2.84, 2.23, 8.34, -.6),
  site(-6.49, -19.1, 2.45, 2.18, 6.77, .23),
  site(6.25, -19.4, 2.55, 2.21, 6.1, -.19),
  site(-19.25, -10.75, 2.52, 2.04, 6.72, 1.1),
  site(-18.65, 2.54, 2.85, 2.17, 7.53, 1.84),
  site(19.18, -6.6, 2.75, 2.24, 7, -1.54),
  site(18.56, 7.9, 2.4, 2.18, 6.83, -1.95),
  site(-11.1, 15.86, 2.63, 2.21, 7.22, 2.84),
  site(9.68, 15.8, 2.84, 2.01, 6.48, -2.75),
  site(-3.93, 19.06, 2.44, 2.1, 6.3, 2.99),
]

export const stalls = [
  site(-4.61, -8.55, 1.47, .84, 2.82, .31),
  site(8.93, 4.22, 1.56, .79, 2.82, -1.7),
  site(-8.25, 5.08, 1.39, .82, 2.82, 1.73),
  site(4.66, 13.55, 1.55, .86, 2.82, -2.99),
  site(-17.7, -3.94, 1.47, .79, 2.82, 1.77),
]

export const trees = [
  [-4.23, -13.74, 5.93], [5.86, -8.02, 5.82], [3.52, -16.32, 5.26],
  [-8.76, 2.73, 5.1], [12.27, 3.94, 5.81], [-7.1, 9.24, 6.37],
  [7.04, 10.42, 5.72], [1.24, 18.6, 7.7], [15.55, 12.2, 6.62],
  [-15.7, 10.2, 6.08], [18.41, -.71, 5.7], [-19.22, -17.18, 6.58],
  [14.43, -15.84, 5.3], [-15.42, -18.8, 6.43], [17.75, 18.72, 7.7],
] as const

export const lanterns = [
  [-7.7, -3.3], [7.8, -3.05], [4.54, -7.79], [-2.84, -10.23],
  [2.52, -12.58], [-2.51, -17.3], [2.51, -20.61], [-7.07, 6.82],
  [7.21, 5.91], [-3.18, 10.42], [2.44, 13.32], [-13.22, 4.6],
  [15.46, -3.79], [-16.11, -9.65], [13.84, 10.12], [12.45, -12.49],
] as const

export const obstacles: Obstacle[] = [
  ...piles,
  ...houses.map(o=>({...o,living:true})),
  ...stalls.map(o=>({...o,living:true})),
  ...trees.map(([x, z]) => ({...site(x, z, .37, .37, 3.5, 0),living:true})),
  ...lanterns.map(([x,z])=>({...site(x,z,.23,.23,3.52,0),living:true})),
]

// The forest, gate and high banks are outside the walkable square. Retract
// the camera before they enter the line of sight, without blocking spells.
export function cameraBoundary(edge: number): Obstacle[] {
  return [-1, 1].flatMap(s => [
    site(0, s * (edge + 1.7), edge + 2, .1, 7.6, 0),
    site(s * (edge + 1.7), 0, .1, edge + 2, 7.6, 0),
  ])
}
export const boundary = cameraBoundary(22)
export const cameraObstacles = [...obstacles, ...boundary]
