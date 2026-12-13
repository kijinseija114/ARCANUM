import * as T from 'three'
import { houses, lanterns, stalls, trees } from './map'
import { dice, line, oval, paper, polygon, pool, tau, texture, wash } from './paint'
import type { Brush } from './paint'

const lanes = [
  [0, -28, 0, 28, 2.14], [-15, -8, 15, 8, 1.65], [-15, 8, 15, -8, 1.65],
  [-11, 8, 11, 8, 1.27], [-13, -7, -14, 8, 1.37], [13, -7, 14, 8, 1.37],
  [-11, 8, -11, 15, 1.22], [11, 8, 11, 15, 1.22], [-14, -7, -16, -17, 1.05], [14, -7, 16, -17, 1.05],
  [-13, -7, -1, -16, 1.03], [13, -7, 1, -16, 1.03], [-9, 13, 8, 12, 1.1],
  [-11, -1.5, 11, -1.5, 1.2], [-19, 2, -11, 2, .95], [8, 3, 19, 4, .9],
  [-18, -7, 18, -7, 1.15],
] as const
const yards = [[0, 0, 7.89], [0, -14, 2.87], [-13, -7, 2.84], [13, -7, 2.94], [-11, 8, 2.84], [11, 8, 2.84]]

// The same plan controls the grass cards and the stone border on the ground.
export function verge(x: number, z: number) {
  let near = 80
  for (const [a, b, r] of yards) near = Math.min(near, Math.hypot(x - a, z - b) - r)
  for (const [a, b, c, d, w] of lanes) {
    const u = c - a, v = d - b
    const k = T.MathUtils.clamp(((x - a) * u + (z - b) * v) / (u * u + v * v), 0, 1)
    near = Math.min(near, Math.hypot(x - a - k * u, z - b - k * v) - w)
  }
  return near
}

function roadTiles(ctx: Brush, rand: () => number) {
  const stone = paper(384)
  stone.fillStyle = '#484462'
  stone.fillRect(0, 0, 384, 384)
  const colors = ['#9393a8', '#8c88a4', '#918ba5', '#a29aac', '#aaa1b2', '#867f9b', '#968aa0', '#aa9ca8']
  for (let row = 0; row < 12; row++) {
    const y = row * 32
    for (let col = -1; col < 8; col++) {
      const x = col * 48 + row % 2 * 24
      const k = rand() * 5 + 3
      polygon(stone, colors[Math.floor(rand() * colors.length)], x + 2, y + 5, x + k, y + 1, x + 41, y + 2, x + 47, y + k,
        x + 46, y + 26, x + 42, y + 31, x + k, y + 30, x + 1, y + 27)
      line(stone, '#ffedce78', 1.9, x + 3, y + 20, x + 4, y + 6, x + k + 1, y + 2, x + 39, y + 3)
      line(stone, '#43395689', 2, x + 7, y + 29, x + 42, y + 30, x + 46, y + 26, x + 46, y + 10)
      if (rand() < .48) polygon(stone, '#60537a6b', x + 15, y + 32, x + 20, y + 25, x + 16, y + 20, x + 24, y + 24, x + 20, y + 30)
      for (let i = 0; i < 7; i++) {
        const u = x + 6 + rand() * 34, v = y + 4 + rand() * 24
        line(stone, i % 3 ? '#e9dded26' : '#42355e29', 1.5, u, v, u + 4 * rand() + 1, v + rand() * 3)
      }
    }
  }
  const tile = ctx.createPattern(stone.canvas, 'repeat')!
  tile.setTransform(new DOMMatrix().scale(.015))
  return tile
}

function pave(ctx: Brush, rand: () => number) {
  const tile = roadTiles(ctx, rand)
  ctx.lineCap = 'round'
  for (const [border, ink] of [[.22, '#3c32496b'], [.11, '#645d73'], [0, tile]] as const) {
    for (const [x, z, u, v, r] of lanes) {
      ctx.beginPath()
      ctx.moveTo(x, z)
      ctx.lineTo(u, v)
      ctx.strokeStyle = ink
      ctx.lineWidth = 2 * (r + border)
      ctx.stroke()
    }
    ctx.fillStyle = ink
    for (const [x, z, r] of yards) {
      ctx.beginPath()
      ctx.arc(x, z, r + border, 0, tau)
      ctx.fill()
    }
  }
  // Long hand-cut voussoirs wrap the square. Two bronze bands mark the
  // curb, leaving the middle clear for the player's circles.
  const colors = ['#85839f', '#928ba9', '#9790a7', '#a198ad', '#928fa8', '#88869e', '#a29aaa']
  ctx.lineCap = 'butt'
  oval(ctx, '#524c69', 0, 0, 7.94)
  for (let row = 0; row < 17; row++) {
    const r = .29 + row * .46, n = Math.round(tau * r / .784)
    const band = row === 16 || row === 13
    for (let k = 0; k < n; k++) {
      const a = tau * (k + row * .47) / n, b = a + tau / n
      const u = r - .215, v = r + .215, d = .014 / r, c = Math.cos, s = Math.sin
      const color = band ? (k % 4 ? '#726c89' : '#bab0aa') : colors[Math.floor(rand() * 7)]
      polygon(ctx, color,
        u * c(a + d * 2), u * s(a + d * 2), (u + .053) * c(a + d), (u + .053) * s(a + d),
        (v - .045) * c(a + d), (v - .045) * s(a + d), v * c(a + d * 3), v * s(a + d * 3),
        v * c(b - d * 3), v * s(b - d * 3), (v - .051) * c(b - d), (v - .051) * s(b - d),
        (u + .057) * c(b - d), (u + .057) * s(b - d), u * c(b - d * 3), u * s(b - d * 3))
      line(ctx, '#ffe2cb68', .026, u * c(a + d * 3), u * s(a + d * 3), u * c(b - d * 3), u * s(b - d * 3), (u + .06) * c(b - d), (u + .06) * s(b - d))
      line(ctx, '#4a415a55', .029, v * c(a + d * 3), v * s(a + d * 3), v * c(b - d * 3), v * s(b - d * 3))
      if (rand() < .34) {
        const angle = a + (b - a) * (.27 + .4 * rand())
        line(ctx, '#564d6e68', .021, u * c(angle), u * s(angle), r * c(angle - .084 / r), r * s(angle - .084 / r),
          r * c(angle - .029 / r), r * s(angle - .029 / r), (r + .086) * c(angle - .023 / r), (r + .086) * s(angle - .023 / r))
      }
    }
  }
  oval(ctx, '#a7a0ad', 0, 0, .41)
  for (const r of [6.06, 6.47, 7.44, 7.91]) {
    ctx.lineWidth = .04
    ctx.strokeStyle = '#d5ad83'
    ctx.beginPath()
    ctx.arc(0, 0, r, 0, tau)
    ctx.stroke()
  }
  for (let i = 0; i < 24; i++) {
    ctx.rotate(tau / 24)
    polygon(ctx, '#d49765', -.3, 7.67, 0, 7.51, .3, 7.67, 0, 7.84)
    polygon(ctx, '#655473', -.17, 7.67, 0, 7.59, .17, 7.67, 0, 7.75)
  }
}

function gardens(ctx: Brush, rand: () => number) {
  ctx.fillStyle = wash(ctx, -26, 26, '#475671', '#48706e', '#39696d', '#344a61')
  ctx.fillRect(-28, -28, 56, 56)
  for (let i = 0; i < 840; i++) {
    const x = rand() * 54 - 27, z = rand() * 54 - 27
    pool(ctx, x, z, rand() * 4 + 1, rand() * 2 + 1, i % 2 ? '#85ac6a' : '#24244a', .47)
  }
  for (let i = 0; i < 13900; i++) {
    const x = rand() * 54 - 27, z = rand() * 54 - 27
    oval(ctx, i % 3 ? '#b3c97938' : '#30495568', x, z, rand() * .19 + .036, rand() * .052 + .015, rand() * tau)
  }
}

function lighting(ctx: Brush, rand: () => number) {
  // Late evening ambient colour, before the warm light of the shops.
  ctx.fillStyle = '#26275339'
  ctx.fillRect(-27, -27, 54, 54)
  for (let i = 0; i < 17; i++) {
    pool(ctx, rand() * 34 - 17, rand() * 30 - 15, 5.2, 4.8, '#232652', .23)
  }
  for (const b of [...houses, ...stalls]) {
    const { x, z, yaw, halfX: w, halfZ: d, height: h } = b
    ctx.save()
    ctx.translate(x, z)
    pool(ctx, h * .31, h * .26, w * 1.9 + h * .31, d * 1.9 + h * .26, '#171835', .86)
    ctx.rotate(-yaw)
    pool(ctx, 0, 0, 2.2 * w, d * 2.5, '#271732', .93)
    pool(ctx, 0, d + .51, 1.4 * w, 2.51, '#ff984e', .44)
    for (const s of [-1, 1]) {
      pool(ctx, s * (w - .27), d + .44, 1.42, 1.88, '#ffad55', .55)
      pool(ctx, s * (w + .16), 0, 1.19, d, '#ff9f46', .26)
      pool(ctx, s * w, d, .94, .81, '#181537', .92)
      pool(ctx, s * w, -d, 1.15, 1.02, '#181537', .84)
      pool(ctx, 0, d * s, w * 1.21, .47, '#211431', .87)
      pool(ctx, s * w, 0, .59, d * 1.27, '#211431', .8)
    }
    ctx.restore()
  }
  for (const [x, z, h] of trees) {
    pool(ctx, x, z, h * .26, h * .21, '#241938', .85)
    pool(ctx, x + h * .49, z + h * .43, h * .74, h * .62, '#25274d', .68)
    for (let i = 0; i < 35; i++) {
      pool(ctx, x + rand() * h, z + rand() * h * .86, rand() * .93 + .22, rand() * .76 + .27, '#303255', .34)
    }
    for (let i = 0; i < 268; i++) {
      const a = rand() * tau, r = rand() * 6.76
      oval(ctx, i % 3 ? '#f8a5bcba' : '#ffe0d2ba', x + r * Math.cos(a), z + r * Math.sin(a), .026 + rand() * .035, .026, rand() * tau)
    }
  }
  for (const [x, z] of lanterns) {
    const d = Math.hypot(x, z), a = x - .59 * x / d, b = z - .59 * z / d
    pool(ctx, a, b, 3.6, 3.6, '#ff8946', .34)
    pool(ctx, a, b, 1.77, 1.77, '#ffc577', .62)
    pool(ctx, x, z, .55, .55, '#382641', .86)
  }
  pool(ctx, -1.63, -3.32, 6.1, 11, '#ffac7d', .24)
  pool(ctx, 3.87, 4.51, 9, 8, '#403f94', .32)
  pool(ctx, -7.2, 7.1, 9, 8, '#332451', .23)
  for (let i = 0; i < 320; i++) {
    const a = rand() * tau, r = rand() * 2.8 + 5.34
    oval(ctx, i % 4 ? '#e69cab9a' : '#ffe8d2c2', Math.cos(a) * r, Math.sin(a) * r, .022 + rand() * .033, .022, rand() * tau)
  }
}

export function addGround(parent: T.Group, low: boolean) {
  const size = low ? 2048 : 3072, ctx = paper(size), rand = dice(754)
  ctx.translate(size / 2, size / 2)
  ctx.scale(size / 54, size / 54)
  gardens(ctx, rand)
  pave(ctx, rand)
  for (let i = 0; i < 20500; i++) {
    const x = rand() * 44 - 22, z = rand() * 44 - 22
    ctx.fillStyle = i % 2 ? '#fff7d226' : '#4b3d6426'
    ctx.fillRect(x, z, rand() * .112 + .014, rand() * .07 + .014)
  }
  lighting(ctx, rand)
  const map = texture(ctx)
  map.anisotropy = low ? 1 : 4
  const mesh = new T.Mesh(new T.PlaneGeometry(54, 54), new T.MeshBasicMaterial({ map }))
  mesh.rotation.x = -Math.PI / 2
  parent.add(mesh)
  const apron = new T.Mesh(new T.PlaneGeometry(188, 188), new T.MeshBasicMaterial({ color: 0x374863 }))
  apron.rotation.x = -Math.PI / 2
  apron.position.y = -.12
  parent.add(apron)
  // The orchard supplies its final clump positions before the first GPU
  // upload, so their contact shadows cost no extra transparent geometry.
  return (x: number, z: number, r: number) => pool(ctx, x, z, r, r * .71, '#151332', .66)
}
