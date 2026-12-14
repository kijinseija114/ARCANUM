import { type Atelier, type Point, type Section, type Skin, type Strand,
  abs, aqua, boot, bronze, cloth, cos, face, gem, gold, gunmetal, ice, ink, iris, lace, lerp,
  metal, navy, PI, pow, side, silk, silver, sin, smoothstep, steel, sun, tau, teal } from './atelier'

const leather = 0x653948
const pine = 0x104655, jade = 0x17867e

function bodice(g: Atelier, hips: number, chest: number) {
  const bend = (v: number): Skin => [hips, chest, smoothstep(v, .06, .46)]
  const shape: Section[] = [
    [.943, .174, .137], [1.005, .161, .123], [1.077, .132, .105], [1.124, .126, .098],
    [1.198, .134, .114], [1.246, .153, .134, 0, -.009], [1.316, .17, .153, 0, -.025],
    [1.364, .171, .146, 0, -.021], [1.399, .181, .113, 0, -.01], [1.44, .195, .098],
    [1.47, .152, .093], [1.486, .071, .066],
  ]
  g.loft((_, v) => bend(v), u => abs(u - .5) < .103 ? silk : navy, shape, cloth, g.low ? 16 : 24)
  g.loft(chest, 0xf4b9aa, [[1.452, .068, .063], [1.515, .054, .052], [1.63, .059, .057]], face)
  g.loft(chest, navy, [[1.449, .116, .092], [1.49, .089, .082], [1.526, .076, .073]], cloth)
  g.loft(chest, sun, [[1.516, .082, .077], [1.53, .079, .074]], metal)
  for (const s of side) {
    const edge: Strand[] = [[.026, 1.138, -.102, .009], [.044, 1.22, -.124, .007],
      [.077, 1.309, -.169, .008], [.089, 1.371, -.151, .007], [.115, 1.42, -.096, .011],
      [.1, 1.464, -.084, .008]]
    for (const p of edge) p[0] *= s
    g.cord(chest, gold, edge)
    g.cord(chest, gold, [[0, 1.403, -.14, .005], [s * .077, 1.335, -.166, .004],
      [0, 1.224, -.134, .003]], metal, 6, 4)
    g.cord(chest, navy, [[s * .053, 1.46, -.091, .028], [s * .057, 1.4, -.14, .021],
      [s * .087, 1.354, -.162, .003]], cloth)
  }
  g.star(chest, gold, [0, 1.419, -.142], .061, .084, .025)
  g.star(chest, teal, [0, 1.419, -.16], .03, .047, .016, gem, .68)
  g.star(chest, ice, [0, 1.422, -.173], .014, .019, .007, gem)
  for (const [y, z] of [[1.261, -.154], [1.209, -.119], [1.171, -.113]]) {
    g.star(chest, bronze, [0, y, z], .01, .017, .007, metal, .68)
  }
  // Sash with a leather harness and a clasp.
  g.loft(hips, teal, [[1.027, .16, .13], [1.065, .155, .123], [1.115, .133, .11]])
  const belt = (y: number, w: number, d: number, lift: number, paint: number, finish: number) =>
    g.surface(hips, paint, finish, 24, 1, (u, v) => {
      const a = u * tau
      return [(w - lift * .28 * v) * sin(a), y + lift * v - .04 * sin(a), (d - .2 * lift * v) * cos(a)]
    })
  belt(1.018, .174, .145, .056, leather, cloth)
  belt(1.016, .177, .148, .009, gold, metal)
  belt(1.067, .161, .137, .008, gold, metal)
  g.star(hips, sun, [.033, 1.054, -.144], .053, .058, .016, metal, .71)
  g.star(hips, ink, [.033, 1.054, -.157], .033, .04, .008, cloth, .71)
  g.star(hips, aqua, [.033, 1.054, -.165], .021, .03, .007, gem)
  // Leather folio with a folded flap at the left hip.
  const folio: Section[] = [[.878, .008, .047, -.194, -.034], [.888, .04, .077, -.194, -.034],
    [.976, .045, .084, -.191, -.035], [1.02, .038, .076, -.182, -.034], [1.032, .004, .061, -.173, -.034]]
  g.loft(hips, leather, folio, cloth, 10)
  g.loft(hips, 0x91534b, [[.944, .052, .085, -.193, -.034],
    [.993, .054, .088, -.188, -.034], [1.031, .023, .063, -.174, -.035]], cloth, 10)
  g.loft(hips, gold, [[.939, .053, .087, -.193, -.034], [.95, .054, .087, -.193, -.034]], metal, 10)
  g.oval(hips, gold, [-.246, .953, -.035], .008, .019, .015, metal, 8)
}

function skirts(g: Atelier, hips: number, apron: number, train: number, tails: number[], long: boolean) {
  const n = g.low ? 32 : 48
  // The front pleats lift over either knee as one continuous panel. The longer
  // back and the sash use separate pivots to avoid splits on long strides.
  for (let layer = 0; layer <= 2; layer++) {
    const coverage = layer === 2 ? .389 : .5
    const angle = (u: number) => (u - .5) * tau * coverage * 2
    const skin = (u: number, v: number): Skin => {
      const c = cos(angle(u))
      const f = smoothstep(v, .025, c > 0 ? .41 : .68)
      return [hips, c > 0 ? train : apron, f * smoothstep(abs(c), 0, .68)]
    }
    const point = (u: number, v: number, lift: number): Point => {
      const a = angle(u), s = sin(a), c = cos(a)
      const wave = .013 * cos(a * 12)
      const base = layer === 0 ? .687 + .015 * cos(16 * a)
        : layer === 1 ? .744 + .017 * cos(6 * a) : .548 - .137 * c + .075 * pow(sin(a * 2), 2)
      const r = layer === 2 ? .16 + pow(v, .67) * (.217 + wave) :
        .15 + layer * .008 + v * (.133 + .01 * layer + wave - Math.max(0, c) * .083)
          + .027 * sin(PI * v) * Math.max(0, -c)
      const flare = long ? .104 * v * v + .13 * sin(PI * v) * smoothstep(-c, -.45, .31) : 0
      const radius = r + lift + flare
      const hem = long ? base - (layer === 2 ? .158 : .357) : base
      return [s * radius, lerp(1.05, hem, v), radius * c * (.81 + .19 * v) + .013 * v]
    }
    g.surface(skin, (u, v) => {
      if (long) {
        if (layer === 0) return navy
        if (layer === 1) return cos(8 * angle(u)) < 0 ? jade : pine
        return v > .75 ? jade : pine
      }
      if (layer === 0) return v < .7 ? lace : silk
      if (layer === 1) return cos(8 * angle(u)) < 0 ? iris : navy
      return v > .75 ? iris : navy
    }, cloth, n, 7, (u, v) => point(u, v, 0), false)
    for (const line of layer === 2 ? [1, .915] : [1]) {
      g.surface((u, v) => skin(u, line - .029 * v), line === 1 ? gold : sun,
        metal, n, 1, (u, v) => point(u, line - .029 * v, .004), false)
    }
    if (layer !== 2) continue
    for (const s of side) {
      const edge = (u: number) => s < 0 ? u * .012 : 1 - u * .012
      g.surface((u, v) => skin(edge(u), v), gold, metal, 1, 7, (u, v) => point(edge(u), v, .003), false)
    }
  }
  for (const s of side) {
    const tail = tails[s < 0 ? 0 : 1]
    const fabric = (u: number, v: number, lift: number): Point => {
      const x = .167 + v * .205 + sin(v * 4.5) * .026 + (u - .5) * (.046 + v * .058)
      const y = 1.07 - v * (.55 + s * .045) + pow(v, 6) * .102 * abs(u - .5)
      return [s * (x + lift), y, .028 + v * .29 + (u - .5) * .086 + .043 * sin(v * 6.4)]
    }
    g.surface(tail, (_, v) => v > .8 ? aqua : teal, cloth, 4, 10, (u, v) => fabric(u, v, 0), false)
    for (const u0 of [0, .92]) {
      g.surface(tail, sun, metal, 1, 10, (u, v) => fabric(u0 + u * .08, v, .002), false)
    }
  }
}

function mantle(g: Atelier, chest: number, cape: number, long: boolean) {
  const cols = g.low ? 14 : 24, rows = g.low ? 10 : 14
  const skin = (_: number, v: number): Skin => [chest, cape, smoothstep(v, 0, .56)]
  // Curvilinear coordinates keep the goldwork on the same folds as the cloth.
  const fabric = (u: number, v: number, lift: number): Point => {
    const f = (u - .5) * 2
    const width = .192 + (long ? .182 : .105) * v - .018 * sin(tau * v)
    const hem = (long ? .222 : .637) + .174 * pow(abs(f), 1.9) - .073 * cos(PI * 2 * f)
    const sag = v * ((long ? .293 : .17) + .061 * cos(PI * f) + .028 * cos(PI * 3 * f))
    return [f * width, lerp(1.47 - .054 * f * f, .671, v) + pow(v, 3.2) * (hem - .671),
      .13 + .052 * sin(PI * v) + sag - .039 * f * f + lift]
  }
  const panel = (a: number, b: number, lift: number, colour: number, finish: number) =>
    g.surface((u, v) => skin(u, lerp(a, b, v)), colour, finish, cols, 1, (u, v) => fabric(u, lerp(a, b, v), lift), false)
  g.surface(skin, (u, v) => long ? (v > .75 || abs(u - .5) > .39 ? jade : pine)
    : v > .75 ? iris : abs(u - .5) > .39 ? 0x27306a : navy, cloth,
    cols, rows, (u, v) => fabric(u, v, 0), false)
  panel(.895, .98, .004, long ? navy : teal, cloth)
  panel(.878, .898, .006, sun, metal)
  panel(.97, 1, .008, gold, metal)
  for (const edge of [0, .964]) {
    g.surface(skin, gold, metal, 1, rows, (u, v) => fabric(edge + .036 * u, v, .008), false)
  }
  // Inlaid compass. The ellipse is fitted in cloth space, even when running.
  const rosette = (u: number, v: number): [number, number] => [.5 + .288 * sin(tau * u) * v,
    .495 + .161 * cos(tau * u) * v]
  for (const r of [1, .73]) {
    const uv = (u: number, v: number) => rosette(u, r - .054 * v)
    g.surface((u, v) => skin(...uv(u, v)), r === 1 ? gold : sun, metal, cols, 1,
      (u, v) => fabric(...uv(u, v), .016))
  }
  for (let i = 0; i < 8; i++) {
    const a = tau * i / 8
    const compass = (u: number, v: number): [number, number] => {
      const l = i % 2 ? .18 : .36
      const r = lerp(0, l, u)
      return [.5 + sin(a) * r + cos(a) * v, .495 + cos(a) * r * .676 - sin(a) * v * .676]
    }
    const shape = (u: number, v: number) => compass(v, (u - .5) * lerp(.125, 0, v))
    g.surface((u, v) => skin(...shape(u, v)), u => u === 0 ? gold : sun, metal, 2, 4,
      (u, v) => fabric(...shape(u, v), .024), false)
  }
  const centre = fabric(.5, .495, .032)
  g.star(cape, teal, centre, .049, .071, .02, metal, .68)
  g.star(cape, ice, [centre[0], centre[1], centre[2] + .013], .023, .044, .008, gem)
  for (let j = 0; j < 7; j++) {
    const u = .14 + j * .12
    g.star(cape, sun, fabric(u, .804 - .048 * (j % 2), .012), .012, .024, .009)
  }
}

function bootAndLeg(g: Atelier, s: number, hips: number) {
  const x = s * .086
  const upper = g.joint(hips, x, .96, 0)
  const lower = g.joint(upper, x, .523, 0)
  const foot = g.joint(lower, x, .095, 0)
  function slice(bone: number, paint: number, profile: Section[], finish = cloth) {
    g.loft(bone, paint, profile.map(([y, w, d, , z]) => [y, w, d, x, z]), finish, g.low ? 10 : 14)
  }
  slice(upper, 0x403459, [[.488, .047, .046], [.547, .064, .067], [.677, .075, .081],
    [.843, .088, .098], [.936, .093, .101], [.99, .072, .081]])
  g.oval(lower, 0x403459, [x, .523, 0], .063, .069, .068)
  slice(lower, boot, [[.065, .048, .054], [.134, .047, .051], [.178, .043, .042],
    [.294, .061, .068, x, .009], [.353, .067, .075, x, .008], [.442, .058, .065],
    [.505, .06, .066], [.536, .062, .06]])
  slice(lower, leather, [[.397, .064, .071], [.451, .071, .077], [.489, .069, .076]])
  slice(lower, gold, [[.479, .072, .079], [.495, .072, .079]], metal)
  slice(lower, bronze, [[.396, .066, .074], [.407, .067, .074]], metal)
  slice(lower, bronze, [[.142, .053, .054], [.174, .05, .054]])
  slice(lower, sun, [[.152, .054, .055], [.163, .051, .055]], metal)
  g.star(lower, sun, [x, .428, -.077], .029, .057, .012)
  g.star(lower, teal, [x, .43, -.087], .013, .028, .009, gem, .71)
  g.star(lower, gold, [x, .398, .076], .019, .04, .012)
  for (let k = 0; k < 3; k++) {
    const h = .228 + k * .042
    g.cord(lower, leather, [[x - .039, h, -.036, .005],
      [x, h + .013, -.059, .006], [x + .039, h + .028, -.044, .005]], cloth, 4, 4)
  }
  g.cord(lower, bronze, [[x + s * .061, .454, .024, .005], [x + s * .064, .335, .026, .004],
    [x + s * .042, .186, .017, .004], [x + s * .052, .14, .016, .006]], metal)
  // Distinct toe box and lifted heel, continuous around the ankle during toe-off.
  slice(foot, boot, [[.025, .058, .125, x, -.055], [.048, .062, .129, x, -.056],
    [.077, .059, .121, x, -.054], [.091, .056, .097, x, -.032],
    [.115, .049, .065, x, -.009], [.143, .046, .052]])
  slice(foot, ink, [[.004, .047, .077, x, -.094], [.024, .063, .132, x, -.057],
    [.038, .063, .133, x, -.057]])
  slice(foot, ink, [[0, .039, .034, x, .028], [.046, .048, .044, x, .025]])
  slice(foot, gold, [[.036, .064, .134, x, -.056], [.043, .064, .134, x, -.056]], metal)
  return { upper, lower, foot }
}

function sleeve(g: Atelier, s: number, chest: number) {
  const x = s * .184
  const upper = g.joint(chest, x, 1.434, 0)
  const lower = g.joint(upper, x, 1.139, 0)
  const wrist = g.joint(lower, x, .887, 0)
  const tube = (bone: number, colour: number, profile: Section[], finish = cloth) =>
    g.loft(bone, colour, profile.map(([y, w, d]) => [y, w, d, x]), finish, g.low ? 10 : 14)
  g.oval(upper, navy, [x, 1.431, 0], .084, .069, .089)
  tube(upper, silk, [[1.109, .041], [1.167, .059], [1.213, .054], [1.291, .068],
    [1.315, .082], [1.344, .089], [1.405, .073]])
  tube(upper, navy, [[1.331, .104], [1.417, .094], [1.475, .067], [1.491, .022]])
  tube(upper, teal, [[1.335, .106], [1.362, .104]])
  tube(upper, sun, [[1.326, .108], [1.342, .107]], metal)
  tube(upper, gold, [[1.365, .104], [1.373, .103]], metal)
  g.oval(upper, gold, [x + s * .094, 1.404, 0], .012, .044, .032, metal, 8)
  g.oval(upper, aqua, [x + s * .102, 1.404, 0], .012, .028, .017, gem, 8)
  g.oval(lower, silk, [x, 1.139, 0], .054, .054, .055)
  tube(lower, silk, [[.924, .044], [.987, .056], [1.058, .06], [1.12, .064], [1.154, .054]])
  tube(lower, navy, [[.899, .032], [.899, .079], [.939, .069], [1.015, .06], [1.089, .067]])
  tube(lower, gold, [[1.077, .068], [1.096, .07]], metal)
  tube(lower, teal, [[.908, .079], [.945, .072]])
  tube(lower, sun, [[.895, .083], [.911, .081]], metal)
  tube(lower, boot, [[.861, .033], [.935, .045]])
  g.oval(wrist, boot, [x, .887, 0], .038, .037, .037)
  if (s < 0) {
    g.oval(wrist, boot, [x, .85, -.002], .031, .053, .04)
    for (let j = 0; j < 4; j++) {
      const z = .023 - j * .016
      const y = .749 + .005 * (2 - j) ** 2
      g.cord(wrist, boot, [[x, .837, z, .011], [x, .792, z, .01], [x + .012, y + .009, z, .008],
        [x + .018, y, z, .004]], cloth)
    }
    g.cord(wrist, boot, [[x, .861, -.024, .018], [x + .014, .833, -.048, .014],
      [x + .021, .795, -.051, .006]], cloth)
  } else {
    // The grip follows the wrist joint with the shaft held between thumb and palm.
    g.oval(wrist, boot, [x + .009, .894, -.038], .027, .046, .052)
    for (let j = 0; j < 4; j++) {
      const y = .862 + j * .022
      g.cord(wrist, j === 2 ? bronze : boot, [[x + .008, y, -.06, .014], [x + .008, y, -.095, .014],
        [x - .019, y, -.11, .013], [x - .043, y, -.092, .012], [x - .04, y, -.07, .01]], cloth)
    }
    g.cord(wrist, boot, [[x, .909, -.034, .02], [x - .034, .925, -.047, .015],
      [x - .043, .903, -.072, .012]], cloth)
  }
  return { upper, lower, wrist }
}

function outerSleeve(g: Atelier, arm: ReturnType<typeof sleeve>, plate: boolean) {
  const { upper, lower } = arm, x = g.bind[upper].x
  const finish = plate ? metal : cloth
  const tube = (bone: number, paint: number, sections: Section[], surface = finish) =>
    g.loft(bone, paint, sections.map(([y, r, d]) => [y, r, d, x]), surface, g.low ? 10 : 14)
  tube(upper, plate ? gunmetal : jade, [[1.254, .083], [1.313, .098], [1.364, .093]])
  tube(upper, gold, [[1.252, .087], [1.265, .09]], metal)
  tube(upper, plate ? steel : pine, [[1.296, .112], [1.374, .113], [1.459, .098], [1.503, .049],
    [1.509, .004]])
  tube(upper, sun, [[1.292, .116], [1.313, .117]], metal)
  if (plate) {
    tube(upper, silver, [[1.354, .143, .131], [1.431, .139, .128], [1.492, .11],
      [1.526, .066], [1.534, .005]])
    tube(upper, gold, [[1.345, .147, .135], [1.371, .148, .134]])
    const edge = x + Math.sign(x) * .137
    g.oval(upper, gunmetal, [edge, 1.412, 0], .019, .052, .048, metal, 8)
    g.oval(upper, aqua, [edge, 1.412, 0], .026, .031, .027, gem, 8)
  }
  tube(lower, plate ? steel : jade, [[.895, .086], [.958, .075], [1.012, .065], [1.094, .075]])
  tube(lower, gold, [[.894, .088], [.918, .086]], metal)
  tube(lower, sun, [[1.08, .077], [1.103, .076]], metal)
}

function armour(g: Atelier, hips: number, chest: number, apron: number, train: number,
  legs: ReturnType<typeof bootAndLeg>[]) {
  const bend = (_: number, v: number): Skin => [hips, chest, smoothstep(v, 0, .4)]
  g.loft(bend, (_, v) => v < .36 ? gunmetal : steel, [
    [1.082, .157, .129], [1.143, .149, .122], [1.217, .16, .141, 0, -.007],
    [1.312, .189, .177, 0, -.021], [1.367, .196, .175, 0, -.016], [1.418, .214, .143, 0, -.008],
    [1.456, .203, .116], [1.487, .146, .104], [1.501, .079, .079],
  ], metal)
  g.loft(chest, silver, [[1.445, .199, .132], [1.49, .155, .117], [1.51, .093, .088]], metal)
  g.loft(chest, gold, [[1.441, .204, .137], [1.457, .197, .135]], metal)
  // Low on the back so the crest clears the ends of the hair.
  for (const s of side) {
    g.cord(chest, gold, [[0, 1.159, .14, .007], [s * .097, 1.235, .121, .009],
      [s * .156, 1.346, .087, .012], [s * .164, 1.449, .08, .006]], metal, 6)
    g.cord(chest, silver, [[0, 1.219, -.156, .005], [s * .078, 1.315, -.183, .013],
      [s * .167, 1.415, -.11, .004]], metal, 5)
  }
  for (const [y, z] of [[1.249, .155], [1.362, -.192]]) {
    const relief = Math.sign(z)
    g.star(chest, navy, [0, y, z], .093, .103, .02, cloth, .69)
    g.star(chest, sun, [0, y, z + relief * .017], .083, .094, .014)
    g.star(chest, teal, [0, y, z + relief * .028], .035, .047, .014, gem, .72)
  }
  // Overlapping hip plates ride the same front/back pivots as the travel
  // skirt. Gaps between the lower edges let the knees pass on long strides.
  for (let i = 0; i < 10; i++) {
    const a = tau * i / 10
    const skin = (_: number, v: number): Skin => [hips, cos(a) > 0 ? train : apron,
      smoothstep(v, .04, .93) * abs(cos(a))]
    const panel = (u: number, v: number, lift: number): Point => {
      const k = 2 * u - 1, angle = a + k * (.33 - .03 * v)
      const radius = .164 + .144 * v + lift - .016 * k * k * v
      return [radius * sin(angle), 1.03 - v * (.319 + .043 * cos(2 * a) - .054 * abs(k)),
        .856 * radius * cos(angle)]
    }
    g.surface(skin, u => u < .5 ? steel : gunmetal, metal, 4, 4, (u, v) => panel(u, v, 0), false)
    for (const hem of [.47, .94]) {
      g.surface((u, v) => skin(u, hem + .06 * v), hem > .5 ? gold : silver, metal, 4, 1,
        (u, v) => panel(u, hem + .06 * v, .004), false)
    }
  }
  for (const { lower } of legs) {
    const x = g.bind[lower].x
    g.loft(lower, steel, [[.146, .056, .06, x], [.296, .071, .084, x, .008],
      [.416, .077, .086, x], [.494, .081, .085, x]], metal)
    g.loft(lower, gold, [[.461, .083, .089, x], [.482, .084, .089, x]], metal)
    g.oval(lower, silver, [x, .506, -.05], .077, .079, .052, metal)
    g.star(lower, gold, [x, .506, -.099], .033, .06, .012)
  }
}

export function costume(g: Atelier) {
  const hips = g.joint(0, 0, .973, 0)
  const chest = g.joint(hips, 0, 1.076, 0)
  const cape = g.joint(chest, 0, 1.445, .122)
  const apron = g.joint(hips, 0, .995, -.069)
  const train = g.joint(hips, 0, .995, .107)
  const tails = side.map(s => g.joint(hips, s * .145, 1.038, 0))
  const legs = side.map(s => bootAndLeg(g, s, hips))
  const arms = side.map(s => sleeve(g, s, chest))
  bodice(g, hips, chest)
  for (const body of ['travel', 'robe'] as const) {
    g.piece('body', body, () => {
      const long = body === 'robe'
      skirts(g, hips, apron, train, tails, long)
      mantle(g, chest, cape, long)
      if (long) for (const arm of arms) outerSleeve(g, arm, false)
    })
  }
  g.piece('body', 'plate', () => {
    armour(g, hips, chest, apron, train, legs)
    for (const arm of arms) outerSleeve(g, arm, true)
  })
  return { hips, chest, cape, apron, train, tails, legs, arms }
}
