import * as T from 'three'
import { TAU } from './shared'

// All fittings share a single indexed mesh. Local coordinates are multiples of
// the inner half extent. The pressure gauge and wheel carry their own pivots.
export function chamberGeometry() {
  const xyz: number[] = [], normals: number[] = [], alloy: number[] = [], indices: number[] = []
  const brass = 0xe6a34b, dark = 0x30425a, silver = 0x96bdc5, red = 0xd43623
  const v = new T.Vector3(), matrix = new T.Matrix4(), normal = new T.Matrix3()
  const tint = new T.Color()
  function part(geo: T.BufferGeometry, color: number, x: number, y: number, z: number,
    rx = 0, ry = 0, rz = 0, mode = 0) {
    const p = geo.getAttribute('position'), n = geo.getAttribute('normal')
    const first = xyz.length / 3
    matrix.makeRotationFromEuler(new T.Euler(rx, ry, rz)).setPosition(x, y, z)
    normal.getNormalMatrix(matrix)
    tint.setHex(color)
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(matrix).toArray(xyz, xyz.length)
      v.fromBufferAttribute(n, i).applyNormalMatrix(normal).toArray(normals, normals.length)
      alloy.push(tint.r, tint.g, tint.b, mode)
    }
    for (let i = 0; i < (geo.index?.count ?? p.count); i++) indices.push(first + (geo.index?.getX(i) ?? i))
    geo.dispose()
  }
  const signs = [-1, 1]
  for (const x of signs) for (const z of signs) {
    part(new T.CylinderGeometry(.069, .069, 2, 8), dark, x, 0, z)
    part(new T.CylinderGeometry(.019, .019, 1.86, 6), brass, x * 1.049, 0, z * 1.049)
    for (const y of signs) {
      part(new T.BoxGeometry(.212, .226, .212), dark, x, y * .95, z)
      part(new T.CylinderGeometry(.059, .059, .041, 6), brass, x, y * .95, z * 1.112, Math.PI / 2)
      part(new T.CylinderGeometry(.089, .089, .08, 8), brass, x, y * .792, z)
    }
  }
  for (const sign of signs) for (const y of signs) {
    part(new T.BoxGeometry(2, .102, .112), dark, 0, y, sign)
    part(new T.BoxGeometry(.112, .102, 2), dark, sign, y, 0)
    part(new T.BoxGeometry(1.84, .039, .13), brass, 0, y * .965, sign)
    part(new T.BoxGeometry(.13, .039, 1.84), brass, sign, y * .965, 0)
    part(new T.BoxGeometry(1.86, .022, .04), silver, 0, y * .903, sign)
    part(new T.BoxGeometry(.04, .022, 1.86), silver, sign, y * .903, 0)
  }
  // Round dial with rolled bezel, set into the front right corner.
  part(new T.CylinderGeometry(.338, .32, .162, 32), dark, .575, .565, 1.065, Math.PI / 2, 0, 0, 3)
  part(new T.TorusGeometry(.31, .041, 8, 32), brass, .575, .565, 1.148, 0, 0, 0, 3)
  part(new T.CircleGeometry(.282, 40), silver, .575, .565, 1.154, 0, 0, 0, 1)
  // A hollow riser and a red handwheel with a single brass position marker.
  part(new T.BoxGeometry(1.12, .084, 1.12), dark, 0, 1.027, 0, 0, 0, 0, 4)
  for (const x of signs) for (const z of signs)
    part(new T.CylinderGeometry(.057, .057, .032, 6), brass, .446 * x, 1.082, .446 * z, 0, 0, 0, 4)
  for (const [r, h, y, color] of [[.329, .08, 1.035, dark], [.268, .05, 1.099, brass],
    [.171, .064, 1.154, silver], [.112, .338, 1.31, dark], [.15, .044, 1.226, brass],
    [.15, .05, 1.417, brass], [.091, .022, 1.482, 0x09182b]]) {
    part(new T.CylinderGeometry(r, r, h, 24), color, 0, y, 0, 0, 0, 0, 4)
  }
  part(new T.TorusGeometry(.346, .046, 8, 32), red, 0, 1.32, 0, Math.PI / 2, 0, 0, 2)
  for (let i = 0; i < 5; i++) {
    const a = TAU * i / 5
    part(new T.BoxGeometry(.259, .05, .062), i ? red : brass, .222 * Math.cos(a), 1.32,
      -.222 * Math.sin(a), 0, a, 0, 2)
  }
  const geometry = new T.BufferGeometry()
  geometry.setIndex(indices)
  geometry.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('alloy', new T.Float32BufferAttribute(alloy, 4))
  return geometry
}

export const chamberVertex = /* glsl */`
  attribute vec4 alloy;
  varying vec4 finish;
  varying vec3 state, N, P;
  varying vec2 dial;
  void main(){
    state=instanceColor;
    finish=alloy;
    // The solver supplies a separate moving lid after the shell fails.
    if(state.z>.5 && (alloy.w==2. || alloy.w==4.)){
      gl_Position=vec4(2.,2.,2.,1.);
      return;
    }
    vec3 p=position, n=normal;
    dial=(p.xy-vec2(.575,.565))/.282;
    mat3 m=mat3(instanceMatrix);
    if(alloy.w==2.){
      float angle=state.y*4.4;
      mat2 rot=mat2(cos(angle),sin(angle),-sin(angle),cos(angle));
      p.xz=rot*p.xz;
      n.xz=rot*n.xz;
      p.y+=.065*state.y;
    }
    // Keep the gauge circular on tall or elongated chambers.
    if(alloy.w==1. || alloy.w==3.){
      vec2 wh=vec2(length(m[0]),length(m[1]));
      p.xy=vec2(.575,.565)+(p.xy-vec2(.575,.565))*min(wh.x,wh.y)/wh;
    }
    N=normalize(m*(n/vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]))));
    P=(instanceMatrix*vec4(p,1.)).xyz;
    gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
  }
`

export const chamberFragment = /* glsl */`
  varying vec4 finish;
  varying vec3 state, N, P;
  varying vec2 dial;
  vec3 gauge(){
    float r=length(dial);
    float a=atan(dial.x,dial.y)/4.712389+.5;
    float major=1.-smoothstep(.036,.093,abs(fract(a*4.+.5)-.5));
    float tick=1.-smoothstep(.085,.18,abs(fract(a*20.+.5)-.5));
    vec3 ink=vec3(.014,.031,.057);
    vec3 paper=vec3(.96,.828,.61);
    if(a>-.005 && a<1.005){
      vec3 arc=a>.79?vec3(.89,.036,.012):a>.59?vec3(.97,.44,.013):vec3(.009,.38,.37);
      paper=mix(paper,arc,smoothstep(.76,.79,r));
      paper=mix(paper,ink,max(tick*step(.71,r),major*step(.55,r)));
    }
    float phi=(clamp(state.x,0.,1.)-.5)*4.712389;
    vec2 d=vec2(sin(phi),cos(phi));
    float dist=length(dial-d*clamp(dot(d,dial),-.18,.78));
    paper=mix(paper,ink,1.-smoothstep(.055,.077,dist));
    paper=mix(paper,vec3(1.,.052,.009),1.-smoothstep(.014,.039,dist));
    return mix(ink,paper,smoothstep(.086,.135,r));
  }
  void main(){
    vec3 color;
    if(finish.w>.5 && finish.w<1.5) color=gauge();
    else{
      vec3 n=normalize(N), v=normalize(cameraPosition-P);
      vec3 l=normalize(vec3(-.38,.86,.61)), h=normalize(v+l);
      float key=max(0.,dot(n,l));
      float spec=pow(max(0.,dot(n,h)),32.);
      float rim=pow(clamp(1.-dot(n,v),0.,1.),3.);
      vec3 reflection=reflect(-v,n);
      float horizon=exp(-abs(reflection.y-.18)*5.);
      color=finish.rgb*(.42+.59*key+.47*horizon)+vec3(.92,.85,.79)*spec+.24*rim;
      color+=vec3(.31,.021,.006)*smoothstep(.72,1.,state.x);
      if(state.z>.5) color*=.47;
    }
    #ifdef WORKSHOP
      color=sqrt(color);
    #endif
    gl_FragColor=vec4(color,1.);
    #include <colorspace_fragment>
  }
`

export const glassVertex = /* glsl */`
  varying vec3 N, P, state;
  varying vec2 pane;
  void main(){
    state=instanceColor;
    N=normalize(mat3(instanceMatrix)*normal);
    P=(instanceMatrix*vec4(position,1.)).xyz;
    pane=uv*2.-1.;
    gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
  }
`

export const glassFragment = /* glsl */`
  varying vec3 N, P, state;
  varying vec2 pane;
  uniform float seconds;
  void main(){
    vec3 v=normalize(cameraPosition-P);
    float edge=max(abs(pane.x),abs(pane.y));
    float rim=pow(1.-abs(dot(v,N)),2.);
    // A loaded pane bends its reflected highlight before any fracture.
    // Boiler glass uses the positive flag for a hole, windows the negative
    // fraction of remaining strength carried by the most loaded strip.
    float strain=smoothstep(.19,.98,-state.z);
    float bow=(1.-pane.x*pane.x)*(1.-pane.y*pane.y)*strain;
    float glint=smoothstep(.84,.99,sin(pane.x*4.+pane.y*2.7+v.x*6.+bow*5.2))*(.09+.22*strain);
    float f=.57+.23*sin(5.*P.x+P.z*4.+seconds*1.4)+.16*sin(12.*P.y-seconds*1.7);
    float fog=state.x*f*smoothstep(-.91,.86,pane.y);
    vec3 color=mix(vec3(.086,.49,.65),vec3(.8,.93,1.),clamp(fog+glint*6.+rim,0.,1.));
    float alpha=.055+.21*rim+.27*smoothstep(.75,.96,edge)+glint+.5*fog;
    vec2 q=pane-vec2(.17,-.16);
    float a=atan(q.y,q.x);
    float split=length(q)+sin(7.*a)*.108+cos(13.*a)*.054;
    float seam=abs(sin(a*6.+split*1.4+.11*sin(40.*split)));
    float damage=smoothstep(.16,.87,state.y);
    if(state.z<0.) damage=max(damage,smoothstep(.00017,.0023,state.y)*smoothstep(.72,.95,-state.z));
    float cracks=(1.-smoothstep(.012,.074+min(.06,fwidth(seam)*.17),seam))*damage;
    if(state.z>.5){
      if(split<.77) discard;
      cracks=max(cracks,1.-smoothstep(.77,.83,split));
    }
    color=mix(color,vec3(.83,.97,1.),cracks);
    #ifdef WORKSHOP
      color=sqrt(color);
    #endif
    gl_FragColor=vec4(color,clamp(alpha+.71*cracks,0.,.93));
    #include <colorspace_fragment>
  }
`
