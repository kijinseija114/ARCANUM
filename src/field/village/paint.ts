import * as T from 'three'

export type Brush = CanvasRenderingContext2D
export const tau = Math.PI * 2

export function dice(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

export function paper(width: number, height = width) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  // These canvases are baked once, then read back to texture memory.
  // Keeping the paint pass on the CPU avoids a queue of tens of thousands
  // of tiny GPU submissions when WebGL is provided by SwiftShader.
  return canvas.getContext('2d', { willReadFrequently: true })!
}

export function texture(ctx: Brush) {
  const map = new T.CanvasTexture(ctx.canvas)
  map.colorSpace = T.SRGBColorSpace
  // These atlases never change after the first upload. Free the large
  // backing stores immediately, even when the user keeps revisiting the
  // workshop. A lost context rebuilds the scene with fresh atlases.
  function release() {
    map.onUpdate = null
    map.removeEventListener('dispose', release)
    ctx.canvas.width = ctx.canvas.height = 1
  }
  map.onUpdate = release
  map.addEventListener('dispose', release)
  return map
}

export function wash(ctx: Brush, top: number, bottom: number, ...inks: string[]) {
  const grad = ctx.createLinearGradient(0, top, 0, bottom)
  inks.forEach((ink, i) => grad.addColorStop(i / (inks.length - 1), ink))
  return grad
}

export function oval(ctx: Brush, ink: string | CanvasGradient, x: number, y: number,
  rx: number, ry = rx, angle = 0) {
  ctx.fillStyle = ink
  ctx.beginPath()
  ctx.ellipse(x, y, rx, ry, angle, 0, tau)
  ctx.fill()
}

export function pool(ctx: Brush, x: number, y: number, rx: number, ry: number,
  color: string, opacity: number) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(rx, ry)
  const fade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
  fade.addColorStop(0, color)
  fade.addColorStop(1, color + '00')
  ctx.globalAlpha *= opacity
  ctx.fillStyle = fade
  ctx.fillRect(-1, -1, 2, 2)
  ctx.restore()
}

export function polygon(ctx: Brush, ink: string | CanvasGradient, ...xy: number[]) {
  ctx.fillStyle = ink
  ctx.beginPath()
  for (let i = 0; i < xy.length; i += 2) ctx.lineTo(xy[i], xy[i + 1])
  ctx.closePath()
  ctx.fill()
}

export function line(ctx: Brush, ink: string | CanvasGradient, width: number, ...xy: number[]) {
  ctx.strokeStyle = ink
  ctx.lineWidth = width
  ctx.beginPath()
  for (let i = 0; i < xy.length; i += 2) ctx.lineTo(xy[i], xy[i + 1])
  ctx.stroke()
}

export function sparkle(ctx: Brush, ink: string, x: number, y: number, r: number) {
  polygon(ctx, ink, x, y - r, x + .15 * r, y - .17 * r, x + .75 * r, y,
    x + .15 * r, y + .17 * r, x, y + r, x - .15 * r, y + .17 * r, x - .75 * r, y, x - .15 * r, y - .17 * r)
}
