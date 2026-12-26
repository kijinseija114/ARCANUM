import * as T from 'three'

/** Reuse the skinned geometry, morph weights and depth of the colour pass.
 * Back faces expand in view space by a world-space width capped in pixels.
 * The transparent queue runs after the opaque body and before the face cards. */
export function studioOutline(part: T.SkinnedMesh, surface: T.MeshStandardMaterial) {
  if (!surface.map || /hitomi|sirome|eyeline|mayuge|noseline/.test(part.name)) {
    part.renderOrder = 2
    return
  }
  const ink = surface.userData.kksSurface?.line
  const skin = /face_|body/.test(part.name)
  const colour = ink ? new T.Color().fromArray(ink).convertSRGBToLinear() :
    new T.Color(skin ? 0x985458 : 0x382a49)
  const screen = new T.Vector4()
  const outline = new T.ShaderMaterial({
    side: T.BackSide, transparent: true, depthWrite: false,
    uniforms: {
      resolution: { value: 1 }, ink: { value: colour }, map: { value: surface.map },
      cutoff: { value: surface.alphaTest }, opacity: { value: skin ? .68 : .83 },
    },
    vertexShader: /* glsl */`
      #include <common>
      #include <morphtarget_pars_vertex>
      #include <skinning_pars_vertex>
      uniform float resolution;
      varying vec2 tex;
      varying float fade;
      void main() {
        #include <beginnormal_vertex>
        #include <morphnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        #include <morphtarget_vertex>
        #include <skinning_vertex>
        vec4 p = modelViewMatrix * vec4(transformed,1.);
        float ppm = .5 * projectionMatrix[1][1] * resolution / max(.01, -p.z);
        fade = smoothstep(105.,500.,ppm);
        float width = clamp(.00072*ppm,.52,1.2) / max(1.,ppm);
        p.xyz += width * normalize(normalMatrix*objectNormal);
        p.z -= .00035;
        gl_Position = projectionMatrix * p;
        tex = uv;
      }
    `,
    fragmentShader: /* glsl */`
      uniform sampler2D map;
      uniform vec3 ink;
      uniform float cutoff, opacity;
      varying float fade;
      varying vec2 tex;
      void main() {
        if (fade < .01 || texture2D(map,tex).a < cutoff) discard;
        gl_FragColor = vec4(ink,opacity*fade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  outline.onBeforeRender = renderer => {
    outline.uniforms.resolution.value = renderer.getCurrentViewport(screen).w
  }
  // KKBP export has exactly one material per mesh. Both groups reference
  // the same index buffer, so there is no second skeleton or collision mesh.
  const count = part.geometry.index?.count ?? part.geometry.getAttribute('position').count
  part.geometry.clearGroups()
  part.geometry.addGroup(0, count, 0)
  part.geometry.addGroup(0, count, 1)
  part.material = [surface, outline]
}
