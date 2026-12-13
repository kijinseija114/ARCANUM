import { type Atelier, type Section, type Strand, aqua, bronze, cloth, cos, gem, gold, ice,
  ink, iris, luminous, metal, navy, PI, side, sin, sun, tau, teal } from './atelier'

export function astrolabe(g: Atelier, wrist: number) {
  const x = .166, z = -.08, y = 1.703
  const mount = g.joint(wrist, x, y, z)
  const dial = g.joint(mount, x, y, z)
  const crystal = g.joint(mount, x, y, z)
  function lathe(colour: number, shape: Section[], finish = metal) {
    g.loft(mount, colour, shape.map(([h, r]) => [h, r, r, x, z]), finish, g.low ? 8 : 12)
  }
  lathe(ink, [[.021, .008], [.121, .018], [.757, .017], [.805, .021], [.99, .021],
    [1.284, .018], [1.437, .034]], cloth)
  lathe(gold, [[.001, .0002], [.082, .029], [.104, .031], [.143, .02], [.207, .018]])
  lathe(teal, [[.063, .03], [.084, .035], [.109, .029]])
  lathe(iris, [[1.298, .023], [1.408, .047], [1.457, .037]], cloth)
  for (const h of [.211, .72, .769, 1.011, 1.069, 1.271]) lathe(sun, [[h, .024], [h + .014, .024]])
  for (const s of side) {
    const spiral: Strand[] = []
    for (let j = 0; j <= 20; j++) {
      const a = tau * 2.5 * j / 20
      spiral.push([x + s * .017 * sin(a), .225 + .485 * j / 20, z + s * .017 * cos(a), .0036])
    }
    g.cord(mount, s > 0 ? gold : teal, spiral, metal, 20, 4)
    // Sweeping prongs start on the haft and curl beneath the turning dial.
    g.cord(mount, gold, [[x + s * .015, 1.284, z, .007], [x + s * .036, 1.409, z, .014],
      [x + s * .101, 1.511, z, .02], [x + s * .136, 1.53, z, .013],
      [x + s * .165, 1.58, z, .0001]], metal, g.low ? 5 : 10)
  }
  lathe(gold, [[1.392, .046], [1.434, .058], [1.48, .037], [1.513, .027], [1.552, .016]])
  lathe(ink, [[1.415, .058], [1.434, .061], [1.448, .054]], cloth)
  lathe(aqua, [[1.422, .059], [1.433, .062]], luminous)

  function orbit(bone: number, radius: number, width: number, paint: number, tilt: number) {
    const path: Strand[] = []
    const n = g.low ? 24 : 40
    for (let i = 0; i <= n; i++) {
      const a = tau * i / n
      path.push([x + sin(a) * radius, y + cos(a) * radius * cos(tilt), z + cos(a) * radius * sin(tilt), width])
    }
    g.cord(bone, paint, path, metal, n, g.low ? 4 : 6)
  }
  orbit(mount, .169, .011, gold, 0)
  orbit(mount, .133, .005, sun, 0)
  orbit(dial, .156, .0055, sun, 1.07)
  orbit(dial, .144, .003, aqua, -.81)
  for (let i = 0; i < 32; i++) {
    const a = i * tau / 32, s = sin(a), c = cos(a)
    if (i % 8 === 0) {
      const dx = x + s * .166, dy = y + c * .166
      g.star(mount, bronze, [dx, dy, z], i % 16 ? .063 : .041, i % 16 ? .041 : .069, .025)
      g.star(mount, sun, [dx, dy, z], i % 16 ? .059 : .037, i % 16 ? .038 : .064, .03)
      g.star(mount, navy, [dx, dy, z], .025, .026, .036, cloth, .7)
      g.star(mount, aqua, [dx, dy, z], .014, .016, .04, luminous, .7)
    } else {
      const end = i % 4 === 0 ? .21 : i % 2 === 0 ? .179 : .158
      g.cord(mount, sun, [[x + s * .133, y + c * .133, z, .004],
        [x + s * .157, y + c * .157, z, i % 4 === 0 ? .013 : .004],
        [x + s * end, y + c * end, z, .0001]], metal, 2, 4)
    }
  }
  // Separate faces (rather than shared perimeter normals) preserve the cut of the gem.
  for (let i = 0; i < 6; i++) {
    g.surface(crystal, (u, v) => {
      if (v === 1 || v === 0) return ice
      return (i + u) % 3 === 0 ? 0x154ec2 : i % 2 === 0 ? 0x1788db : 0x32e4cf
    }, gem, 1, 3, (u, v) => {
      const a = (i + u) * PI / 3
      const r = v === 0 || v === 1 ? 0 : .041
      return [x + r * sin(a), y + (v - .5) * (r ? .105 : .202), z + r * cos(a)]
    }, false)
  }
  return { mount, dial, crystal }
}
