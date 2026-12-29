import * as T from 'three'
import type { SceneBody, Vec3, WorldFrame } from '../contracts'
import type { Landmark } from './journey'
import { contour } from './regions/contour'
import { flat, type Height } from './regions/height'
import { lanternGlass } from './lantern'
import { freightCrate, millFloat, veinedStone, woodLoad } from './cargo'
import { parcelBody } from './millRun'
import { halfHeight, villageSurface } from '../rendering/surface'

export interface Preview {
  point: Vec3
  radius: number
  tint: string
  error?: string
}

function ornament(type: 'site' | 'preview' | 'lock' | 'guide' | 'shine') {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 512
  const c = canvas.getContext('2d')!
  c.translate(256, 256)
  c.strokeStyle = c.fillStyle = '#fff'
  c.lineJoin = c.lineCap = 'round'
  const turn = Math.PI * 2
  const arc = (radius: number, width: number, start = 0, end = turn) => {
    c.beginPath()
    c.arc(0, 0, radius, start, end)
    c.lineWidth = width
    c.stroke()
  }
  const diamond = (x: number, y: number, w: number, h: number, line = 0) => {
    c.beginPath()
    c.moveTo(x - w, y)
    c.lineTo(x, y - h)
    c.lineTo(x + w, y)
    c.lineTo(x, y + h)
    c.closePath()
    if (line) { c.lineWidth = line; c.stroke() } else c.fill()
  }
  if (type === 'shine' || type === 'site' || type === 'preview') {
    const fill = c.createRadialGradient(0, 0, 0, 0, 0, 240)
    const glow = type === 'shine'
    fill.addColorStop(0, glow ? '#fff' : '#fff6')
    fill.addColorStop(.42, glow ? '#fff4' : '#fff1')
    fill.addColorStop(.85, glow ? '#fff0' : '#fff4')
    fill.addColorStop(1, '#fff0')
    c.fillStyle = fill
    c.fillRect(-255, -255, 510, 510)
    c.fillStyle = '#fff'
  }
  if (type === 'site' || type === 'preview') {
    arc(225, 4)
    arc(195, 2)
    for (let i = 0; i < 12; i++) {
      c.rotate(turn / 12)
      arc(214, 5, .04, turn / 12 - .04)
      diamond(0, 215, 6, 17)
      if (type === 'site') {
        c.beginPath()
        c.moveTo(0, 186)
        c.bezierCurveTo(-53, 130, 1, 45, 0, 34)
        c.bezierCurveTo(1, 45, 53, 130, 0, 186)
        c.lineWidth = 3.2
        c.stroke()
      } else arc(158, 3, .12, .38)
    }
    diamond(0, 0, 23, 55)
    diamond(0, 0, 55, 23)
  } else if (type === 'lock') {
    for (let i = 0; i < 4; i++) {
      c.rotate(turn / 4)
      arc(185, 8, -.32, .32)
      diamond(204, 0, 30, 11)
    }
  } else if (type === 'guide') {
    c.shadowColor = '#2f214a'
    c.shadowBlur = 36
    diamond(0, -30, 132, 163, 23)
    diamond(0, -30, 48, 89)
    diamond(0, -30, 76, 29)
    c.beginPath()
    c.moveTo(-84, 154)
    c.lineTo(0, 221)
    c.lineTo(84, 154)
    c.lineWidth = 20
    c.stroke()
  }
  const t = new T.CanvasTexture(canvas)
  t.anisotropy = 4
  return t
}

// One lathed mesh for the inlaid rim, ankle and raised cradle of each lamp.
function standMesh() {
  const rows = [
    [.01, 0, 0x453256], [.45, .006, 0x63577d], [.45, .08, 0x392c61], [.43, .11, 0xffc76c],
    [.37, .15, 0xffdf8b], [.3, .19, 0x393061], [.17, .31, 0x6b547a], [.12, .48, 0x392c61],
    [.135, .54, 0xffd680], [.24, .62, 0xd18543], [.32, .73, 0xffe39b], [.33, .77, 0x533a68],
    [.25, .815, 0xffdb89], [.05, .83, 0xffefc2],
  ]
  const g = new T.LatheGeometry(rows.map(([x, y]) => new T.Vector2(x, y)), 8)
  const colors: number[] = []
  for (let i = 0; i < g.getAttribute('position').count; i++) {
    new T.Color(rows[i % rows.length][2]).toArray(colors, colors.length)
  }
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  return g
}

function gemstone() {
  const rows = [[.001, -.51], [.24, -.14], [.31, .12], [.001, .51]]
  const g = new T.LatheGeometry(rows.map(([x, y]) => new T.Vector2(x, y)), 6).toNonIndexed()
  const rgb: number[] = []
  const position = g.getAttribute('position')
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i)
    const factor = [.6, 1, .72, .88, .41, .66, .84, .46, .9, .7, .82, .42][Math.floor(i / 3) % 12]
    const f = (.84 + y * .58) * factor
    rgb.push(f * (.82 + y * .57), f, f * (1.06 - y * .38))
  }
  g.setAttribute('color', new T.Float32BufferAttribute(rgb, 3))
  return g
}

export function createRelics(scene: T.Scene) {
  const root = new T.Group()
  scene.add(root)
  const site = ornament('site'), ghost = ornament('preview'), lock = ornament('lock')
  const guide = ornament('guide'), shine = ornament('shine')
  const plane = new T.PlaneGeometry(2, 2)
  const stand = standMesh(), jewel = gemstone(), glass=lanternGlass()
  const halo = new T.TorusGeometry(.54, .015, 5, 40)
  const cube = freightCrate(), stone = veinedStone()
  const block = new T.BoxGeometry()
  block.setAttribute('color', new T.Float32BufferAttribute(
    new Float32Array(block.getAttribute('position').count * 3).fill(1), 3))
  const pedestal = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })
  const brass = new T.MeshBasicMaterial({ color: 0xffd78f })
  const materials = new Set<T.Material>([pedestal, brass])
  const packing={logs:woodLoad('logs',pedestal),slats:woodLoad('slats',pedestal),straw:woodLoad('straw',pedestal),float:millFloat(pedestal)}
  function disc(map: T.Texture, radius: number, additive = true) {
    const mat = new T.MeshBasicMaterial({
      map, transparent: true, depthWrite: false, side: T.DoubleSide,
      blending: additive ? T.AdditiveBlending : T.NormalBlending,
    })
    materials.add(mat)
    const disc = new T.Mesh(plane, mat)
    disc.scale.setScalar(radius)
    disc.rotation.x = -Math.PI / 2
    root.add(disc)
    return disc
  }
  function sprite(map: T.Texture, size: number, additive = false) {
    const mat = new T.SpriteMaterial({ map, transparent: true, depthWrite: false,
      blending: additive ? T.AdditiveBlending : T.NormalBlending })
    materials.add(mat)
    const marker = new T.Sprite(mat)
    marker.scale.setScalar(size)
    root.add(marker)
    return marker
  }
  const prediction = disc(ghost, 1)
  const landscape = new T.PlaneGeometry(2, 2, 30, 30)
  let previous: { point: Vec3; radius: number; height: Height } | undefined
  const cursor = sprite(lock, 2.08)
  const pool = Array.from({ length: 3 }, () => {
    const standBody = new T.Mesh(stand, pedestal)
    const mat = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })
    materials.add(mat)
    const gem = new T.Mesh(jewel, mat)
    const ring = new T.Mesh(halo, brass)
    root.add(standBody, gem, ring)
    const glow = sprite(shine, 2.8, true)
    const spot = disc(shine, 1.3)
    return { standBody, gem, ring, glow, spot, surface: villageSurface(mat) }
  })
  function prop() {
    const mat = new T.MeshStandardMaterial({ roughness: .65, flatShading: true, vertexColors: true })
    materials.add(mat)
    const body = new T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>(cube, mat)
    root.add(body)
    const shadow = disc(shine, .95, false)
    shadow.material.color.setHex(0x2b2254)
    shadow.material.opacity = .85
    return { body, shadow, surface: villageSurface(mat) }
  }
  const props = Array.from({ length: 4 }, prop)
  const marks = Array.from({ length: 5 }, () => ({
    ground: disc(site, 1.85), marker: sprite(guide, .55), arch: disc(ghost, 2.3),
  }))
  function lantern(b: SceneBody, i: number, done: boolean, time: number,height: Height) {
    const { standBody, gem, ring, glow, spot } = pool[i]
    const { x, y, z } = b.position
    if(b.role==='focus' && b.shape==='Crystal') {
      const {r,g,b:blue}=b.color
      standBody.visible=ring.visible=false
      gem.visible=glow.visible=spot.visible=true
      gem.geometry=glass
      gem.position.copy(b.position)
      gem.scale.setScalar(b.size)
      gem.quaternion.copy(b.rotation)
      gem.material.color.setRGB(r,g,blue,T.SRGBColorSpace)
      glow.position.copy(gem.position)
      glow.material.color.copy(gem.material.color)
      glow.material.opacity=.39
      glow.scale.setScalar(b.size*5.1)
      spot.position.set(x,height(x,z)+.02,z)
      spot.material.color.copy(gem.material.color)
      spot.material.opacity=.17
      return
    }
    const tint = done ? 0xffad34 : 0x49dfff
    const pulse = Math.sin(time * 2.4 + i)
    gem.geometry=jewel
    standBody.visible = true
    standBody.position.set(x, 0, z)
    gem.visible = ring.visible = glow.visible = spot.visible = true
    gem.position.set(x, y + .049 * pulse, z)
    gem.rotation.set(0,time*1.37+i,0)
    gem.scale.setScalar(1)
    gem.material.color.setHex(tint).multiplyScalar(done ? 2.85 : 1.8)
    ring.position.copy(gem.position)
    ring.rotation.set(.42 + .24 * pulse, time * .92 + i * 1.31, .24)
    ring.scale.setScalar(1)
    glow.position.copy(gem.position)
    spot.position.set(x, .024, z)
    spot.material.color.setHex(tint)
    spot.material.opacity = .36
    glow.material.color.setHex(tint)
    glow.material.opacity = (done ? .99 : .48) + pulse * .07
    glow.scale.setScalar(done ? 3.8 : 2.45)
  }
  return {
    shine,
    update(frame: WorldFrame, objectives: readonly Landmark[], preview: Preview | undefined,
      aimed: number | undefined, time: number, height = flat) {
      let gems = 0, tests = 0
      cursor.visible = false
      for (const b of frame.bodies) {
        if (b.role === 'summoned' || b.role === 'debris' || b.fragment || b.flowing) continue
        if (b.role === 'test') {
          if (tests === props.length) props.push(prop())
          const { body, shadow, surface } = props[tests++]
          body.visible = shadow.visible = true
          const wood = b.material === 'Wood' || (!b.material && b.shape === 'Cube')
          body.geometry = b.shape === 'Stone' ? stone : wood ?
            parcelBody(b)?packing.float:b.packing?packing[b.packing]:cube : block
          body.material.side=b.packing?T.DoubleSide:T.FrontSide
          body.position.copy(b.position)
          body.quaternion.copy(b.rotation)
          const cargo = objectives.find(m => m.kind === 'cargo' && m.prop?.handle.id === b.handle.id)
          const metal = b.material === 'Metal'
          const tint = b.material === 'Ice' ? 0x97e4ff : metal ? 0xadbacc : b.material === 'Glass' ? 0x99d4ed : 0xffffff
          body.material.color.setHex(cargo?.done ? 0x76ffed : tint)
          body.material.metalness = metal ? .68 : .04
          body.material.roughness = body.geometry === block ? .17 : .65
          body.material.emissive.setHex(cargo?.done ? 0x157856 : 0)
          surface(b, frame.tick,frame.basins)
          body.scale.set(b.size * 2, halfHeight(b) * 2, b.size * 2)
          const floor=height(b.position.x,b.position.z)
          const lift=Math.max(0,b.position.y-floor-halfHeight(b))
          shadow.position.set(b.position.x,floor+.018,b.position.z)
          shadow.scale.setScalar(b.size*(wood?4.2:3.45)+lift*.37)
          shadow.material.opacity = .92/(1+2.4*lift)
        } else {
          const done = objectives.some(m => m.prop?.handle.id === b.handle.id && m.done)
          pool[gems].surface(b, frame.tick)
          lantern(b, gems++, done, time,height)
        }
        if (aimed === b.handle.id && !preview) {
          cursor.visible = true
          cursor.position.copy(b.position)
          cursor.scale.setScalar(b.size * (3.38 + .15 * Math.sin(time * 4)))
          cursor.material.color.setHex(0xfff4bb)
          cursor.material.rotation = time * .5
        }
      }
      for (let i = gems; i < pool.length; i++) {
        const { standBody, gem, ring, glow, spot } = pool[i]
        standBody.visible = gem.visible = ring.visible = glow.visible = spot.visible = false
      }
      for (let i = tests; i < props.length; i++) props[i].body.visible = props[i].shadow.visible = false
      for (let i = 0; i < marks.length; i++) {
        const { ground, marker, arch } = marks[i]
        const m = objectives[i]
        const lit=m?.done && m.litRadius
        // The stand and the far shore have their own inlay. Leave the
        // world-space guide for targets without a physical counterpart.
        marker.visible = !!m?.primary && !m.litRadius
        ground.visible = !!lit || !!m && m.kind !== 'lantern' && m.kind !== 'cargo' && !m.done
        ground.renderOrder = lit ? 10 : 0
        // Adding light over white ice would wash the amber lines out.
        ground.material.blending = lit && m.kind==='cargo' ? T.NormalBlending : T.AdditiveBlending
        arch.visible = !!m && m.kind === 'gate' && !m.done
        if (!m) continue
        const { x, y, z } = m.position
        const pulse = Math.sin(time * 2.8 + i)
        // Leave the dial and vent clear. The pad still has its ground ring.
        const chamber = (m.kind === 'pad' || m.kind === 'cargo') && frame.chambers?.find(c =>
          Math.abs(c.center.x - x) <= c.half.x && Math.abs(c.center.z - z) <= c.half.z)
        marker.material.color.setHex(m.mode === 'staff' ? 0xa0efff : 0xffe699)
        if (chamber && m.kind === 'pad') marker.visible = false
        marker.scale.setScalar(chamber ? .36 : .55)
        if (chamber) {
          const { center, half } = chamber
          marker.position.set(center.x - half.x, center.y + half.y + .31 + .04 * pulse, center.z)
        } else marker.position.set(x, y + (m.kind === 'lantern' ? 1.13 : m.kind === 'gate' ? 3.95 : 1.14) + .065 * pulse, z)
        // As at the mill berth, the moving blue glint settles into gold
        // only when the load really holds or the far bank has been reached.
        ground.position.set(x, lit ? y : .029, z)
        ground.rotation.z = lit ? 0 : time * .17
        ground.scale.setScalar(lit || (m.kind === 'altar' ? 2.92 : 1.91))
        ground.material.color.setHex(lit ? 0xffad30 : m.mode === 'staff' ? 0x4fceff : 0xffbd4f)
        ground.material.opacity = lit ? 1 : m.primary ? .82 + .13 * pulse : .34
        if (arch.visible) {
          arch.position.set(x, 1.27, z)
          arch.rotation.set(0, i === 0 ? 0 : 1.13, time * .22)
          arch.material.color.setHex(m.primary ? 0xffc45e : 0x82c7ff)
          arch.material.opacity = m.primary ? 1 : .39
        }
      }
      prediction.visible = !!preview
      if (preview) {
        prediction.geometry = height === flat ? plane : landscape
        if (height !== flat && (previous?.point !== preview.point || previous.radius !== preview.radius || previous.height !== height)) {
          contour(landscape, preview.point, preview.radius / .91, height)
          previous = { point: preview.point, radius: preview.radius, height }
        }
        prediction.scale.setScalar(preview.radius / .91)
        prediction.position.set(preview.point.x, .055, preview.point.z)
        prediction.material.color.set(preview.error ? '#ff3728' : preview.tint)
        prediction.material.opacity = .84 + .15 * Math.sin(time * 4)
        prediction.rotation.z = height === flat ? -time * .29 : 0
      }
    },
    dispose() {
      root.removeFromParent()
      landscape.dispose()
      for (const obj of [site, ghost, lock, guide, shine, plane, stand, jewel, glass, halo, cube, stone, block, ...Object.values(packing), ...materials]) obj.dispose()
    },
  }
}
