import * as T from 'three'

// Compose in linear sRGB and apply the display transfer only once. A
// quarter-size outer glow keeps the points of light on the staff legible.
export function createGlow(renderer: T.WebGLRenderer, samples = 4) {
  const image = new T.WebGLRenderTarget(1, 1, { samples: Math.min(samples, renderer.capabilities.maxSamples) })
  const light = new T.WebGLRenderTarget(1, 1, { depthBuffer: false })
  const blur = light.clone()
  const plane = new T.PlaneGeometry(2, 2)
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, .1, 2)
  const texel = new T.Vector2()
  function makePass(fragmentShader: string, input: T.Texture) {
    return new T.ShaderMaterial({
      uniforms: { field: { value: input }, bloom: { value: light.texture }, texel: { value: texel } },
      vertexShader: 'varying vec2 coord; void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: 'varying vec2 coord; uniform sampler2D field, bloom; uniform vec2 texel;\n' + fragmentShader,
      depthTest: false, depthWrite: false,
    })
  }

  const bright = makePass(`
    vec3 lightAt(vec2 uv) {
      vec3 c=texture2D(field,uv).rgb;
      return c*smoothstep(.46,.97,dot(c,vec3(.25,.57,.18)));
    }
    void main() {
      vec2 d=texel*.25;
      gl_FragColor=vec4((lightAt(coord-d)+lightAt(coord+d)
          +lightAt(coord+vec2(d.x,-d.y))+lightAt(coord+vec2(-d.x,d.y)))*.25,1.);
    }
  `, image.texture)
  const gaussian = (dir: string, source: T.Texture) => makePass(`
    void main(){
      vec2 d=texel*${dir};
      vec3 c=texture2D(field,coord).rgb*.19648;
      c+=(texture2D(field,coord+1.41176*d).rgb+texture2D(field,coord-1.41176*d).rgb)*.29690;
      c+=(texture2D(field,coord+3.29411*d).rgb+texture2D(field,coord-3.29411*d).rgb)*.09447;
      c+=(texture2D(field,coord+5.17647*d).rgb+texture2D(field,coord-5.17647*d).rgb)*.01038;
      gl_FragColor=vec4(c,1.);
    }
  `, source)
  const x = gaussian('vec2(1.,0.)', light.texture), y = gaussian('vec2(0.,1.)', blur.texture)
  const final = makePass(`
    void main() {
      vec3 c=texture2D(field,coord).rgb;
      vec3 glow=texture2D(bloom,coord).rgb;
      c+=.37*glow*(1.-.9*c);
      vec2 uv=coord-.5;
      c*=1.025-.38*dot(uv,uv);
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }
  `, image.texture)
  const quad = new T.Mesh(plane, bright)
  quad.frustumCulled = false
  function pass(material: T.ShaderMaterial, target: T.WebGLRenderTarget | null) {
    renderer.setRenderTarget(target)
    quad.material = material
    renderer.render(quad, camera)
  }
  return {
    resize(width: number, height: number) {
      image.setSize(width, height)
      const w = Math.max(1, Math.round(width / 4)), h = Math.max(1, Math.round(height / 4))
      texel.set(1 / w, 1 / h)
      light.setSize(w, h)
      blur.setSize(w, h)
    },
    draw(scene: T.Scene, view: T.PerspectiveCamera) {
      renderer.setRenderTarget(image)
      renderer.render(scene, view)
      pass(bright, light)
      pass(x, blur)
      pass(y, light)
      pass(final, null)
    },
    dispose() {
      for (const item of [plane, image, light, blur, bright, x, y, final]) item.dispose()
    },
  }
}
