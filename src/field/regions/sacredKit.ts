import { tint, type Ink, type Masonry, type Point } from '../village/geometry'
import { dice, tau } from '../village/paint'

export function plot(x: number, z: number, halfX: number, halfZ: number, height: number, yaw = 0) {
  return { x, z, halfX, halfZ, height, yaw }
}
export type Plot = ReturnType<typeof plot>

// The first facet faces local +Z so that a window can sit on every facet
// at radius * cos(pi / sides). Each row ends one course of the profile.
type Course = [height: number, radius: number, bottom: Ink, top?: Ink]
export function turn(m: Masonry, x: number, z: number, sides: number, y: number, r: number,
  courses: Course[], lit = true) {
  for (let i = 0; i < sides; i++) {
    const a = tau * (i - .5) / sides, b = tau * (i + .5) / sides
    const l = (h: number, d: number): Point => [x + Math.sin(a) * d, h, z + Math.cos(a) * d]
    const u = (h: number, d: number): Point => [x + Math.sin(b) * d, h, z + Math.cos(b) * d]
    let p = l(y, r), q = u(y, r)
    for (const [h, d, ink, top] of courses) {
      const s = l(h, d), t = u(h, d)
      m.quad(p, q, t, s, ink, undefined, top, lit)
      p = s
      q = t
    }
  }
}

// Insert in a wall, with a curved or pointed head and continuous glass
// gradient from the sill to the crown.
export function arch(m: Masonry, x: number, y: number, z: number, w: number, h: number,
  ink: Ink, top: Ink = ink, pointed = false) {
  const count = m.low ? 6 : 10
  const at = (i: number): Point => {
    const angle = Math.PI * (i / count - .5)
    const u = Math.sin(angle)
    const v = pointed ? Math.sqrt((1 - Math.abs(u)) * (1 + Math.abs(u) / 3)) : Math.cos(angle)
    return [x + u * w / 2, y + h - Math.min(h, w * (pointed ? .86 : .5)) * (1 - v), z]
  }
  let p = at(0)
  for (let i = 1; i <= count; i++) {
    const q = at(i)
    m.quad([p[0], y, z], [q[0], y, z], q, p, ink, undefined, top)
    p = q
  }
}

export function star(m: Masonry, x: number, y: number, z: number, w: number, h: number, ink: Ink) {
  for (const s of [-1, 1]) for (const t of [-1, 1]) {
    m.quad([x, y, z], [x + s * w, y, z], [x + s * w * .23, y + t * h * .23, z], [x, y + t * h, z], ink)
  }
}

export function halo(m: Masonry, x: number, y: number, z: number, r: number, thickness: number,
  ink: Ink, count = m.low ? 24 : 40) {
  const at = (i: number, d: number): Point => [x + d * Math.sin(tau * i / count), y + d * Math.cos(tau * i / count), z]
  for (let i = 0; i < count; i++) {
    m.quad(at(i, r - thickness), at(i + 1, r - thickness), at(i + 1, r), at(i, r), ink)
  }
}

// Pleated silk with an embroidered hem. Keep all embroidery on the folds,
// including the long central point, so there is no clipping in profile.
export function pennant(m: Masonry, x: number, y: number, z: number, w: number, h: number,
  silk: Ink, gold: Ink, sun: boolean) {
  m.beam([x - w * .66, y, z], [x + w * .66, y, z], .047, .047, gold)
  const at = (t: number, v: number): Point =>
    [x + w * t / 8, y - h * v + Math.abs(t) * v * w * .067, z + w * (.025 * Math.cos(t * Math.PI) + v * .1)]
  for (let i = -4; i < 4; i++) {
    const c = tint(silk, (i & 1) ? .79 : 1.11)
    m.quad(at(i, 1), at(i + 1, 1), at(i + 1, 0), at(i, 0), c, undefined, tint(c, .64))
    for (const v of [.08, .93]) {
      const trim = (j: number, offset: number): Point => {
        const [x, y, z] = at(j, v)
        return [x, y + offset, z + .009]
      }
      m.quad(trim(i, -.018), trim(i + 1, -.018), trim(i + 1, .018), trim(i, .018), gold)
    }
  }
  const u = y - h * .46, f = z + w * .1
  star(m, x, u, f, w * .29, w * .46, gold)
  if (sun) halo(m, x, u, f, w * .21, w * .034, gold, 12)
  else for (const s of [-1, 1]) star(m, x, u + s * w * .6, f + .02, w * .054, w * .083, gold)
}

// Radial foliage clumps with tiny four-petalled flowers. The random stream
// is local to a bed, so editing a street does not move its neighbours.
export function blossoms(m: Masonry, x: number, y: number, z: number, r: number,
  leaf: Ink, flower: Ink, seed: number) {
  const rand = dice(seed)
  const n = (m.low ? 22 : 42) * r
  turn(m, x, z, 8, y - .06, r, [[y + .16, r * .75, tint(leaf, .45), leaf], [y + .21, 0, leaf]])
  for (let i = 0; i < n; i++) {
    const angle = i * 2.4, a = Math.cos(angle), b = Math.sin(angle)
    const d = (.25 + rand() * .75) * r
    const u = x + d * a, v = z + d * b, h = y + .18 + rand() * .17
    const c = tint(leaf, .7 + rand() * .59)
    for (const s of [-1, 1]) {
      const p = u + s * .085 * b, q = v - s * .085 * a
      m.quad([u - .13 * a, y, v - .13 * b], [p + .11 * a, h - .13, q + .11 * b],
        [p + .18 * a, h + .02, q + .18 * b], [u, h - .06, v], c, undefined, tint(c, 1.72))
    }
    if (i % 3 === 0) continue
    const petals = i % 4 ? flower : 0xffecab
    for (let j = 0; j < 4; j++) {
      const a = Math.cos(j * Math.PI / 2) * .083, b = Math.sin(j * Math.PI / 2) * .083
      m.quad([u, h - .035, v], [u + .62 * a + .49 * b, h, v + .62 * b - .49 * a],
        [u + a, h + .068, v + b], [u + .62 * a - .49 * b, h, v + .62 * b + .49 * a], petals, undefined, 0xfffbee)
    }
  }
}
