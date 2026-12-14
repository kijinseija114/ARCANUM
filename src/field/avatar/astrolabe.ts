import { type Atelier, type Section, type Strand, aqua, bronze, cloth, cos, gem, gold, ice,
  ink, iris, luminous, metal, navy, PI, side, silk, sin, sun, tau, teal } from './atelier'

export function astrolabe(g: Atelier, wrist: number) {
  const x = .166, z = -.08, y = 1.703
  const mount = g.joint(wrist, x, y, z)
  const dial = g.joint(mount, x, y, z)
  const crystal = g.joint(mount, x, y, z)
  function lathe(colour: number, shape: Section[], finish = metal) {
    g.loft(mount, colour, shape.map(([h, r]) => [h, r, r, x, z]), finish, g.low ? 8 : 12)
  }
  g.piece('shaft', 'ash', () => {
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
      g.cord(mount, gold, [[x + s * .015, 1.284, z, .007], [x + s * .036, 1.409, z, .014],
        [x + s * .101, 1.511, z, .02], [x + s * .136, 1.53, z, .013],
        [x + s * .165, 1.58, z, .0001]], metal, g.low ? 5 : 10)
    }
  })
  g.piece('shaft', 'reed', () => {
    lathe(0x85e4c2, [[.04, .013], [.18, .021], [.789, .017], [.98, .018], [1.36, .023], [1.445, .032]], cloth)
    lathe(sun, [[.008, 0], [.071, .022], [.175, .023]])
    lathe(teal, [[.763, .021], [.989, .022]], cloth)
    for (const h of [.164, .361, .557, .756, .983, 1.17, 1.36]) {
      lathe(teal, [[h - .02, .021], [h, .029], [h + .026, .021]])
      lathe(sun, [[h, .03], [h + .012, .028]])
    }
    // A small fan of reed blades curls around the ferrule.
    for (const s of side) {
      g.cord(mount, teal, [[x, 1.183, z, .01], [x + s * .045, 1.34, z, .019],
        [x + s * .069, 1.44, z, .026], [x + s * .105, 1.542, z, .0001]], cloth, 7)
      g.cord(mount, ice, [[x, 1.23, z, .004], [x + s * .041, 1.38, z + .022, .006],
        [x + s * .104, 1.538, z, .0001]], metal, 5, 4)
    }
  })
  g.piece('shaft', 'oak', () => {
    lathe(0x78402e, [[.029, .016], [.112, .036], [.31, .026], [.7, .029], [.805, .022],
      [.983, .022], [1.037, .031], [1.309, .042], [1.422, .037]], cloth)
    lathe(bronze, [[.004, 0], [.056, .036], [.138, .042], [.2, .032]])
    lathe(0x392034, [[.717, .032], [.816, .023], [.992, .023], [1.042, .033]], cloth)
    for (const h of [.089, .137, .7, 1.026]) lathe(gold, [[h, .042], [h + .027, .04]])
    for (const s of side) {
      g.cord(mount, gold, [[x, .159, z + s * .039, .006], [x + s * .028, .39, z, .008],
        [x, .705, z - s * .028, .003]], metal, 7, 4)
      g.cord(mount, 0xa45b34, [[x, 1.08, z, .014], [x + s * .073, 1.318, z, .026],
        [x + s * .058, 1.423, z, .024], [x, 1.467, z, .012]], cloth, 8)
      g.cord(mount, gold, [[x + s * .069, 1.32, z, .019], [x + s * .087, 1.384, z, .017],
        [x + s * .136, 1.441, z, .0001]], metal, 5)
    }
  })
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
  g.piece('focus', 'star', () => {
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
  })
  g.piece('focus', 'crescent', () => {
    // A fixed silver crescent cradles the stone. Its satellite travels on
    // an oblique orbit so the crescent stays readable through the cast.
    const n = g.low ? 18 : 32
    g.surface(mount, u => cos(tau * u) > .5 ? gold : silk, metal, 8, n, (u, v) => {
      const a = (v - .5) * 4.39, width = sin(v * PI)
      const radius = .183 + width * (.052 * cos(u * tau) - .026)
      return [x - cos(a) * radius, y + sin(a) * radius, z + sin(u * tau) * width * .031]
    })
    orbit(dial, .127, .004, ice, .87)
    g.star(dial, sun, [x + .128, y, z], .031, .051, .016)
    g.star(mount, gold, [x - .162, y, z], .052, .084, .042)
    g.star(mount, aqua, [x - .162, y, z], .025, .047, .052, luminous, .57)
    for (const s of side) g.star(mount, ice, [x + .105, y + s * .149, z], .014, .023, .011, gem)
  })
  g.piece('focus', 'sun', () => {
    orbit(mount, .148, .017, bronze, 0)
    orbit(mount, .134, .012, sun, 0)
    orbit(dial, .164, .008, gold, 0)
    for (let i = 0; i < 16; i++) {
      const a = i * tau / 16, s = sin(a), c = cos(a)
      const h = i % 2 ? .212 : .264
      g.cord(dial, i % 2 ? gold : sun, [[x + s * .143, y + c * .143, z, .009],
        [x + s * .178, y + c * .178, z, .027], [x + s * h, y + c * h, z, 0]], metal, 2, 4)
      g.oval(dial, 0xff8726, [x + s * .168, y + c * .168, z], .011, .011, .031, luminous, 6)
    }
  })

  // Separate faces (rather than shared perimeter normals) preserve the cut of the gem.
  function stone(tip: number, dark: number, mid: number, bright: number, w: number, h: number) {
    for (let i = 0; i < 6; i++) {
      g.surface(crystal, (u, v) => {
        if (v === 1 || v === 0) return tip
        return (i + u) % 3 === 0 ? dark : i % 2 === 0 ? mid : bright
      }, gem, 1, 3, (u, v) => {
        const a = (i + u) * PI / 3
        const r = v === 0 || v === 1 ? 0 : w
        return [x + r * sin(a), y + (v - .5) * (r ? .105 : h), z + r * cos(a)]
      }, false)
    }
  }
  g.piece('core', 'quartz', () => stone(ice, 0x154ec2, 0x1788db, 0x32e4cf, .041, .202))
  g.piece('core', 'amber', () => stone(sun, 0xb13211, 0xff7122, 0xffc353, .061, .167))
  g.piece('core', 'sapphire', () => stone(0xa4cfff, 0x26159a, 0x2530ef, 0x4487ff, .05, .228))
  return { mount, dial, crystal }
}
