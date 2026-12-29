import * as T from 'three'
import type { Daylight } from './daylight'
import {coverKey} from '../../contracts/outdoors'
import type {WorldFrame} from '../../contracts/world'
import {bindLivingMesh} from '../regions/livingMesh'
import {grove} from './grove'
import { Masonry } from './geometry'
import type { Patch, Point } from './geometry'
import { verge } from './ground'
import { elevation } from './horizon'
import { houses, stalls, trees } from './map'
import { dice, line, oval, paper, polygon, tau, texture } from './paint'
import type { Brush } from './paint'

const crowns: Patch[] = [[0, 0, 512, 384], [512, 0, 512, 384], [0, 384, 512, 384], [512, 384, 512, 384]]
const grasses: Patch[] = Array.from({ length: 4 }, (_, i) => [i * 256, 768, 256, 256])
const firs: Patch[] = [[1024, 0, 512, 1024], [1536, 0, 512, 1024]]

function bouquet(ctx: Brush, rand: () => number, sakura: boolean, flowers: boolean) {
  const shades = sakura ? ['#663c65', '#a54f78', '#d76788', '#f68fa5', '#ffb1b6', '#ffccc3', '#fff0d8']
    : ['#212f4a', '#2b4b57', '#346363', '#488267', '#80a66d', '#aeca76', '#ffde83']
  // Overlapping clusters, with a dark core and sunlit flecks at the tips.
  const petals = Array.from({ length: 36 }, () => {
    const theta = rand() * tau, r = Math.sqrt(rand())
    return { x: 256 + r * 151 * Math.cos(theta), y: 196 + r * 91 * Math.sin(theta), size: 31 + rand() * 43 }
  }).sort((a, b) => b.y - a.y)
  for (const { x, y, size: r } of petals) {
    const level = T.MathUtils.clamp(Math.floor(3.6 - y * .012 + rand() * 1.6), 0, 3)
    oval(ctx, shades[level], x, y, .78 * r, .53 * r)
    for (let k = 0; k < 124; k++) {
      const t = rand() * tau, s = Math.sqrt(rand()) * r
      const dx = Math.cos(t) * s, dy = Math.sin(t) * s * .81
      const l = T.MathUtils.clamp(level + Math.round(1.2 - 1.83 * dy / r - .61 * dx / r + rand() - .5), 0, 6)
      const width = rand() * (sakura ? 11 : 14) + 4
      oval(ctx, shades[l], x + dx, y + dy, width, width * (sakura ? .64 : .36), t + rand())
      if (rand() < .29) oval(ctx, shades[Math.min(l + 1, 6)], x + dx - 2, y + dy - 3, 4, 2, rand() * tau)
      if (flowers && rand() < .023) {
        const color = sakura ? '#fff6db' : '#ffbac1'
        for (let j = 0; j < 5; j++) oval(ctx, color, x + dx + 5 * Math.cos(j * tau / 5), y + dy + 5 * Math.sin(j * tau / 5), 3.8)
        oval(ctx, '#ffbd58', x + dx, y + dy, 3)
      }
    }
  }
}

function grass(ctx: Brush, rand: () => number, variety: number) {
  const inks = ['#30435a', '#35665a', '#609462', '#92b768', '#c1cf83']
  for (let i = 0; i < 110; i++) {
    const base = 57 + rand() * 142, dev = rand() * 98 - 49, rise = rand() * 85 + (i < 35 ? 59 : 21)
    const tip = base + dev, y = 241 - rise, w = rand() * 12 + 4
    const k = Math.floor(rand() * 4)
    polygon(ctx, inks[k], base - w, 246, base + dev * .29 - w, 241 - rise * .63, tip, y, base + dev * .37 + w, 241 - rise * .61, base + w, 246)
    polygon(ctx, inks[k + 1], base, 236, base + dev * .37 + w, 241 - rise * .61, tip, y)
  }
  if (variety === 0) return
  const colors = ['', '#ffcb69', '#f4b0ca', '#b0aeff']
  for (let i = 0; i < 8; i++) {
    const x = 41 + rand() * 175, y = 28 + rand() * 125, r = rand() * 5 + 5
    line(ctx, '#79a86f', 3, x, y, 128 + (x - 128) * .86, 149, 132 + (x - 128) * .51, 227)
    for (let j = 0; j < 5; j++) {
      const a = j * tau / 5
      oval(ctx, colors[variety], x + r * Math.cos(a), y + r * Math.sin(a), r * .86, r * .71, a)
    }
    oval(ctx, '#fff9c9', x, y, r * .62)
  }
}

function fir(ctx: Brush, rand: () => number, blue: boolean) {
  const shades = blue ? ['#2b2c51', '#35436a', '#465985', '#6488a3'] : ['#203047', '#244157', '#395e69', '#5b8486']
  polygon(ctx, '#38334a', 229, 1024, 253, 64, 263, 64, 278, 1024)
  for (let k = 0; k < 24; k++) {
    const y = 851 - k * 32, w = 139 - k * 5 + rand() * 32
    for (let j = 0; j < 13; j++) {
      const x = (rand() - .5) * 2.41 * w
      const v = y + Math.abs(x) * .77 + rand() * 37
      const ink = shades[Math.min(3, Math.floor(rand() * 2 + (x < 0 ? 1 : .1) + k * .04))]
      polygon(ctx, ink, 256, y - 88, 256 + x, v - 16, 258 + x * 1.13, v - 32, 256 + x * .94, v, 256 + x, v + 6, 256 + x * .76, v + 14, 256, y + 43)
    }
  }
}

function foliageAtlas() {
  const ctx = paper(2048, 1024), rand = dice(6485)
  function cell([x, y, w, h]: Patch, paint: () => void) {
    ctx.save()
    ctx.translate(x, y)
    ctx.beginPath()
    ctx.rect(5, 5, w - 10, h - 10)
    ctx.clip()
    paint()
    ctx.restore()
  }
  crowns.forEach((p, i) => cell(p, () => bouquet(ctx, rand, i < 2, i % 2 !== 0)))
  grasses.forEach((p, i) => cell(p, () => grass(ctx, rand, i)))
  firs.forEach((p, i) => cell(p, () => fir(ctx, rand, i === 0)))
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(1992, 972, 56, 52)
  return texture(ctx)
}

// Each tree has one visibility value shared by all its branches and blooms.
// Keep both meshes batched even when the chase camera passes into a crown.
function tagTrees(geo: T.BufferGeometry, ends: number[]) {
  const ids = new Uint8Array(geo.getAttribute('position').count)
  ends.forEach((end, i) => ids.fill(i + 1, i ? ends[i - 1] : 0, end))
  geo.setAttribute('tree', new T.BufferAttribute(ids, 1))
}

function canopyVisibility() {
  const value = new Float32Array(trees.length + 1).fill(1)
  const p = new T.Vector3()
  function update(camera: T.PerspectiveCamera,frame?:WorldFrame) {
    const pitch = Math.max(.15, camera.matrixWorld.elements[9])
    const focus = T.MathUtils.clamp((camera.position.y - 1.72) / pitch, 4.4, 21)
    trees.forEach(([x, z, h], i) => {
      const crown=frame?.outdoors?.members[2*i+1]
      if(crown?.detached)p.copy(crown.center)
      else p.set(x,h*.68,z)
      p.applyMatrix4(camera.matrixWorldInverse)
      const edge = Math.max(Math.abs(p.x) - h * .41 - .39, Math.abs(p.y - .068 * p.z) - h * .35,
        -p.z - focus + .57, p.z - h * .37)
      value[i + 1] = T.MathUtils.smoothstep(edge, -.08, .47)
    })
  }
  return { uniform: { value }, update }
}

// Tree crowns are spatial sprays of small leaf clusters attached to real
// branches. Blades and firs stay vertical as the camera pitches down.
function leaves(parent: T.Group, time: T.IUniform, visibility: T.IUniform, light: Daylight) {
  const positions: number[] = [], offsets: number[] = [], uv: number[] = [], colors: number[] = [], index: number[] = []
  const ends: number[] = []
  const plots:{key:string;start:number;end:number}[]=[]
  function bindLast(key:string){
    const end=positions.length/3
    plots.push({key,start:end-4,end})
  }
  function card([x, y, z]: Point, w: number, h: number, [u, v, a, b]: Patch, light: number, branch = false) {
    const first = positions.length / 3
    for (let j = 0; j < 4; j++) {
      const s = j === 1 || j === 2 ? 1 : 0, t = j < 2 ? 0 : 1
      positions.push(x, y, z)
      offsets.push((s - .5) * w, (t - .5) * h, branch ? 1 : 0)
      uv.push((u + a * s) / 2048, 1 - (v + b * (1 - t)) / 1024)
      colors.push(light * (t ? .99 : .7), light * (t ? 1 : .76), light * (t ? .99 : .88))
    }
    index.push(first, first + 1, first + 2, first, first + 2, first + 3)
  }
  function finish(bark: Masonry, branches: number[]) {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    geo.setAttribute('offset', new T.Float32BufferAttribute(offsets, 3))
    geo.setAttribute('shade', new T.Float32BufferAttribute(colors, 3))
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    geo.setIndex(index)
    geo.setAttribute('color',geo.getAttribute('shade'))
    geo.userData.spans=ends.flatMap((end,i)=>[
      {key:'bough'+i+'-leaves',start:i?ends[i-1]:0,end:end-28},
      {key:'bough'+i,start:end-28,end}
    ]).concat(plots)
    tagTrees(geo, ends)
    const mat = new T.ShaderMaterial({
      uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), uAtlas: { value: foliageAtlas() }, uClock: time,
        uVisibility: visibility, uCanopyTint: light.uAmbient, uLeaves: light.uLeaves },
      fog: true, side: T.DoubleSide,
      vertexShader:/* glsl */`
        attribute vec3 offset,shade;
        attribute float tree;
        uniform float uVisibility[${trees.length + 1}];
        varying vec3 vColor;
        varying vec2 vUv;
        varying float vFade;
        uniform float uClock;
        #include <fog_pars_vertex>
        void main() {
          vec3 p=position;
          p.x+=.04*offset.y*sin(1.18*uClock+1.34*position.z+position.x);
          vec4 mvPosition=modelViewMatrix*vec4(p,1.);
          mvPosition.x+=offset.x;
          mvPosition.xyz+=mix(viewMatrix[1].xyz,vec3(0.,1.,0.),offset.z)*offset.y;
          vColor=shade;
          vUv=uv;
          vFade=uVisibility[int(tree)]*smoothstep(.42,.96,-mvPosition.z);
          gl_Position=projectionMatrix*mvPosition;
          #include <fog_vertex>
        }
      `,
      fragmentShader:/* glsl */`
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vFade;
        uniform sampler2D uAtlas;
        uniform vec3 uCanopyTint;
        uniform vec4 uLeaves;
        #include <fog_pars_fragment>
        void main(){
          vec4 col=texture2D(uAtlas,vUv);
          if(col.a<.41) discard;
          if(vFade<1. && vFade<fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))))discard;
          if(vUv.x<.5 && vUv.y>.25){
            float tone=dot(col.rgb,vec3(.42,.45,.13));
            col.rgb=mix(col.rgb,uLeaves.rgb*tone,uLeaves.a);
          }
          gl_FragColor=vec4(col.rgb*vColor*uCanopyTint,1.);
          #include <colorspace_fragment>
          #include <fog_fragment>
        }
      `,
    })
    const trunks = bark.add(parent, mat)
    tagTrees(trunks, branches)
    trunks.setAttribute('offset', new T.Float32BufferAttribute(new Float32Array(trunks.getAttribute('position').count * 3), 3))
    trunks.setAttribute('shade', trunks.getAttribute('color'))
    parent.add(new T.Mesh(geo, mat))
    return [bindLivingMesh(trunks,grove),bindLivingMesh(geo,grove)]
  }
  return { card, finish, bindLast, mark: () => ends.push(positions.length / 3) }
}

export function addOrchard(parent: T.Group, time: T.IUniform, low: boolean,
  shadow: (x: number, z: number, r: number) => void, light: Daylight) {
  const m = new Masonry(low), rand = dice(525)
  const canopy = canopyVisibility()
  const { card, finish, mark, bindLast } = leaves(parent, time, canopy.uniform, light)
  const branches: number[] = []
  function tree(x: number, z: number, h: number, pink: boolean,key:string) {
    m.bind(key)
    m.frame(x, 0, z)
    const ink = 0x634054
    const a: Point = [-.082, h * .21, .08], b: Point = [.17, h * .39, -.07], c: Point = [-.18, h * .59, .17]
    m.beam([0, -.05, 0], a, .36, .237, ink, 7)
    m.beam(a, b, .241, .204, ink, 7)
    m.bind(key+'-leaves')
    m.beam(b, c, .218, .125, ink, 7)
    m.beam(c, [0, h * .86, 0], .137, .051, ink, 6)
    const n = low ? 10 : 14
    for (let k = 0; k < n; k++) {
      const angle = k * 2.399 + z
      const radius = h * (.21 + rand() * .127) * (1 - k / n * .63)
      const dx = Math.cos(angle) * radius, dz = Math.sin(angle) * radius
      const y = h * (.55 + k / n * .36 + rand() * .096)
      const p = k < n / 2 ? b : c
      const elbow: Point = [dx * .64, y - h * .153, dz * .68]
      m.beam(p, elbow, .118, .061, ink, 5)
      m.beam(elbow, [dx, y, dz], .068, .018, ink, 5)
      if (!low) m.beam(elbow, [dx * .6 + dz * .37, y - .16, dz * .6 - dx * .37], .041, .008, ink, 4)
      const scale = h * (.31 + rand() * .168)
      card(m.point(dx, y, dz), scale, scale * .76, crowns[(pink ? 0 : 2) + k % 2], .79 + k / n * .53, true)
      card(m.point(dx * .6 + dz * .37, y - .26, dz * .6 - dx * .37), scale * .87, scale * .64, crowns[pink ? 1 : 2], .68 + k / n * .42, true)
      if (!low) card(m.point(dx * 1.12, y - .29, dz * 1.07), scale * .65, scale * .45, crowns[pink ? 0 : 2], .9, true)
    }
    m.bind(key)
    for (let j = 0; j < 7; j++) {
      const t = tau * j / 7, a = Math.cos(t) * .56, b = Math.sin(t) * .56
      m.beam([a, .03, b], [0, .46, 0], .083, .147, ink, 4)
      card(m.point(a, .216, b), 1.04, .72, crowns[2 + j % 2], .85)
    }
  }
  trees.forEach(([x, z, h], i) => {
    tree(x,z,h,i%4!==2,'bough'+i)
    m.bind()
    branches.push(m.vertexCount)
    mark()
  })
  const buildings = [...houses, ...stalls]
  buildings.forEach(({ x, z, yaw, halfX: w, halfZ: d }, i) => {
    m.frame(x, 0, z, yaw)
    for (const s of [-1, 1]) {
      card(m.point(w * s, .32, d), 1.38, 1.08, crowns[s < 0 ? 2 : 3], 1.04)
      card(m.point(w * s, .26, d + .32), .88, .73, grasses[3], 1.12)
      card(m.point(w * s, .41, -d), 1.75, 1.3, crowns[2], .94)
    }
    if (i < houses.length && i % 2 === 0) {
      for (let j = -4; j <= 4; j++) {
        const u = j * (w - .97) / 4
        card(m.point(u, 3.57, d + .38), .83, .53, crowns[j % 2 === 0 ? 2 : 3], .98, true)
        bindLast('shop'+i+'-0')
        card(m.point(u, 3.63, d + .46), .47, .48, grasses[Math.abs(j) % 3 + 1], 1.17)
        bindLast('shop'+i+'-0')
      }
    }
  })
  const planted=new Set<string>()
  const root=(x:number,z:number)=>{
    const key=coverKey(x,z)
    bindLast(key)
    planted.add(key)
  }
  for (let i = 0; i < (low ? 2200 : 3820); i++) {
    const x = rand() * 50 - 25, z = rand() * 50 - 25
    const f = verge(x, z)
    if (f < -.079) continue
    const h = rand() * .36 + .16
    const shrub = f > .55 && rand() < .16
    shadow(x, z, h * (shrub ? 1.91 : .84))
    if (shrub) card([x, h * .68, z], h * 3.65, h * 2.12, crowns[rand() < .4 ? 2 : 3], .86)
    else card([x, h * .39, z], h * 1.41, h, grasses[rand() < .53 ? 0 : Math.floor(rand() * 3) + 1], .92 + rand() * .42)
    root(x,z)
  }
  for (let i = 0; i < 240; i++) {
    const t = rand() * tau, r = 8.1 + rand() * 1.44, x = r * Math.cos(t), z = r * Math.sin(t)
    if (verge(x, z) < .09) continue
    const size = rand() * .31 + .29
    shadow(x, z, size * .81)
    card([x, size * .41, z], size * 1.29, size, grasses[1 + i % 3], 1.47)
    root(x,z)
  }
  // Every flammable verge still has a visible target in the low preset.
  for(const b of grove.beds??[])for(let z=b.z0;z<b.z1;z++)for(let x=b.x0;x<b.x1;x++){
    if(planted.has(coverKey(x,z)))continue
    card([x+.5,.17,z+.5],.61,.42,grasses[(Math.abs(3*x+z)%3)],1)
    root(x,z)
  }
  for (let i = 0; i < (low ? 197 : 380); i++) {
    const a = rand() * tau, c = Math.cos(a), s = Math.sin(a)
    const r = (25.2 + rand() * 18) / Math.max(Math.abs(c), Math.abs(s))
    const x = c * r, z = s * r
    if (Math.abs(x) < 5.51) continue
    const h = rand() * 6 + 3.7
    card([x, h * .45 + elevation(x, z), z], h * .59, h, firs[i % 2], .83 + rand() * .32)
  }
  const updates=finish(m, branches)
  return (camera:T.PerspectiveCamera,frame?:WorldFrame)=>{
    canopy.update(camera,frame)
    for(const update of updates)update?.(time.value,frame)
  }
}
