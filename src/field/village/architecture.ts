import type { Patch } from './geometry'
import { dice, line, oval, paper, polygon, pool, sparkle, texture, wash } from './paint'
import type { Brush } from './paint'

const timber = '#493041', rim = '#b47156', amber = '#ffe0a1'

// All the windows, latticework, roof slates and textiles live in one atlas.
// The tiny inset keeps the light in the windows from bleeding into the eaves.
function swatch(x: number, y: number, w = 512, h = 256): Patch {
  return [x + 4, y + 4, w - 8, h - 8]
}
export const wall = (i: number) => swatch(i % 4 * 512, i >= 4 ? 256 : 0)
export const gable = swatch(0, 512)
export const awning = swatch(0, 768)
export const slate = swatch(512, 512, 512, 512)
export const plank = swatch(1024, 512, 256)
export const stone = swatch(1280, 512, 256)
export const banner = swatch(1536, 512, 128)
export const lantern = swatch(1664, 512, 128)
export const sign = swatch(1792, 512, 256)
export const stall = swatch(1024, 768)
export const loft = swatch(1536, 768, 448)

function crest(ctx: Brush, x: number, y: number, size: number, ink: string) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(size, size)
  for (let i = 0; i < 4; i++) {
    line(ctx, ink, .061, -.51, -.51, 0, -.81, .51, -.51)
    oval(ctx, ink, 0, -.95, .052)
    ctx.rotate(Math.PI / 2)
  }
  sparkle(ctx, ink, 0, 0, .74)
  ctx.restore()
}

function printFacade(ctx: Brush, style: number) {
  const rand = dice(style * 1988 + 33)
  const upper = style >= 4
  const drape = ['#9c3d52', '#255d72', '#703a58', '#313855'][style % 4]
  function beam(x: number, y: number, w: number, h: number) {
    ctx.fillStyle = '#48263846'
    ctx.fillRect(x - 2, y + 3, w + 6, h + 5)
    ctx.fillStyle = timber
    ctx.fillRect(x, y, w, h)
    ctx.fillStyle = rim
    ctx.fillRect(x + 1, y + 1, w - 2, 1.6)
    ctx.fillRect(x + 1, y + 2, 1.6, h - 2)
    ctx.fillStyle = '#8f595355'
    ctx.fillRect(x + 3, y + 3, w - 5, h - 6)
  }
  function shoji(x: number, w: number, lit: boolean) {
    const y = upper ? 54 : 49, h = upper ? 123 : 112
    beam(x - 7, y - 7, w + 14, h + 14)
    if (lit) pool(ctx, x + w / 2, y + h / 2, w, 136, '#fa8c3d', .63)
    ctx.fillStyle = lit
      ? wash(ctx, y, y + h, '#ef8444', '#fff7b8', '#ffdb7b', '#ec8142')
      : wash(ctx, y, y + h, '#393453', '#92748c', '#493550')
    ctx.fillRect(x, y, w, h)
    const count = Math.round(w / 27)
    for (let i = 1; i < count; i++) {
      const u = x + w * i / count
      line(ctx, i % 2 ? '#a4573b' : '#662f29', i % 2 ? 2 : 4, u, y, u, y + h)
      if (lit && rand() < .5) oval(ctx, '#fffdd122', u - 11, y + 56, 9, 47)
    }
    for (const f of [.19, .38, .75, .82]) line(ctx, '#86422f', 2, x, y + f * h, x + w, y + f * h)
    if (lit) {
      for (let k = 0; k < count * 2; k++) {
        const u = x + rand() * (w - 10), v = y + h
        const height = rand() * 19 + 7
        ctx.fillStyle = '#ab4e2a55'
        ctx.fillRect(u, v - height, 10, height)
      }
    }
    beam(x - 12, y + h + 5, w + 24, 8)
  }
  function door(x: number) {
    beam(x - 5, 36, 116, 220)
    ctx.fillStyle = wash(ctx, 40, 242, '#362034', '#905049', '#412735')
    ctx.fillRect(x, 46, 106, 204)
    shoji(x + 9, 87, true)
    beam(x + 49, 41, 8, 206)
    for (const k of [6, 57]) beam(x + k, 176, 44, 55)
    oval(ctx, amber, x + 42, 172, 3)
    oval(ctx, amber, x + 62, 172, 3)
  }
  ctx.fillStyle = wash(ctx, 0, 233, '#49314a', upper ? '#e6b093' : '#a46965', upper ? '#ffddb3' : '#c4816c', '#814950')
  ctx.fillRect(0, 0, 512, 256)
  for (let i = 0; i < 480; i++) {
    ctx.fillStyle = i % 2 ? '#ffd7a417' : '#4c233314'
    ctx.fillRect(rand() * 512, rand() * 256, rand() * 16, rand() * 4)
  }
  const base = upper ? 197 : 182
  for (let i = 0; i < 512; i += 23) beam(i, base, 23, 256 - base)
  beam(0, base - 5, 512, 9)
  beam(0, 9, 512, 15)
  beam(0, 240, 512, 16)
  if (upper) {
    if (style === 4 || style === 7) {
      for (const i of [0, 1]) {
        const x = i * 236
        line(ctx, timber, 12, 22 + x, 23, 93 + x, 94)
        line(ctx, timber, 12, 256 + x, 23, 178 + x, 94)
        shoji(x + 74, 128, style === 4 || i === 0)
      }
    } else {
      for (let i = 0; i < 3; i++) shoji(43 + i * 157, 112, i !== style - 5)
    }
    for (const x of [26, 478]) beam(x, 0, 9, 210)
  } else {
    if (style === 0) { door(56); shoji(231, 231, true) }
    if (style === 1) { door(203); shoji(37, 121, true); shoji(356, 122, true) }
    if (style === 2) { shoji(39, 241, true); door(344) }
    if (style === 3) { shoji(67, 126, false); shoji(311, 131, true) }
    if (style !== 3) {
      const start = [34, 184, 325][style]
      for (let j = 0; j < 4; j++) {
        const u = start + j * 37
        const y = 76 + rand() * 6
        polygon(ctx, drape, u, 23, u + 36, 23, u + 35, y, u, y + 2)
        line(ctx, amber, 2, u, y - 6, u + 35, y - 7)
        crest(ctx, u + 18, 51, 12, amber)
      }
    }
  }
  for (const k of [0, 249, 496]) {
    if (!upper && style !== 3 && k === 249) continue
    beam(k, 0, 16, 256)
    ctx.fillStyle = '#211f35'
    ctx.fillRect(k, 209, 16, 32)
    oval(ctx, rim, k + 8, 214, 3)
  }
  ctx.fillStyle = wash(ctx, 0, 60, '#211932bb', '#251a2c00')
  ctx.fillRect(0, 0, 512, 62)
}

export function buildingAtlas() {
  const ctx = paper(2048, 1024), rand = dice(93)
  ctx.fillStyle = '#412c42'
  ctx.fillRect(0, 0, 2048, 1024)
  function block([x, y, w, h]: Patch, draw: () => void) {
    ctx.save()
    ctx.translate(x - 4, y - 4)
    ctx.beginPath()
    ctx.rect(0, 0, w + 8, h + 8)
    ctx.clip()
    draw()
    ctx.restore()
  }
  for (let i = 0; i < 8; i++) block(wall(i), () => printFacade(ctx, i))
  block(gable, () => {
    ctx.fillStyle = wash(ctx, 0, 256, '#3e2e47', '#b88170', '#694052')
    ctx.fillRect(0, 0, 512, 256)
    for (let x = 0; x < 512; x += 18) line(ctx, timber, 3, x, 0, x, 256)
    for (const x of [0, 512, 129, 383]) line(ctx, timber, 17, x, 256, 256, 29)
    line(ctx, timber, 21, 0, 116, 512, 116)
    line(ctx, timber, 16, 0, 236, 512, 236)
    pool(ctx, 256, 165, 136, 120, '#ff8051', .91)
    oval(ctx, timber, 256, 165, 59)
    oval(ctx, '#ffbc6e', 256, 165, 49)
    oval(ctx, '#fff9c8', 256, 165, 36)
    crest(ctx, 256, 165, 56, timber)
  })
  block(loft, () => {
    ctx.fillStyle = wash(ctx, 16, 256, '#28223f', '#91667a', '#c69788')
    ctx.fillRect(0, 0, 448, 256)
    for (let x = 0; x < 449; x += 56)line(ctx, timber, 13, x, 0, x, 256)
    line(ctx, timber, 24, 0, 222, 448, 222)
    line(ctx, timber, 12, 0, 89, 448, 89)
    pool(ctx, 224, 164, 136, 122, '#feb458', .68)
    for (const x of [170, 224, 278]) {
      ctx.fillStyle = wash(ctx, 84, 205, '#ff9553', '#fff8b5', '#ffc46e')
      ctx.fillRect(x - 19, x === 224 ? 57 : 117, 38, x === 224 ? 144 : 84)
      line(ctx, '#9b532d', 3, x, 100, x, 201)
      for (let y = 134; y < 199; y += 21)line(ctx, '#9b532d', 3, x - 19, y, x + 19, y)
    }
  })
  block(slate, () => {
    for (let j = -1; j < 12; j++) {
      const y = j * 45
      ctx.fillStyle = wash(ctx, y, y + 45, '#514764', '#c4cadd', '#9ba1c3', '#676798')
      ctx.fillRect(0, y, 512, 45)
      for (let i = -1; i < 16; i++) {
        const x = i * 34 + 2
        ctx.fillStyle = rand() < .5 ? '#191a4a24' : '#ffffff18'
        ctx.fillRect(x, y, 34, 43)
        line(ctx, '#3b305a', 3, x + 1, y, x + 1, y + 44, x + 18, y + 41, x + 34, y + 44)
        line(ctx, '#e5edff99', 3, x + 6, y + 3, x + 6, y + 37)
        line(ctx, '#f5eeff99', 1.6, x + 7, y + 41, x + 17, y + 38, x + 30, y + 40)
      }
    }
  })
  block(plank, () => {
    for (let y = 0; y < 256; y += 32) {
      ctx.fillStyle = wash(ctx, y, y + 32, '#f5e2bc', '#b89080', '#c09785', '#6d536c')
      ctx.fillRect(0, y, 256, 32)
      for (let k = 0; k < 24; k++) {
        const x = rand() * 256, v = y + rand() * 32
        line(ctx, '#66416166', 1, x, v, x + rand() * 77, v + rand() * 3)
      }
    }
  })
  block(stone, () => {
    for (let y = 0; y < 256; y += 42) {
      const shift = y % 84 === 0 ? 0 : -50
      for (let x = shift; x < 256; x += 86) {
        const l = x + 3
        polygon(ctx, rand() > .5 ? '#98899e' : '#80778e', l, y + 8, l + 7, y + 2, l + 74, y + 4, l + 82, y + 9, l + 79, y + 39, l + 3, y + 40)
        line(ctx, '#c7b9bc', 3, l + 1, y + 11, l + 9, y + 5, l + 73, y + 6)
      }
    }
  })
  block(banner, () => {
    ctx.fillStyle = wash(ctx, 0, 256, '#56374b', '#c54557', '#a0384d', '#522849')
    ctx.fillRect(0, 0, 128, 256)
    for (const x of [10, 117]) line(ctx, amber, 3, x, 0, x, 256)
    crest(ctx, 64, 91, 44, amber)
    for (const y of [149, 165, 181]) sparkle(ctx, amber, 64, y, 8)
    line(ctx, amber, 4, 0, 201, 64, 229, 128, 201)
  })
  block(lantern, () => {
    ctx.fillStyle = wash(ctx, 0, 256, '#aa3031', '#ff9940', '#fff9a0', '#ffb546', '#c0352c')
    ctx.fillRect(0, 0, 128, 256)
    for (let y = 0; y < 256; y += 21) line(ctx, '#872f2a80', 2, 0, y, 128, y)
    crest(ctx, 64, 127, 46, '#a4352e')
  })
  block(sign, () => {
    ctx.fillStyle = wash(ctx, 0, 256, '#563249', '#20344a', '#37213b')
    ctx.fillRect(0, 0, 256, 256)
    ctx.strokeStyle = amber
    ctx.lineWidth = 5
    ctx.strokeRect(18, 18, 220, 220)
    crest(ctx, 128, 128, 91, amber)
    for (const u of [35, 221]) for (const v of [35, 221]) sparkle(ctx, amber, u, v, 10)
  })
  block(awning, () => {
    for (let i = 0; i < 12; i++) {
      const x = i * 43
      ctx.fillStyle = i % 2 ? '#ffefd3' : '#dd5265'
      ctx.fillRect(x, 0, 43, 256)
      line(ctx, '#59284366', 4, x, 0, x, 256)
      line(ctx, '#ffffed70', 3, x + 4, 0, x + 4, 256)
    }
    line(ctx, '#f4ab67', 9, 0, 231, 512, 231)
  })
  block(stall, () => {
    ctx.fillStyle = wash(ctx, 0, 256, '#281e33', '#754141', '#362134')
    ctx.fillRect(0, 0, 512, 256)
    for (let row = 0; row < 2; row++) {
      const y = 127 + row * 117
      for (let i = 0; i < 18; i++) {
        const x = i * 28 + 13, size = 9 + rand() * 8
        const color = ['#d9544e', '#ffb657', '#4cabb8', '#a69adb'][Math.floor(rand() * 4)]
        ctx.fillStyle = color
        ctx.fillRect(x - 6, y - size * 3.5, 12, size * 2)
        oval(ctx, color, x, y - size * 1.5, size, size * 1.6)
        oval(ctx, '#fffbaf99', x - size * .4, y - size * 1.8, 2, 6)
        line(ctx, amber, 5, x - 7, y - size * 3.4, x + 7, y - size * 3.4)
      }
      line(ctx, rim, 17, 0, y, 512, y)
      line(ctx, amber, 3, 0, y - 8, 512, y - 8)
    }
  })
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(1992, 972, 56, 52)
  return texture(ctx)
}
