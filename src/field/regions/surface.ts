import * as T from 'three'
import { exits, regionEdge, type District } from '../atlas/routes'
import { lanes } from './imperial/streets'
import { Masonry, tint, type Point } from '../village/geometry'
import type { Obstacle } from '../village/map'
import { dice, line, oval, paper, polygon, pool, sparkle, tau, texture, type Brush } from '../village/paint'
import {farGround} from './verge'
import { groundHeight } from './height'
export {bindSoil} from './soil'

// Base soil, sunlit patches, shaded patches, well-trodden path, distant hills.
const ground = {
  meadow: ['#7da757', '#dfdf69', '#28695b', '#c5a971', 0x356a65],
  snow: ['#c4dced', '#fffdfb', '#719cca', '#93b8d2', 0x7291bd],
  desert: ['#dfa264', '#ffe197', '#a85036', '#f2c780', 0xaa6658],
  farm: ['#9ca754', '#eac558', '#397652', '#c5975b', 0x587753],
  mine: ['#605d70', '#af8878', '#302b4f', '#968071', 0x51405a],
  academy: ['#756e9c', '#bd9ccd', '#453557', '#ada5c4', 0x484b80],
  sanctum: ['#d9cdbd', '#fff7d7', '#778c9d', '#f8ead2', 0x609399],
  capital: ['#817985', '#c59271', '#4c475a', '#cec2ac', 0x665666],
} as const

function stonework(c: Brush, id: 'capital' | 'academy' | 'sanctum', rand: () => number) {
  const hall = id === 'academy', sun = id === 'sanctum'
  const gold = sun ? '#ca9547' : '#ebbe7b'
  const enamel = sun ? '#529d9e' : hall ? '#464373' : '#913940'
  const ink = sun ? '#84694e' : hall ? '#403d70' : '#514856'
  // Hand-bevelled flagstones. Staggered rows break up the long axial streets.
  const radius = regionEdge(id)+6
  const rows = Math.ceil(radius/.8), columns = Math.ceil(radius/1.24)+1
  c.fillStyle = ink
  c.fillRect(-radius,-radius,2*radius,2*radius)
  for (let row = -rows; row < rows; row++) {
    const y = row * .8
    for (let k = -columns; k <= columns; k++) {
      const x = 1.24*k + row%2 * .62
      const stone = new T.Color(ground[id][0]).multiplyScalar(.81 + .32 * rand())
      const curb = .047 + rand() * .083
      polygon(c, '#' + stone.getHexString(), x+.02,y+curb, x+curb,y+.02, x+1.19,y+.02,
        x+1.23,y+.1, x+1.23,y+.74, x+1.17,y+.79, x+.05,y+.79, x+.02,y+.68)
      line(c, '#fff1d74d', .028, x+.03,y+.63, x+.03,y+curb, x+curb,y+.035, x+1.15,y+.035)
      if (rand() < .13) line(c, '#3426494a', .02, x+.21,y+.78, x+.25,y+.63, x+.39,y+.56, x+.37,y+.43)
    }
  }
  if (id === 'capital') {
    c.save()
    c.lineCap = 'round'
    c.lineJoin = 'round'
    for (const { points,width } of lanes) {
      const paint = points[0][0] > 24 ? '#8ebdbe53' : points[0][1] < -11 ? '#f3c78659' : '#e1b59046'
      const path = points.flat()
      line(c,'#44354e85',width+.25,...path)
      line(c,'#d6b08677',width+.12,...path)
      line(c,'#76636ee6',width,...path)
      line(c,paint,width-.12,...path)
      c.setLineDash([.71,.069])
      line(c,'#362c4526',width-.19,...path)
      c.setLineDash([])
    }
    c.restore()
  }
  const end = radius-3, width = id === 'capital' ? 2.84 : 2.28
  c.save()
  for (let i = 0; i < 2; i++) {
    const start = id === 'capital' && !i ? -10 : -end
    c.fillStyle = ground[id][3] + '58'
    c.fillRect(-width, start, width * 2, end-start)
    for (const s of [-1, 1]) {
      const edge = s * width
      line(c, enamel, .32, edge, start, edge, end)
      for (const d of [-.16, .16]) line(c, gold, .056, edge+d, start, edge+d, end)
      for (let k = start+1; k < end; k++) {
        polygon(c, gold, edge,k-.32, edge+.1,k, edge,k+.32, edge-.1,k)
      }
    }
    c.rotate(Math.PI / 2)
  }
  c.restore()
  c.save()
  oval(c, ink + 'a8', 0, 0, 5.22)
  oval(c, enamel, 0, 0, 5.12)
  oval(c, ground[id][0], 0, 0, 4.7)
  const orbit = (x: number, z: number, r: number, thickness: number, color: string) => {
    c.beginPath()
    c.arc(x, z, r, 0, tau)
    c.strokeStyle = color
    c.lineWidth = thickness
    c.stroke()
  }
  for (const r of [1, 3.77, 4.37, 4.68, 5.08]) orbit(0,0,r,.055,gold)
  for (let i = 0; i < 48; i++) {
    c.rotate(tau / 48)
    line(c, gold, .031, 0,3.79, 0,i % 2 ? 3.95 : 4.17)
    if (i % 2) continue
    polygon(c, gold, -.21,4.88, 0,4.73, .21,4.88, 0,5.03)
    if (sun) {
      polygon(c, i%4 ? gold : enamel, -.106,.95, 0,i%4 ? 2.7 : 3.67, .106,.95)
    } else if (hall && i%6 === 0) {
      orbit(0,1.46,2.06,.036,gold)
      sparkle(c, '#b0f2ff',0,2.7,.27)
    } else if (!hall && i%6 === 0) {
      polygon(c, enamel, -.43,.86, 0,3.48, .43,.86)
      polygon(c, gold, -.22,1.24, 0,3.24, .22,1.24)
    }
  }
  sparkle(c, gold,0,0,.89)
  c.restore()
}

function trails(c: Brush, id: District, rand: () => number) {
  const [,bright,shadow,road] = ground[id]
  const lanes: [number, number, number, number, number][] = exits(id).map(e =>
    [0, e.x ? e.z : 0, e.x * 1.26, e.x ? e.z : e.z * 1.26, 1.68])
  if (id === 'farm' || id === 'mine') {
    const a = id === 'farm' ? -11.8 : -11, b = id === 'farm' ? 11.5 : 9
    lanes.push([0,0,0,21,1.57], [-18,a,17,a,1.17], [-17,b,17,b,1.26])
  }
  c.lineCap = 'round'
  for (const [x,z,u,v,w] of lanes) {
    c.save()
    c.translate(x,z)
    c.rotate(Math.atan2(v-z, u-x))
    const length = Math.hypot(u-x, v-z)
    for (let j = 0; j < 5; j++) line(c, road+'55', w*2+.79-.3*j, 0,0, length,0)
    for (let i = 0; i < length * 32; i++) {
      const a = rand() * length, b = (rand()-.5) * (2*w + 1.23)
      oval(c, (i%4 ? road : i%8 ? shadow : bright)+'67', a, b, .032+rand()*.26, .019+rand()*.077)
    }
    if (id !== 'snow' && id !== 'desert') {
      for (let j = 0; j < 2; j++) line(c, shadow+'26', .103, 0,j*1.28-.64, length,j*1.28-.64)
    }
    c.restore()
  }
  pool(c, 0, 0, 3.7, 3.4, road, .71)
  // Loose gravel, snow crust or grass encroaching on the road in clusters.
  for (let i = 0; i < 250; i++) {
    const x = rand()*44-22, z = rand()*44-22
    for (let j = 0; j < 8; j++) {
      const u=x+rand()*.9, v=z+rand()*.53, w=.026+rand()**2*.115
      oval(c,shadow+'61',u,v,w,.51*w)
      oval(c,bright+'7f',u-.017,v-.023,.9*w,.44*w)
    }
  }
  if (id === 'desert' || id === 'snow') {
    // Wind ripples curve around the dunes, blue seams run across the ice.
    c.lineCap = 'round'
    for (let i = 0; i < 820; i++) {
      const x = rand()*52-26, z = rand()*52-26, l = .19 + rand()*1.55
      const a = .21*Math.sin(.58*z+.43*x)
      if (id === 'desert') {
        for (let k = 0; k < 3; k++) {
          const y = z+k*.14
          line(c, k%2 ? '#ffeda22f' : '#9d4c3027', .035, x,y, x+l*.42,y+.04+a*.38, x+l,y+a)
        }
      } else {
        line(c, i%4 ? '#ffffff87' : '#88b8c267', .026, x,z, x+l*.38,z+a, x+l*.7,z-a*.18, x+l,z+a*.56)
        if (!(i%7)) sparkle(c, '#faffff',x,z,.105)
      }
    }
  }
}

function paint(id: District, boxes: readonly Obstacle[], low: boolean) {
  const size = id === 'capital' ? (low ? 2048 : 3584) : low ? 1536 : 2560
  const c = paper(size), rand = dice(791 + id.length), radius = regionEdge(id)+6
  const [base, bright, shade] = ground[id]
  c.translate(size/2, size/2)
  c.scale(size/(2*radius),size/(2*radius))
  c.fillStyle = base
  c.fillRect(-radius,-radius,2*radius,2*radius)
  for (let i = 0; i < 530; i++) {
    pool(c, rand()*56-28, rand()*56-28, rand()*4+1.1, rand()*3+1, i%2 ? bright : shade, .48)
  }
  if (id === 'academy' || id === 'sanctum' || id === 'capital') stonework(c,id,rand)
  else trails(c,id,rand)
  for (let i = 0; i < 18400; i++) {
    const x = (rand()*2-1)*(radius-3), z = (rand()*2-1)*(radius-3)
    const a = i%3 ? '#fff0c82e' : '#30233f24'
    if (id === 'meadow' || id === 'farm') oval(c, a,x,z,.03+rand()*.13,.04,rand()*3)
    else {
      c.fillStyle = a
      c.fillRect(x,z,.02+rand()*.11,.015+rand()*.05)
    }
  }
  for (const { x, z, halfX: w, halfZ: d, height: h, yaw } of boxes) {
    const tree = w < .95 && d < .95 && h > 4
    c.save()
    c.translate(x,z)
    if (tree) {
      pool(c, .26*h, .17*h, h*.66,h*.49, '#262046',.56)
      for (let i = 0; i < 28; i++) {
        pool(c, rand()*.87*h-.12*h, rand()*.69*h-.17*h, .14*h,.097*h,'#172448', .24)
      }
    }
    c.rotate(-(yaw ?? 0))
    pool(c,0,0,w*1.72+.4,d*1.72+.4,'#211931',.79)
    if (w > 1.5 && d > 1.5) {
      for (const s of [-1,1]) {
        pool(c,0,d*s,w*1.39,.72,'#261c36',.61)
        pool(c,w*s,0,.72,d*1.39,'#261c36',.61)
      }
      if (id === 'academy' || id === 'capital') pool(c,0,d+.53,w,1.96,'#ffb461',.4)
    }
    c.restore()
  }
  const map = texture(c)
  map.anisotropy = low ? 2 : 6
  return map
}

export function addSurface(parent: T.Group, id: District, boxes: readonly Obstacle[], low: boolean) {
  const map = paint(id, boxes, low)
  const radius = regionEdge(id)+8
  const land = new T.PlaneGeometry(2*radius, 2*radius, 4*radius, 4*radius).rotateX(-Math.PI/2)
  const uv=land.getAttribute('uv')
  const height=(x:number,z:number)=>farGround(id,x,z,groundHeight(id,x,z))
  const p = land.getAttribute('position')
  const colors: number[] = []
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), y = height(x,z)
    uv.setXY(i,.5+x/(2*radius-4),.5-z/(2*radius-4))
    p.setY(i,y)
    const shade = 1 + .59*(height(x+.5,z)-y) + .41*(height(x,z+.5)-y)
    colors.push(shade,shade,shade)
  }
  land.setAttribute('color', new T.Float32BufferAttribute(colors,3))
  parent.add(new T.Mesh(land, new T.MeshBasicMaterial({ map, vertexColors: true })))
  const m = new Masonry(low)
  const far = new T.Color(ground[id][4]), earth = new T.Color(ground[id][0])
  const rand = dice(251)
  for (let side = 0; side < 4; side++) {
    const at = (k: number, r: number): Point => {
      const u = k*r/28
      const x = [u,r,-u,-r][side], z = [-r,u,r,-u][side]
      return [x,height(x,z),z]
    }
    const radii = [0,2,5,9,14,20,28,40,57,84].map(v => radius+v)
    for (let j = 1; j < radii.length; j++) {
      const a = radii[j-1], b = radii[j]
      const col = (r: number) => earth.clone().lerp(far, Math.min(1,(r-radius)/24))
      for (let k = -28; k < 28; k++) {
        const light = .85+rand()*.22
        m.quad(at(k,a), at(k+1,a), at(k+1,b), at(k,b), tint(col(a),light), undefined, tint(col(b),light), true)
      }
    }
  }
  m.add(parent,new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }))
  return land
}
