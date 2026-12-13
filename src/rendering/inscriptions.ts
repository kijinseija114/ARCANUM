import * as T from 'three'
import type { ArenaMarker } from '../contracts/world'
import { additive, batch, commit, DISC, stamp, type Uniforms } from './shared'

export function createInscriptions(scene: T.Scene, common: Uniforms, report: (error: string) => void) {
  const tex = new T.Texture()
  tex.anisotropy = 4
  tex.flipY = false
  tex.generateMipmaps = true
  const quad = new T.PlaneGeometry(2, 2)
  const seal = new T.Mesh(quad, new T.ShaderMaterial({
    ...additive, side: T.BackSide, uniforms: { ...common, uDiagram: { value: tex } },
    vertexShader: `
      varying vec2 vUV;
      void main(){
        vUV=uv;
        vec3 p=vec3(position.x*${DISC},.016,position.y*${DISC});
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      uniform sampler2D uDiagram;
      uniform float uClock,uCast,uFault;
      varying vec2 vUV;
      void main(){
        vec4 ink=texture2D(uDiagram,vUV);
        float d=length(vUV-.5);
        float pulse=pow(.5+.5*cos(29.*d-2.8*uClock),4.);
        vec3 col=mix(ink.rgb,vec3(1.,.19,.25),uFault*.88);
        float alpha=ink.a*(.684+.079*pulse+uCast*.278);
        gl_FragColor=vec4(col*alpha,1.);
      }`,
  }))
  seal.frustumCulled = false
  seal.visible = false
  seal.renderOrder = 3
  scene.add(seal)

  const glyphs = batch(scene, quad, new T.ShaderMaterial({
    ...additive, side: T.BackSide, uniforms: common,
    vertexShader: `
      varying vec2 q;
      varying vec3 vC;
      void main(){
        vC=instanceColor;
        q=position.xy;
        vec3 p=instanceMatrix[3].xyz;
        p.xz+=q*instanceMatrix[0][0];
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      uniform float uClock;
      varying vec2 q;
      varying vec3 vC;
      void main(){
        float r=length(q);
        float pulse=.78+.22*cos(uClock*5.);
        float ring=1.-smoothstep(0.,.058+fwidth(r),abs(r-.52));
        gl_FragColor=vec4(vC*(exp(-r*r*3.9)*.5+ring*.68)*pulse,1.);
      }`,
  }), 64, 4)

  const markers = batch(scene, quad, new T.ShaderMaterial({
    ...additive, uniforms: common, side: T.DoubleSide, forceSinglePass: true,
    vertexShader: `
      varying vec2 q;
      varying vec3 vC;
      varying float vType;
      void main(){
        q=position.xy;
        vC=instanceColor;
        vType=instanceMatrix[1][1];
        vec3 p=instanceMatrix[3].xyz;
        vec2 offset=position.xy*instanceMatrix[0][0];
        if(vType==1.) p.xy+=offset;
        else p.xz+=offset;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      uniform float uClock;
      varying vec2 q;
      varying vec3 vC;
      varying float vType;
      void main(){
        float r=length(q);
        float a=atan(q.y,q.x);
        float edge=abs(r-.8);
        float pulse=.7+.3*cos(uClock*4.);
        float energy=exp(-edge*56.)+.34*exp(-edge*11.);
        energy+=.49*exp(-abs(r-.718)*87.)*step(.04,sin(a*21.+uClock*.9));
        if(vType>2.) energy+=.51*exp(-abs(r-.27)*58.)+.67*exp(-r*11.);
        else if(r<.8) energy+=.104;
        gl_FragColor=vec4(vC*energy*(.74+.35*pulse),1.);
      }`,
  }), 96, 5)

  let serial = 0, last: string | null = null, active: readonly string[] = []
  let failed = false
  const nodes = new Map<string, T.Vector3>()
  const blue = new T.Color(.4, .92, 1)
  const red = new T.Color(1, .15, .21)
  function highlight(ids: readonly string[], trap: boolean) {
    active = ids
    failed = trap
    glyphs.count = 0
    for (const id of ids) {
      const point = nodes.get(id)
      if (point) stamp(glyphs, point, trap ? red : blue, trap ? .71 : .54)
      if (glyphs.count === 64) break
    }
    commit(glyphs)
    if (trap) common.uFault.value = 1
  }
  let pending: string | undefined
  function release() {
    if (pending) URL.revokeObjectURL(pending)
    pending = undefined
  }
  function setCircle(svg: string | null, positions: readonly [string, number, number][]) {
    if (last === svg) return
    release()
    last = svg
    const ticket = ++serial
    nodes.clear()
    seal.visible = false
    if (!svg) {
      highlight([], false)
      return
    }
    // Positions are taken directly from the validated layout used for this
    // texture. Imported SVG coordinates never enter the renderer.
    for (const [id, x, y] of positions) {
      nodes.set(id, new T.Vector3((x - 500) * DISC / 500, .023, (y - 500) * DISC / 500))
    }
    highlight(active, failed)
    const image = new Image()
    image.onload = () => {
      if (ticket !== serial) return
      release()
      tex.image = image
      tex.needsUpdate = true
      seal.visible = true
      common.uCast.value = Math.max(.45, common.uCast.value)
    }
    image.onerror = () => {
      if (ticket !== serial) return
      release()
      last = null
      report('当前符文图无法加载为三维投影，请重新编译。')
    }
    pending = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
    image.src = pending
  }
  return {
    setCircle, highlight,
    setMarkers(list: readonly ArenaMarker[]) {
      markers.count = 0
      for (const m of list) {
        const { x, y, z } = m.position
        stamp(markers, { x, y: Math.max(y, .033), z }, m.color, m.radius * 1.25, m.type === 'gate' ? 1 : m.type === 'zone' ? 2 : 3, 1)
        if (markers.count >= 96) break
      }
      commit(markers)
    },
    dispose() { serial++; release(); tex.dispose() },
  }
}
