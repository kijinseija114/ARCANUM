import * as T from 'three'
import { exits, regions, type RegionId } from '../atlas/routes'
import { Masonry, tint } from '../village/geometry'
import { paper, polygon, sparkle, texture } from '../village/paint'

// Follow the actual bend in the lanes rather than drawing through a field
// or a wall. All road centre lines lie on the level part of the terrain.
function trail(x: number, z: number) {
  const m = new Masonry()
  function chevron(u: number, v: number, yaw: number) {
    m.frame(u, .044, v, yaw)
    for (const s of [-1,1]) {
      m.quad([0,0,-.25],[s*.39,0,.1],[s*.28,0,.21],[0,0,0],0xffea9a)
      m.quad([0,0,-.35],[s*.45,0,.07],[s*.39,0,.1],[0,0,-.25],0x49303d)
      m.quad([0,0,0],[s*.28,0,.21],[s*.24,0,.28],[0,0,.095],0x49303d)
    }
  }
  const sign = Math.sign(z-6)
  for (let v = 6+sign; Math.abs(v-6) < Math.abs(z-6)-1.1; v += 1.4*sign) {
    // Keep the first arrows beside the traveller, visible past their cloak.
    const right = -.9 * sign * Math.min(1, Math.abs(z-v)/5)
    chevron(right, v, sign < 0 ? 0 : Math.PI)
  }
  if (x) for (let u = 0; u < Math.abs(x)-2.1; u += 1.4) {
    chevron(Math.sign(x)*u, z, x < 0 ? Math.PI/2 : -Math.PI/2)
  }
  const mesh = m.mesh(new T.MeshBasicMaterial({
    side: T.DoubleSide, vertexColors: true, transparent: true, opacity: .92, depthWrite: false,
  }))
  mesh.visible = false
  return mesh
}

// Signs are part of the world, so they can be read without opening a menu.
// Use the same coordinates for the actual exit, the compass, and the beacon.
export function addWaystones(root: T.Group, id: RegionId, low: boolean) {
  const m = new Masonry(low)
  const signs = exits(id).map(({ x, z, to, direction }) => {
    const { name, color } = regions[to]
    const yaw = { 北: 0, 东: -Math.PI / 2, 南: Math.PI, 西: Math.PI / 2 }[direction]
    m.frame(x, 0, z, yaw)
    for (const s of [-1, 1]) {
      const u = s*1.91
      m.beam([u,.01,0], [u,.38,0], .34,.235,0x434264, 6)
      m.beam([u,.38,0], [u,1.52,0], .235,.14,0x373956, 6, 0x857998)
      for (const y of [.37,1.24,1.42]) m.beam([u,y,0], [u,y+.08,0], .258,.218,0xeeb86a,6)
      m.beam([u,1.5,0], [u,1.87,0], 0,.198,new T.Color(color),5,tint(new T.Color(color),2.75))
      m.beam([u,1.87,0], [u,2.31,0], .198,0,tint(new T.Color(color),2.75),5,0xffffff)
    }
    for (let i = 0; i < 3; i++) {
      const v = .63+i*.62
      for (const s of [-1,1]) {
        m.quad([0,.025,v],[s*.67,.025,v+.37],[s*.35,.025,v+.37],[0,.025,v+.2],0xfff0bc)
      }
    }
    const label = paper(448,112)
    polygon(label,'#ffda9b',4,56,41,11,407,11,444,56,407,101,41,101)
    polygon(label,'#161d36',10,56,43,16,405,16,438,56,405,96,43,96)
    for (const u of [50,398]) sparkle(label,color,u,56,20)
    label.fillStyle = '#fff1cf'
    label.font = 'bold 49px "Microsoft YaHei", sans-serif'
    label.textAlign = 'center'
    label.textBaseline = 'middle'
    label.fillText(name,224,57,310)
    const sign = new T.Sprite(new T.SpriteMaterial({ map: texture(label), fog: false, depthWrite: false }))
    sign.name = name
    sign.renderOrder = 8
    sign.scale.set(4.65,1.1625,1)
    sign.position.set(x, id === 'village' ? 2.91 : 3.13, z)
    // The capital's dynamic arrows follow the traveller through side streets.
    const path = id==='capital' ? undefined : trail(x,z)
    root.add(sign)
    if (path) root.add(path)
    return { sign, path, to }
  })
  m.add(root, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }))
  return (camera: T.Camera, quiet: boolean, next?: RegionId) => {
    for (const {sign, path, to} of signs) {
      if (path) path.visible = !quiet && to === next
      // Keep navigation labels legible through the canopy over the village gate.
      sign.material.depthTest = to !== next && !(id === 'village' && Math.abs(camera.position.x) < 2.5)
      const d = camera.position.distanceTo(sign.position)
      sign.visible = !quiet && d > 3.4 && d < 43
      const scale = T.MathUtils.clamp(d*.164, 2.8, id === 'village' ? 4.45 : 5.74)
      sign.scale.set(scale,scale*.25,1)
    }
  }
}
