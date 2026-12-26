import { type Atelier, type Point, type Section, type Strand,
  abs, aqua, bronze, cloth, cos, face, gem, gold, gunmetal, hair, ice, ink, iris,
  lerp, luminous, metal, milk, navy, PI, pow, side, silk, silver, sin, smoothstep, steel, sun, tau, teal } from './atelier'

const flax = 0xfff3ec, opal = 0xe2defd, lilac = 0xb7b0e2, shade = 0x8e88bf
const peach = 0xffd4c1, shadow = 0xe5a2a1

// Chin to hairline, with the jaw narrowing in both axes. All features follow the
// underlying cheek surface, including at three-quarter angles.
const jaw: Section[] = [
  [1.541, .006, .009, 0, -.07], [1.551, .031, .047, 0, -.046], [1.577, .066, .084, 0, -.022],
  [1.603, .088, .103, 0, -.008], [1.626, .099, .111], [1.656, .105, .115],
  [1.692, .106, .118], [1.728, .097, .108], [1.762, .077, .09], [1.79, .012, .014],
]
function cheek(x: number, y: number) {
  let i = 1
  while (i < jaw.length - 1 && jaw[i][0] < y) i++
  const a = jaw[i - 1], b = jaw[i]
  const w = (y - a[0]) / (b[0] - a[0])
  const z = lerp(a[4] || 0, b[4] || 0, w)
  const f = 1 - (x / lerp(a[1], b[1], w)) ** 2
  return z - lerp(a[2]!, b[2]!, w) * pow(Math.max(0, f), .325)
}

function features(g: Atelier, head: number, eyes: number) {
  g.surface(head, (u, v) => {
    if (v < .12) return 0xf3b4a8
    if (v > .62) return 0xf2b5aa
    const cheek = abs(u - .5)
    return (cheek > .1 && cheek < .16 && v < .41) ? 0xffb6ae : peach
  },
    face, g.low ? 20 : 32, jaw.length - 1, (u, v) => {
      const [y, w, d = w, , z = 0] = jaw[Math.round(v * (jaw.length - 1))]
      const c = cos(tau * u)
      return [w * sin(tau * u), y, z + d * (c >= 0 ? c : -pow(-c, .65))]
    })

  function line(bone: number, colour: number, s: number, path: number[][], offset = .0024) {
    const points = path.map(([x, y, r]) => [s * x, y, cheek(x, y) - offset, r] as Strand)
    g.cord(bone, colour, points, face, g.low ? path.length - 1 : 8, 4)
  }
  // Nose ridge, shaded lower lip and a soft smile.
  g.loft(head, (_, v) => v < .2 ? shadow : peach,
    [[1.593, .003, .004, 0, -.11], [1.6, .006, .01, 0, -.112], [1.616, .004, .002, 0, -.11]], face, 8)
  line(head, 0x9b535d, 1, [[-.019, 1.58, .0004], [-.009, 1.578, .0014], [.003, 1.578, .0015], [.014, 1.58, .0002]])
  line(head, 0xffac9c, 1, [[-.01, 1.574, .0001], [0, 1.573, .001], [.008, 1.574, .0003]])
  for (const s of side) {
    // The lashes and irises share a blink pivot.
    const x0 = .045, y0 = 1.631
    g.surface(eyes, (_, v) => v > .87 ? 0xd0bdd9 : milk, face, g.low ? 6 : 12, 3, (u, v) => {
      const x = .015 + .06 * u
      const y = y0 + (u - .5) * .006 + lerp(-.012, .014, v) * pow(sin(u * PI), .64)
      return [x * s, y, cheek(x, y) - .002]
    }, false)
    const pupil = (x: number, y: number, w: number, h: number, dz: number, paint: number | ((u: number, v: number) => number)) =>
      g.surface(eyes, paint, face, g.low ? 8 : 14, 2, (u, v) => {
        const dx = x + w * sin(tau * u) * v, dy = y + h * cos(tau * u) * v
        return [s * dx, dy, cheek(dx, dy) - dz]
      })
    pupil(x0, y0 + .001, .0152, .014, .003, ink)
    pupil(x0, y0 + .001, .0134, .0129, .0036, u => cos(tau * u) > .25 ? iris : aqua)
    pupil(x0, y0 + .004, .008, .0093, .0044, 0x201e4b)
    pupil(x0 + .006 * s, y0 + .0075, .0045, .004, .005, 0xfffaf9)
    pupil(x0 - .004 * s, y0 - .0074, .0029, .002, .005, ice)
    line(eyes, 0x39243f, s, [[.012, 1.628, .0003], [.025, 1.64, .0016], [.047, 1.645, .0029],
      [.066, 1.643, .0038], [.075, 1.636, .0027], [.083, 1.646, .0001]], .006)
    line(eyes, 0x55374e, s, [[.041, 1.618, .0002], [.062, 1.621, .0008], [.074, 1.634, .0014]], .004)
    line(head, 0x875871, s, [[.017, 1.66, .0006], [.038, 1.668, .0024], [.062, 1.669, .0021], [.077, 1.662, .0001]])
    if (!g.low) for (let n = 0; n < 3; n++) {
      const x = .058 + .006 * n
      line(head, 0xf5a698, s, [[x, 1.606, .0002], [x + .003, 1.612, .001]])
    }
    g.cord(head, peach, [[s * .09, 1.591, .006, .012], [s * .113, 1.614, .005, .019],
      [s * .176, 1.669, .038, .0001]], face)
    g.cord(head, shadow, [[s * .103, 1.604, -.009, .005], [s * .124, 1.628, -.004, .005],
      [s * .151, 1.649, .022, .001]], face)
    g.cord(head, sun, [[s * .114, 1.606, -.011, .004], [s * .118, 1.558, -.027, .002]], metal, 1, 4)
    g.star(head, gold, [s * .118, 1.556, -.027], .014, .029, .009, metal, .72)
    g.star(head, aqua, [s * .118, 1.556, -.027], .01, .021, .01, gem, .72)
  }
}

/** A lock is an elliptic sweep. Taper, colour at the roots, and the direction
 *  of the flat side are independent of its path through space. */
function tresses(g: Atelier, head: number, cascade: number, curl: number[]) {
  g.loft(head, (_, v) => v < .2 ? shade : v < .56 ? lilac : opal,
    [[1.543, .079, .067, 0, .058], [1.586, .115, .096, 0, .041],
      [1.655, .124, .097, 0, .05], [1.703, .132, .144, 0, .008],
      [1.765, .118, .139], [1.805, .077, .089], [1.824, .001, .001]], hair, g.low ? 14 : 24)
  function lock(bone: number, path: Strand[], angle: number, front: boolean, mist = false) {
    const n = path.length - 1
    const paint = (u: number, v: number) => {
      if (v > .94) return mist ? 0x96dae9 : lilac
      if (v < .09 || abs(sin(tau * u)) > .915) return front ? lilac : shade
      return v > .64 ? opal : front ? flax : milk
    }
    const rows = g.low ? n : n * 2
    const controls = Array.from({ length: rows + 1 }, (_, j) => {
      const pos = j * n / rows, i = Math.floor(pos)
      if (pos === i) return path[i]
      // Uniform Catmull-Rom midpoint. Do the interpolation just once per section.
      return path[i].map((p, k) => (9 * (p + path[i + 1][k]) -
        path[Math.max(0, i - 1)][k] - path[Math.min(n, i + 2)][k]) / 16)
    })
    g.surface((_, v) => [head, bone, smoothstep(v, 0, .85)], paint, hair, g.low ? 6 : 8, rows, (u, v) => {
      const [x, y, z, w] = controls[Math.round(rows * v)]
      const a = w * sin(u * tau), b = .56 * w * cos(u * tau)
      return [x + a * cos(angle) + b * sin(angle), y, z - a * sin(angle) + b * cos(angle)]
    })
  }
  // The centre of the fringe sweeps off to one side, leaving both eyes clear.
  lock(head, [[-.035, 1.796, -.059, .025], [-.019, 1.742, -.127, .041],
    [.002, 1.702, -.142, .035], [.012, 1.66, -.134, .018], [.003, 1.629, -.121, .0003]], -.06, true)
  lock(head, [[.004, 1.791, -.071, .038], [.034, 1.739, -.128, .038],
    [.047, 1.693, -.125, .031], [.058, 1.669, -.111, .02], [.073, 1.645, -.092, .0002]], -.41, true)
  lock(head, [[-.03, 1.786, -.07, .03], [-.047, 1.737, -.13, .034],
    [-.059, 1.692, -.124, .03], [-.061, 1.672, -.113, .021], [-.04, 1.646, -.115, .0002]], .38, true)
  for (const s of side) {
    const k = curl[s < 0 ? 0 : 1]
    lock(head, [[s * .061, 1.789, -.061, .032], [s * .08, 1.725, -.104, .04],
      [s * .087, 1.671, -.084, .034], [s * .079, 1.619, -.089, .013],
      [s * .066, 1.601, -.102, .0003]], -s * .89, true)
    lock(k, [[s * .08, 1.758, -.069, .022], [s * .106, 1.679, -.059, .034],
      [s * .105, 1.606, -.061, .021], [s * .091, 1.539, -.098, .021],
      [s * .115, 1.479, -.141, .023], [s * .129, 1.437, -.159, .015],
      [s * .112, 1.398 - s * .015, -.178, .0003]], -s * .84, true, true)
    lock(k, [[s * .086, 1.765, -.048, .024], [s * .117, 1.674, -.04, .019],
      [s * .123, 1.61, -.042, .011], [s * .117, 1.543, -.071, .008],
      [s * .14, 1.48, -.119, .0003]], -s * .78, true)
  }
  // A fan of independently shaped, overlapping layers behind the ears.
  for (let j = -4; j <= 4; j++) {
    const f = j / 4, s = sin(f * 1.32), c = cos(f * 1.32)
    const r = .05 - .007 * abs(f)
    const y = 1.265 + .115 * abs(f) + .034 * sin(j * 4.3)
    lock(cascade, [[.087 * s, 1.778, .09 * c, r],
      [.124 * s, 1.718, .145 * c + .004, r], [.126 * s, 1.635, .141 * c + .018, r],
      [.109 * s, 1.556, .133 * c + .046, r * .91], [.114 * s - .015, 1.478, .09 * c + .107, r * .88],
      [.157 * s - .012, (1.48 + y) / 2, .063 * c + .146, r * .73],
      [.159 * s + .032 * sin(j + .7) + .012, y, .06 * c + .163, .0001]], f * .87, false, true)
    if (abs(j) < 4 && (!g.low || j % 2 === 0)) {
      lock(cascade, [[.119 * s, 1.756, .152 * c + .027, .011],
        [.135 * s, 1.689, .16 * c + .027, .016], [.134 * s, 1.621, .157 * c + .031, .022],
        [.114 * s - .012, 1.549, .156 * c + .051, .026], [.127 * s - .011, 1.469, .092 * c + .131, .019],
        [.18 * s + .034, y + .017, .074 * c + .167, .0001]], f, false)
    }
  }
  // Twin plaits meet at the clasp, below the brim from the trailing camera.
  for (const s of side) {
    const plait: Strand[] = []
    for (let j = 0; j <= 10; j++) {
      const f = j / 10
      plait.push([s * .132 * cos(f * PI * .5) - .013 * f, 1.627 - .117 * f + .005 * cos(5 * PI * f),
        .072 + .159 * sin(f * PI * .5), .017 + .005 * sin(5 * PI * f)])
    }
    g.cord((_, v) => [head, cascade, .32 + v * .47], (_, v) => cos(5 * PI * v) < .3 ? opal : flax,
      plait, hair, 10, 6)
    g.cord([head, cascade, .81], sun, [[-.013, 1.51, .234, .006], [s * .026 - .013, 1.452, .236, .003],
      [s * .039 - .016, 1.41, .243, .001]], metal, 4, 4)
  }
  g.star([head, cascade, .79], gold, [-.013, 1.51, .236], .049, .049, .016)
  g.star([head, cascade, .79], teal, [-.013, 1.51, .247], .021, .031, .011, gem, .7)
  g.star([head, cascade, .79], ice, [-.013, 1.512, .259], .012, .015, .007, luminous)
}

function hat(g: Atelier, head: number, pendant: number) {
  // Wavy, upturned brim. Both edges echo the astrolabe on the staff.
  const n = g.low ? 32 : 56
  const rim = (a: number, r: number, lift: number): Point => {
    const wave = .043 * sin(a + .18) - .036 * cos(a) + .019 * cos(3 * a - 1.3)
    return [r * .385 * sin(a), 1.757 + lift + wave * r * r + .024 * pow(r, 5),
      r * .321 * cos(a) + .012]
  }
  const band = (begin: number, end: number, lift: number, paint: number, finish = cloth) =>
    g.surface(head, paint, finish, n, 1, (u, v) => rim(u * tau, lerp(begin, end, v), lift))
  g.surface(head, (_, v) => v > .72 ? navy : iris, cloth, n, 5, (u, v) => rim(u * tau, 1 - .67 * v, 0))
  band(1.004, .965, .001, gold, metal)
  band(.931, .916, .001, sun, metal)
  band(.972, 1.001, -.009, bronze, metal)
  band(.916, .941, -.003, sun, metal)
  g.surface(head, gold, metal, n, 1, (u, v) => rim(u * tau, 1.001, -.01 * v))
  for (let j = 0; j < 16; j++) {
    const a = (j + .5) * tau / 16
    const size = j % 2 === 0 ? .156 : .086
    g.surface(head, sun, metal, 8, 1, (u, v) => {
      const r = Math.round(u * 8) % 2 === 0 ? v : .31 * v
      return rim(a + sin(tau * u) * r * .053, .818 + cos(tau * u) * r * size, .005)
    })
  }
  // A folded crown, leaning away from the staff.
  const crown = [
    [1.751, .186, .161, 0, .014, 0], [1.787, .173, .15, -.003, .017, 0],
    [1.843, .142, .128, -.006, .026, 0], [1.86, .145, .129, -.007, .024, .018],
    [1.879, .123, .117, -.004, .016, .008], [1.894, .128, .117, -.014, .015, 0],
    [1.951, .108, .098, -.018, .016, .16], [2.007, .093, .084, -.047, .021, .39],
    [2.062, .075, .067, -.085, .029, .66], [2.098, .06, .053, -.124, .04, .94],
    [2.118, .043, .042, -.17, .053, 1.32], [2.115, .036, .034, -.21, .064, 1.76],
    [2.086, .031, .029, -.25, .074, 2.21], [2.042, .022, .021, -.273, .087, 2.79],
    [1.989, .001, .001, -.277, .092, 2.94],
  ]
  const section = (u: number, i: number, extra = 0): Point => {
    const [y, w, d, x, z, tilt] = crown[i]
    const r = (w + extra) * sin(u * tau)
    return [x + r * cos(tilt), y + r * sin(tilt), z + (d + extra) * cos(u * tau)]
  }
  const sides = g.low ? 14 : 22
  g.surface(head, (_, v) => v < .31 || v > .8 ? navy : v < .45 ? iris : 0x34316b, cloth,
    sides, crown.length - 1, (u, v) => section(u, Math.round(v * (crown.length - 1))))
  for (const j of [5, 9, 13]) {
    g.surface(head, sun, metal, sides, 1, (u, v) => {
      const a = section(u, j, .002), b = section(u, j + 1, .002)
      return a.map((p, k) => lerp(p, b[k], v * (j === 13 ? .86 : .18))) as Point
    })
  }
  g.loft(head, (_, v) => v < .45 ? 0x0b517d : teal, [[1.76, .19, .164, 0, .013],
    [1.786, .184, .161, -.003, .017], [1.817, .166, .151, -.004, .021],
    [1.837, .159, .143, -.006, .024]], cloth, 20)
  for (const [y, w, d, x, z] of [[1.768, .191, .165, 0, .013], [1.83, .163, .147, -.006, .024]]) {
    g.loft(head, sun, [[y, w, d, x, z], [y + .009, w - .003, d - .003, x - .003, z]], metal, 20)
  }
  for (const s of side) {
    const z = s > 0 ? .182 : -.145
    g.star(head, gold, [0, 1.812, z], .071, .049, .019)
    g.star(head, ice, [0, 1.812, z + .012 * s], .024, .029, .015, gem, .71)
    g.star(head, sun, [-.054, 1.997, .02 + .087 * s], .018, .036, .008)
    g.star(head, gold, [-.007, 1.965, .018 + .094 * s], .008, .015, .006)
    g.star(head, gold, [-.093, 2.022, .026 + .078 * s], .007, .012, .006)
    for (let j = 0; j < 3; j++) {
      const f = j / 2
      const z0 = s * (.173 - f * .013) + .012
      g.star(head, sun, [.057 + f * .037, 1.801, z0], .006, .012, .004)
    }
    const path: Strand[] = [[-.198, 1.811, s * .035, .005],
      [-.217, 1.846, s * .071, .017], [-.235, 1.899, s * .107, .012], [-.238, 1.94, s * .125, .0001]]
    g.cord(head, s > 0 ? aqua : silk, path, cloth)
  }
  // The plume and falling charm sit clear of the crown silhouette.
  for (let j = 0; j < 3; j++) {
    const a = .12 + j * .36
    const x = -.285 - .088 * sin(a), y = 1.844 + .175 * cos(a), z = -.033 - .05 * j
    g.cord(head, j === 0 ? gold : j === 1 ? silk : aqua,
      [[-.16, 1.785, -.016, .003], [-.241, 1.854, z * .48, .022],
        [lerp(-.241, x, .56), lerp(1.854, y, .71), z * .83, .014], [x, y, z, .0001]], hair, 6)
  }
  g.cord(pendant, sun, [[-.277, 1.986, .092, .004], [-.277, 1.907, .092, .0025]], metal, 1, 4)
  g.star(pendant, sun, [-.277, 1.901, .092], .024, .046, .012)
  g.star(pendant, aqua, [-.277, 1.903, .1], .013, .024, .007, luminous, .69)
}

export function wizardHat(g: Atelier, head: number, pendant: number) {
  const velvet = 0x512c82, violet = 0x884aba
  const n = g.low ? 32 : 48
  const brim = (u: number, r: number, lift = 0): Point => {
    const a = u * tau, scallop = cos(8 * a)
    const radius = r * (.378 + .018 * scallop * r)
    return [radius * sin(a), 1.768 + lift + r * r * (.019 * sin(3 * a) - .026 * scallop - .03 * cos(a)),
      .89 * radius * cos(a) + .016]
  }
  g.surface(head, (_, v) => v < .4 ? velvet : violet, cloth, n, 4, (u, v) => brim(u, .29 + v * .71))
  for (const r of [1, .882]) {
    g.surface(head, gold, metal, n, 1, (u, v) => brim(u, r - .037 * v, .004))
  }
  g.surface(head, sun, metal, n, 1, (u, v) => brim(u, 1, .005 - .016 * v))
  for (let i = 0; i < 8; i++) {
    const [x, y, z] = brim(i / 8, 1)
    const drop = .086 + .033 * (i % 2)
    g.cord(head, gold, [[x, y, z, .004], [x, y - drop, z, .002]], metal, 1, 4)
    g.oval(head, sun, [x, y - .04, z], .011, .011, .011, metal, 6)
    g.star(head, aqua, [x, y - drop, z], .019, .033, .015, gem, .67)
  }
  g.loft(head, (u, v) => cos(8 * tau * u) < -.5 ? 0x332163 : v > .67 ? violet : velvet, [
    [1.745, .197, .177, 0, .018], [1.821, .168, .154, 0, .02], [1.875, .145, .131, .007, .026],
    [1.89, .154, .136, 0, .026], [1.917, .124, .116, -.003, .023], [2.031, .098, .087, -.041, .017],
    [2.135, .068, .061, -.048, .03], [2.214, .045, .042, -.09, .044],
    [2.26, .026, .027, -.134, .061], [2.29, .001, .001, -.217, .081],
  ], cloth, g.low ? 16 : 24)
  g.loft(head, ink, [[1.77, .201, .178, 0, .018], [1.855, .165, .152, 0, .026]])
  g.loft(head, gold, [[1.835, .177, .161, 0, .026], [1.859, .166, .155, 0, .026]], metal)
  for (const s of side) {
    g.star(head, sun, [0, 1.814, .021 + s * .17], .072, .084, .025)
    g.star(head, aqua, [0, 1.814, .021 + s * .187], .032, .052, .017, gem, .67)
  }
  // Start the tilted orbit at the existing pivot of the swinging charm.
  const orbit: Strand[] = []
  for (let i = 0; i <= n; i++) {
    const a = i * tau / n, c = cos(a), s = sin(a)
    const p: Point = [-.056 - .221 * c, 2.029 - .044 * c + .096 * s, .026 + .066 * c + .17 * s]
    orbit.push([...p, .007])
    if (i < n && i % (n / 8) === 0) g.star(head, sun, p, .022, .034, .014)
  }
  g.cord(head, gold, orbit, metal, n, 4)
  g.cord(pendant, sun, [[-.277, 1.985, .092, .003], [-.277, 1.91, .092, .002]], metal, 1, 4)
  g.star(pendant, ice, [-.277, 1.903, .092], .028, .048, .016, luminous, .62)
}

export function wingedHelm(g: Atelier, head: number) {
  const n = g.low ? 16 : 24
  g.loft(head, u => cos(8 * tau * u) > .5 ? silver : steel, [
    [1.679, .171, .19, 0, .021], [1.732, .169, .19, 0, .021], [1.8, .146, .16, 0, .026],
    [1.853, .084, .099, 0, .029], [1.879, .002, .002, 0, .03],
  ], metal, n)
  g.loft(head, gunmetal, [[1.669, .175, .194, 0, .021], [1.718, .173, .193, 0, .021]], metal, n)
  for (const h of [1.664, 1.711]) g.loft(head, gold, [[h, .18, .198, 0, .021],
    [h + .013, .177, .196, 0, .021]], metal, n)
  g.cord(head, gold, [[0, 1.715, -.171, .011], [0, 1.81, -.135, .016], [0, 1.882, .03, .023],
    [0, 1.81, .185, .016], [0, 1.713, .216, .01]], metal, 12)
  for (const s of side) {
    g.star(head, sun, [0, 1.711, .021 + s * .195], .062, .061, .018)
    g.star(head, teal, [0, 1.711, .021 + s * .209], .026, .036, .011, gem, .69)
    g.oval(head, gunmetal, [s * .148, 1.658, .017], .047, .084, .076, metal)
    for (let j = 0; j < 3; j++) {
      g.cord(head, j === 0 ? sun : j === 1 ? silver : steel, [
        [s * .167, 1.683, .017, .024], [s * .221, 1.763 - j * .042, .03 + j * .023, .034],
        [s * (.257 + j * .022), 1.837 - j * .052, .05 + j * .036, .022],
        [s * (.279 + j * .025), 1.925 - j * .069, .057 + j * .045, .0001],
      ], metal, 5, 4)
    }
    g.oval(head, gold, [s * .181, 1.692, .016], .034, .057, .054, metal, 8)
    g.oval(head, aqua, [s * .201, 1.692, .016], .02, .038, .036, gem, 8)
  }
}

export function portrait(g: Atelier, chest: number) {
  const head = g.joint(chest, 0, 1.527, 0)
  const eyes = g.joint(head, 0, 1.631, -.11)
  const cascade = g.joint(head, 0, 1.627, .097)
  const curl = side.map(s => g.joint(head, s * .106, 1.607, -.059))
  const pendant = g.joint(head, -.277, 1.985, .092)
  features(g, head, eyes)
  tresses(g, head, cascade, curl)
  g.piece('head', 'none', () => hat(g, head, pendant))
  g.piece('head', 'wizard', () => wizardHat(g, head, pendant))
  g.piece('head', 'helm', () => wingedHelm(g, head))
  return { head, eyes, cascade, curl, pendant }
}
