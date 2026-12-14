import * as T from 'three'
import type { Daylight } from '../village/daylight'
import { type Point, sin, cos, tau } from './atelier'

/** Keep the portrait legible in the sun and in alleys. Palette, rim light and
 *  the warm key follow the village sky. The staff casts a local secondary light. */
export function illustration(matrices: T.Matrix4[], crystal: T.Vector3, flash: T.IUniform<number>,
  tint: T.IUniform<T.Matrix3>, light?: Daylight) {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { joints: { value: matrices }, crystal: { value: crystal }, flash, tint,
      uKey: light?.uKey ?? { value: new T.Vector3(-.62, .78, -.45) },
      uAmbient: light?.uAmbient ?? { value: new T.Color() }, uCover: light?.uCover ?? { value: 0 } },
    vertexShader: /* glsl */`
      attribute vec4 pigment;
      attribute vec3 rig;
      uniform mat4 joints[${matrices.length}];
      uniform vec3 crystal;
      varying vec3 N, V;
      varying vec4 dye;
      varying float energy;
      void main() {
        mat4 a = joints[int(rig.x)], b = joints[int(rig.y)];
        mat4 pose = a * (1.-rig.z) + b * rig.z;
        vec3 p = (pose * vec4(position,1.)).xyz;
        vec4 world = modelMatrix * vec4(p,1.);
        N = mat3(modelMatrix) * mat3(pose) * normal;
        V = cameraPosition - world.xyz;
        dye = pigment;
        vec3 d = p - crystal;
        energy = 1. / (1. + 15. * dot(d,d));
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */`
      varying vec3 N, V;
      varying vec4 dye;
      varying float energy;
      uniform float flash;
      uniform vec3 uKey,uAmbient;
      uniform float uCover;
      uniform mat3 tint;
      void main() {
        vec3 n = normalize(N) * (gl_FrontFacing ? 1. : -1.);
        vec3 v = normalize(V), key = normalize(uKey);
        float l = dot(n,key), nv = max(0., dot(n,v));
        float tier = smoothstep(-.08,.04,l);
        float bounce = smoothstep(-.45,.68,n.y);
        float edge = smoothstep(.62,.94,1.-nv);
        vec3 light = mix(vec3(.53,.49,.68),vec3(.68,.71,.94),bounce);
        light += (tier * vec3(.24,.17,.08) + max(l,0.) * vec3(.27,.2,.11)) * (1.-.65*uCover);
        vec3 col = dye.rgb * light;
        vec3 rim = mix(vec3(.29,.46,.95),vec3(1.,.68,.34),smoothstep(-.2,.42,l));
        if (dye.w < .5) {
          col += (edge*.23 + .052*pow(1.-nv,2.)) * rim;
        } else if (dye.w < 1.5) {
          float glint = pow(max(0.,dot(n,normalize(v+key))),13.);
          col = col*1.12 + vec3(1.,.79,.42) * (.45*edge + glint);
        } else if (dye.w < 2.5) {
          float highlight = 1.-smoothstep(.01,.08,abs(n.y-.14));
          col += highlight * vec3(.12,.115,.19) + rim*edge*.36;
        } else if (dye.w < 3.5) {
          col = dye.rgb * (.88 + .13*tier);
        } else if (dye.w < 4.5) {
          float gleam = pow(abs(dot(n,normalize(v+key))),7.);
          col = dye.rgb * (1.02+.92*flash) + (gleam+.36*edge)*vec3(.55,1.,1.);
        } else {
          col = dye.rgb * (1.25 + flash);
        }
        if(dye.w<3.5) col *= mix(vec3(1.),uAmbient,.56);
        col += energy * (tint * vec3(.055,.54,.85)) * (.13+.67*flash);
        gl_FragColor = vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
}

export function crystalGlow(flash: T.IUniform<number>, tint: T.IUniform<T.Matrix3>) {
  // The inner stone belongs to the opaque mesh. Draw its translucent outer
  // facets and the camera-facing halo together, so the far ring shows through.
  const geometry = new T.BufferGeometry()
  const points = [
    -.355, -.355, 0, .355, -.355, 0, .355, .355, 0,
    -.355, -.355, 0, .355, .355, 0, -.355, .355, 0,
  ]
  const shell = (i: number, y: number): Point => {
    const a = (i + .31) * tau / 6
    return [.069 * sin(a), y, .069 * cos(a)]
  }
  for (let i = 0; i < 6; i++) {
    const a = shell(i, -.027), b = shell(i + 1, -.027)
    const c = shell(i + 1, .027), d = shell(i, .027)
    points.push(0, -.125, 0, ...b, ...a, ...a, ...b, ...c, ...a, ...c, ...d, ...d, ...c, 0, .125, 0)
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.computeVertexNormals()
  const glow = new T.Mesh(geometry, new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    uniforms: { flash, tint },
    vertexShader: /* glsl */`
      varying vec2 p;
      varying vec3 glass;
      uniform float flash;
      void main() {
        p = position.xy / .355;
        vec4 pos = modelViewMatrix[3];
        if (abs(position.x) > .3) {
          glass = vec3(0.);
          pos.xy += position.xy * (.86 + flash*.38);
          pos.z += .076;
        } else {
          glass = normalMatrix * normal;
          pos = modelViewMatrix * vec4(position,1.);
        }
        gl_Position = projectionMatrix * pos;
      }
    `,
    fragmentShader: /* glsl */`
      varying vec2 p;
      varying vec3 glass;
      uniform float flash;
      uniform mat3 tint;
      void main() {
        if(dot(glass,glass)>.5) {
          float edge = 1. - abs(glass.z);
          float glint = pow(max(0.,dot(glass,vec3(-.52,.64,.565))),8.);
          vec3 hue = mix(vec3(.06,.91,1.),vec3(.28,.56,1.),.5-.5*glass.y);
          gl_FragColor = vec4(tint*hue+glint,.4+.39*edge+.19*flash);
        } else {
          float r = dot(p,p);
          float a = exp(-10.*r)*.32+exp(-52.*r)*.47;
          a += flash*exp(-14.*abs(p.x*p.y)*65.)*exp(-3.*r);
          gl_FragColor = vec4(tint*vec3(.23,.9,1.), a*(.38+.69*flash));
        }
        #include <colorspace_fragment>
      }
    `,
  }))
  glow.renderOrder = 3
  return glow
}

export function contactShadow(feet: T.Vector3[], light?: Daylight) {
  const shadow = new T.Mesh(new T.PlaneGeometry(7, 7, 14, 14).rotateX(-Math.PI / 2),
    new T.ShaderMaterial({
      uniforms: { feet: { value: feet }, uSun: light?.uSun ?? { value: new T.Vector3() },
        uDirect: light?.uDirect ?? { value: 0 } },
      transparent: true, depthWrite: false,
      vertexShader: /* glsl */`
        uniform vec3 uSun;
        varying vec2 p,projection;
        void main() {
          p = position.xz;
          projection = -(uSun*mat3(modelMatrix)).xz * (1.5/max(.52,uSun.y));
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
        }
      `,
      fragmentShader: /* glsl */`
        varying vec2 p,projection;
        uniform float uDirect;
        uniform vec3 feet[2];
        void main() {
          float opacity = exp(-dot(p,p)*4.1)*.39;
          float t=clamp(dot(p,projection)/max(.001,dot(projection,projection)),0.,1.);
          vec2 q=p-projection*t;
          opacity+=uDirect*.46*exp(-dot(q,q)*mix(19.,9.,t));
          for(int i=0;i<2;i++) {
            vec2 d = (p-feet[i].xz+vec2(0.,.048))*vec2(10.,6.1);
            opacity += exp(-dot(d,d)-max(feet[i].y-.095,0.)*8.)*.59;
          }
          gl_FragColor = vec4(.024,.012,.066,min(.83,opacity));
          #include <colorspace_fragment>
        }
      `,
    }))
  shadow.position.y = .011
  return shadow
}
