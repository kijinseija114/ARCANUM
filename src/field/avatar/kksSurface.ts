import * as T from 'three'
import type { Daylight } from '../village/daylight'
import type { PaintArea } from './wardrobe'

export interface KksLight {
  light?: Daylight
  flash: T.IUniform<number>
  tip: T.Vector3
  tint: T.IUniform<T.Matrix3>
}
interface EyeProfile {
  pupilScale: number[]
  pupilOffset: number[]
  highlightUpOffset: number[]
  highlightDownOffset: number[]
  highlightUpColor: number[]
  highlightDownColor: number[]
  eyeRotation: number[]
}
interface Portrait {
  fringe: T.IUniform<T.Texture>
  lids: T.IUniform<T.Texture>
  sun: T.IUniform<T.Vector3>
  gaze: T.IUniform<T.Vector4>
  brim: T.IUniform<T.Vector4>
  toHead: T.IUniform<T.Quaternion>
}
interface Surface {
  root?: number[]
  tips?: number[]
  tint?: number[]
  shade?: number[]
  detail?: number
  hair?: number
  lashShadow?: number
}

interface Dyes extends T.IUniform<number> {
  fabric: T.IUniform<number>
  hosiery?: T.IUniform<number>
  panels?: Partial<Record<PaintArea,T.IUniform<number>>>
}
export function paintArea(name: string): PaintArea | undefined {
  if (/top_jacket.*_11124$/.test(name)) return 'upper'
  if (/top_jacket|astral_train/.test(name)) return 'hem'
  if (name.includes('bot_skirt')) return 'skirt'
  if (name.includes('top_inner')) return 'lining'
  if (name.includes('gloves')) return 'cuffs'
  if (name.includes('acs_m_ribon01_7474')) return 'collar'
  if (name.includes('shoes')) return 'boots'
  if (name.includes('body')) return 'hosiery'
}

// Keep Three's skinning, morph targets, fog and colour pipeline. The local
// MotionQA layers are already painted, so direct PBR lighting would apply a
// second cast shadow over the eyes, nostrils and the backs of hair cards.
export function paintKks(mat: T.MeshStandardMaterial, name: string, layers: T.Texture[],
  { light, flash, tip, tint }: KksLight, eyes?: EyeProfile,
  dye: Dyes = { value: 0, fabric: { value: 0 } }, portrait?: Portrait, cap?: T.Vector4) {
  const iris = name.includes('hitomi') && layers.length ? (name.endsWith('_B') ? 1 : -1) : 0
  const side = iris > 0 ? 2 : 0
  const elaina = name.startsWith('Elaina__')
  const studio = elaina && layers.length > 3
  const surface: Surface = mat.userData.kksSurface ?? {}
  const color = (values: number[] | undefined, fallback: number) =>
    values ? new T.Color().fromArray(values).convertSRGBToLinear() : new T.Color(fallback)
  const detail = surface.detail === undefined ? undefined : layers[surface.detail]
  const hair = surface.hair === undefined ? undefined : layers[surface.hair]
  const lash = surface.lashShadow === undefined ? undefined : layers[surface.lashShadow]
  const transform = eyes ? new T.Vector4(eyes.pupilScale[side], eyes.pupilScale[side + 1],
    eyes.pupilOffset[side], eyes.pupilOffset[side + 1]) :
    new T.Vector4(1.268, 1.268, -.134 + .00258194 * iris, -.11291365)
  const highlights = eyes ? new T.Vector4(eyes.highlightUpOffset[side], eyes.highlightUpOffset[side + 1],
    eyes.highlightDownOffset[side], eyes.highlightDownOffset[side + 1]) :
    new T.Vector4(transform.z + .016, transform.w + .006, transform.z + .004, transform.w)
  const face = name.includes('face_')
  const kind = face ? 0 : name.includes('body') ? 1 : /hair(?!_[bs]_ribon)|ahoge/i.test(name) ? 2 :
    /shoes/i.test(name) ? 4 : /hitomi|sirome|eyeline|mayuge|noseline/.test(name) ? 5 : 3
  const nose = name.includes('noseline')
  const fine = nose || (studio && /eyeline|mayuge/.test(name))
  const area = elaina ? paintArea(name) : undefined
  const fabric = area ? dye.panels?.[area] ?? dye.fabric : dye.fabric
  const right = area === 'cuffs' ? 'staffCuff' : area === 'boots' ? 'rightBoot' : undefined
  const garment = !area || kind === 1 ? 0 : area === 'collar' ? 6 : name.includes('astral_train') ? 5 :
    area === 'boots' ? 4 : area === 'cuffs' ? 3 : area === 'lining' ? 2 : 1
  const facial = !!portrait && (face || kind === 5)
  const tailored = elaina && (kind === 1 || garment > 0)
  if (mat.transparent) {
    mat.transparent = fine
    // The coordinate masks out the lower jacket panel. Its compressed
    // alpha leaves a dotted second hem when sampled from distant mips.
    mat.alphaTest = fine ? 0 : name.endsWith('_11134') ? .66 : .4
    mat.depthWrite = !fine
    mat.forceSinglePass = true
  }
  if (surface.tint) {
    mat.color.copy(color(surface.tint, 0xffffff))
    if (name.includes('eyeline')) mat.color.multiplyScalar(facial ? .34 : .44)
    if (name.includes('mayuge')) mat.color.multiplyScalar(facial ? .56 : .76)
  }
  if (!elaina && name.includes('mayuge')) mat.color.setHex(0x281e28)
  if (!elaina && name.includes('eyeline')) mat.color.setHex(0x3f3b41)
  mat.side = T.DoubleSide
  mat.customProgramCacheKey = () => hair ? 'kks-crown' : facial ? 'kks-portrait' : tailored ? 'kks-tailor' : 'kks-studio'
  mat.onBeforeCompile = shader => {
    if (facial || tailored) shader.vertexShader = 'varying vec3 rest;\n' +
      shader.vertexShader.replace('#include <morphtarget_vertex>',
        '#include <morphtarget_vertex>\n rest=transformed;')
    if (hair) shader.vertexShader =
      '#ifndef USE_UV1\nattribute vec2 uv1;\n#endif\nvarying vec2 crown;\n' +
      shader.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n crown=uv1;')
    Object.assign(shader.uniforms, {
      ...(facial ? { ...portrait, nose: { value: nose }, eyeWhite: { value: name.includes('sirome') },
        cap: { value: cap ?? new T.Vector4(0,0,0,0) }, direct: light?.uDirect ?? { value: 1 } } : {}),
      kind: { value: kind }, iris: { value: iris }, hasLayers: { value: !!layers.length },
      silver: { value: elaina }, pupil: { value: transform }, highlights: { value: highlights },
      glints: { value: eyes ? new T.Vector3(eyes.eyeRotation[side / 2], eyes.highlightUpColor[3],
        eyes.highlightDownColor[3]) : new T.Vector3(-.04053668 * iris, .86, .48125) },
      studio: { value: studio }, hasDetail: { value: !!detail }, lash: { value: !!lash },
      dye: area === 'hosiery' ? dye.hosiery ?? dye : dye, garment: { value: garment },
      baseFabric: fabric, rightFabric: right ? dye.panels?.[right] ?? fabric : fabric,
      detail: { value: detail ?? layers[0] ?? mat.map }, upper: { value: layers[1] ?? mat.map },
      pattern: { value: hair ?? lash ?? mat.map },
      roots: { value: color(surface.root, 0xebe1e3) }, ends: { value: color(surface.tips, 0xfff8f8) },
      shade: { value: color(surface.shade, 0xc9def9) },
      lower: { value: layers[2] ?? mat.map }, tip: { value: tip }, flash, tint,
      key: light?.uKey ?? { value: new T.Vector3(-.6, .6, -.5) },
      ambient: light?.uAmbient ?? { value: new T.Color() },
    })
    shader.fragmentShader = (hair ? '#define KKS_CROWN\nvarying vec2 crown;\n' :
      facial ? '#define KKS_FACE\nvarying vec3 rest;\n' :
      tailored ? '#define KKS_CLOTH\nvarying vec3 rest;\n' : '') + /* glsl */`
      #include <common>
      #include <fog_pars_fragment>
      #include <alphatest_pars_fragment>
      varying vec2 vMapUv;
      varying vec3 vViewPosition, vNormal;
      uniform vec3 diffuse, key, ambient, tip;
      uniform float kind, iris, flash;
      uniform float dye, garment, baseFabric, rightFabric;
      uniform bool hasLayers, silver;
      uniform bool studio, hasDetail, lash;
      uniform vec3 roots, ends, shade;
      uniform vec4 pupil, highlights;
      uniform vec3 glints;
      uniform mat3 tint;
      uniform sampler2D map, detail, upper, lower, pattern;

      #ifdef KKS_FACE
        uniform vec4 gaze;
        uniform vec4 brim;
        uniform vec4 toHead;
        uniform vec4 cap;
        uniform float direct;
        uniform vec3 sun;
        uniform sampler2D fringe, lids;
        uniform bool nose, eyeWhite;
        // Project the light-view half vector onto an ellipsoidal cap.
        // Integrate the small highlight over a pixel in distant views.
        float reflection(vec3 halfway, float radius) {
          vec3 h = halfway + 2.*cross(toHead.xyz,cross(toHead.xyz,halfway)+toHead.w*halfway);
          vec2 offset = (rest.xy-cap.xy)/max(cap.zw,vec2(.0001)) - .71*h.xy;
          float d = length(offset);
          float aa = max(.01,.58*fwidth(d));
          float area = min(1.,radius/aa);
          return (1.-smoothstep(radius-aa,radius+aa,d))*area*area*smoothstep(.3,.83,h.z);
        }
        // Head-space sun plus soft fill. Compare depth before smoothing the
        // edge to keep strands behind the cheeks from darkening the cheek.
        float cover(vec2 uv) {
          float z = texture2D(fringe,uv).r * .1275;
          return smoothstep(.001,.008,z-rest.z);
        }
        float bangs() {
          vec2 dst = rest.xy + vec2(.009*sun.x,.007+.005*sun.y);
          vec2 uv = (dst-vec2(-.12,1.36))/.24;
          vec2 h = vec2(.005,0.);
          float shade = .4*cover(uv)+.15*(cover(uv-h.xy)+cover(uv+h.xy)+cover(uv-h.yx)+cover(uv+h.yx));
          return shade*smoothstep(.006,.04,rest.z)*smoothstep(1.393,1.452,rest.y);
        }
        // Trace the key light to an elliptical disc in head space. The
        // disc uses the fitted rim's centre, tilt and radii. Soft edges
        // stand in for the wizard hat's scallops and the helm's trim.
        float hatShadow() {
          if (brim.w < .5 || sun.y < .02) return 0.;
          bool wizard = brim.w < 1.5;
          vec3 p = rest - brim.xyz;
          vec2 radius = wizard ? vec2(.257,.229) : vec2(.131,.143);
          float slope = wizard ? .09 : 0.;
          float height = wizard ? .146 : .115;
          float t = (height-p.y+slope*p.z)/max(.01,sun.y-slope*sun.z);
          vec2 hit = p.xz + max(t,0.)*sun.xz;
          float d = length(hit/radius);
          return smoothstep(.02,.17,sun.y) * (1.-smoothstep(.84,1.11,d));
        }
      #endif

      #ifdef KKS_CLOTH
        vec3 pigment(vec3 colour, float fabric) {
          vec3 hue = fabric<1.5 ? vec3(2.6,.32,.63) : fabric<2.5 ? vec3(.93,.56,2.7) : vec3(.14,1.23,.84);
          float lum = dot(colour,vec3(.21,.72,.07));
          float strength = 1.-.81*smoothstep(.07,.65,lum);
          vec3 lace = mix(vec3(.77),hue,.12);
          return mix(lace*lum,hue*lum,strength);
        }
        // In bind-space metres. A projected pixel footprint softens the
        // braid on long shots without letting it swim over moving folds.
        float braid(float distance, float width) {
          float aa = max(.00045,.5*fwidth(distance));
          return (1.-smoothstep(width-aa,width+aa,abs(distance))) * min(1., width/aa);
        }
      #endif

      vec4 irisLayer(vec2 uv) {
        // Texture V is flipped by the glTF exporter relative to Studio.
        vec2 base = vec2(uv.x,1.-uv.y);
        #ifdef KKS_FACE
          base -= gaze.xy;
          base = (base-.5)*(1.+.045*gaze.z)+.5;
        #endif
        float a = glints.x;
        vec2 centre = mat2(cos(a),sin(a),-sin(a),cos(a))*(base-.5)+.5;
        vec2 src = centre*pupil.xy+pupil.zw;
        vec4 c = texture2D(map,clamp(vec2(src.x,1.-src.y),.001,.999));
        if (studio) {
          // Restore the violet contrast of the painted source without
          // applying its pre-light pass to the transparent highlights.
          c.rgb = pow(c.rgb,vec3(1.29,1.55,1.13));
          c.rgb *= mix(vec3(1.,.98,1.),vec3(.57,.51,.74),smoothstep(.5,.76,base.y));
        }
        vec4 glint = base.xyxy*pupil.xyxy+highlights;
        glint.yw = 1.-glint.yw;
        float hi = texture2D(upper,clamp(glint.xy,0.,1.)).a;
        float lo = texture2D(lower,clamp(glint.zw,0.,1.)).a;
        c.rgb = mix(mix(c.rgb,silver ? vec3(1.) : vec3(1.,.89,.79),glints.y*hi),vec3(1.),glints.z*lo);
        return c;
      }

      void main() {
        float fabric = baseFabric;
        #ifdef KKS_CLOTH
          // Outfit 04 has both sleeves and both shoes on shared meshes.
          // The staff side remains -X in bind space even with crossed arms.
          if (rest.x<0.) fabric = rightFabric;
        #endif
        vec4 diffuseColor = iris==0. ? texture2D(map,vMapUv) : irisLayer(vMapUv);
        #include <alphatest_fragment>
        vec3 c = diffuseColor.rgb*diffuse;
        #ifdef KKS_FACE
          float exposed = 0.;
          if (nose) {
            // Preserve the nose tip's bright texels when tinting the line.
            float gleam = smoothstep(.38,.88,c.r);
            c = mix(c,vec3(.55,.21,.17),.53*(1.-gleam));
            diffuseColor.a *= mix(.8,.93,gleam);
          }
          if (iris!=0. || eyeWhite) {
            // Read the same lid in bind-space for white and iris. Their
            // atlas coordinates differ, and only the white has a Blink.
            vec2 lidUV = vec2((rest.x+.064)/.128,(16.*gaze.w+.5)/17.);
            vec2 band = 1.418 + .056*texture2D(lids,lidUV).rg;
            float aperture = band.y-band.x;
            float below = band.y-rest.y;
            float above = rest.y-band.x;
            float h = vMapUv.y;
            float px = max(.00017,fwidth(above));
            if (aperture>.001) {
              h = clamp(below/aperture,0.,1.);
              float shade = smoothstep(.001,.013,below);
              c *= mix(vec3(.57,.49,.67),vec3(1.),shade);
              // Occlusion increases at the corners as the lids converge.
              // The iris card has no Blink morph of its own.
              exposed = smoothstep(.0002,.002+px,min(below,above));
              if (eyeWhite) {
                float centre = smoothstep(.002,.029,aperture);
                c *= mix(vec3(.76,.60,.65),vec3(.96,.94,1.),centre);
              }
              // The moist lower margin catches a narrow strip of light.
              // Suppress it on distant shots instead of aliasing a line.
              float wet = 1.-smoothstep(.0002,.0006+px,abs(above-.0014));
              c += vec3(.15,.13,.16)*wet*min(1.,.00075/px)*(1.-gaze.w);
            }
            if (iris!=0.) {
              // Keep the authored glints and light the lower iris.
              float arc = smoothstep(.48,.69,h)*(1.-smoothstep(.78,.96,h));
              c += vec3(.026,.012,.041)*arc*(1.-gaze.w)*(1.-c);
            }
          }
        #endif
        if (lash) {
          vec4 kage = texture2D(pattern,vMapUv);
          float weight = .12*kage.a*(1.-diffuseColor.a);
          float total = diffuseColor.a + weight;
          c = (c*diffuseColor.a + kage.rgb*vec3(.42,.22,.24)*weight) / max(total,.0001);
          diffuseColor.a = total;
        }
        vec3 view = transpose(mat3(viewMatrix))*vViewPosition;
        vec3 v = normalize(view), n = normalize(transpose(mat3(viewMatrix))*vNormal);
        n = faceforward(n,-v,n);
        vec3 l = normalize(.72*v+vec3(-.24,.72,.12)+.53*normalize(key));
        float facing = clamp(dot(n,v),0.,1.), nl = dot(n,l);
        float rim = pow(1.-facing,3.);
        vec3 d = (hasDetail || kind<.5) ? texture2D(detail,vMapUv).rgb : vec3(0.);
        if (kind<1.5) {
          float light = smoothstep(-.18,.06,nl);
          if (kind<.5 && hasLayers) {
            if (vMapUv.y>.69 && vMapUv.y<.74 && abs(vMapUv.x-.5)<.063) {
              c = mix(c,vec3(.385,.164,.16),d.g*(studio ? .75 : 1.));
              c = mix(c,vec3(1.,.855,.823),d.r*(studio ? .83 : 1.));
            }
            #ifdef KKS_FACE
              // Different UV islands in Outfit 04. The opening's rear
              // wall must not receive the lower lip's gloss or fill.
              if (vMapUv.y < .19 && rest.y<1.419 && rest.z>.015 && abs(rest.x)<.034) {
                float depth = smoothstep(.0,.032,.062-rest.z);
                c = mix(vec3(.32,.079,.089),vec3(.09,.012,.026),depth);
              }
              float lowerLip = length(vec2(rest.x/.011,(rest.y-1.396)/.004));
              c = mix(c,vec3(.93,.56,.55),.25*(1.-smoothstep(.24,1.,lowerLip))*smoothstep(.059,.061,rest.z));
            #endif
            if (studio && vMapUv.y>.53 && vMapUv.y<.66) c += .075*d.r;
            light = mix(light,1.,.9*d.b);
          }
          if (studio) {
            if (kind>.5) c = c*(1.-.1*d.g)+.016*d.r;
            c *= mix(mix(vec3(1.),shade,.46),vec3(.995,.972,.966),light);
            c *= mix(.94,1.,smoothstep(-.53,.55,n.y));
          } else {
            c *= mix(vec3(.91,.79,.81),vec3(.975,.947,.935),light);
            c *= mix(.9,1.,smoothstep(-.53,.55,n.y));
          }
          #ifdef KKS_CLOTH
            if (dye>.5 && rest.y<.95) {
              vec3 yarn = dye>1.5 ? vec3(.018,.058,.067) : vec3(.025,.037,.075);
              if (dye>2.5) yarn = vec3(.049,.028,.083);
              if (fabric>.5) yarn = pigment(yarn,fabric);
              c = yarn * (.57+.43*light+.16*nl) + .013*rim;
              if (dye>1.5) {
                float trim = max(braid(rest.y-.251,.008),braid(rest.y-.273,.0025));
                if (dye>2.5) {
                  // Both shins are centred around X=±73 mm at the knee.
                  // Keep the brocade on the skinned surface as it bends.
                  float angle = atan(abs(rest.x)-.073, rest.z+.034);
                  float row = rest.y-.585;
                  float knot = abs(sin(2.*angle))*.046 + abs(row);
                  trim = max(trim,braid(knot,.023));
                  trim = max(trim,braid(row-.032-.012*cos(4.*angle),.004));
                }
                c = mix(c,vec3(.82,.47,.14)*(.55+.45*light),trim);
              }
            }
          #endif
        } else if (kind<2.5) {
          float lit = smoothstep(-.27,-.04,nl);
          float band = clamp((c.r-.105)*3.7,0.,1.);
          float aa = max(fwidth(facing)*.6,.024);
          float sheen = 1.-smoothstep(.266-aa,.266+aa,facing);
          if (silver) {
            float bandShade = .8 + .20*smoothstep(-.65,.42,n.y);
            #ifdef KKS_CROWN
              vec3 pigment = mix(roots,ends,texture2D(pattern,vMapUv).b);
              c = mix(c,pigment,.55)*(1.-.18*d.g);
              float ridge = crown.y-.092-.024*smoothstep(.037,.17,abs(crown.x));
              float streak = 1.-smoothstep(.002,.017,abs(ridge+.008*dot(l,n)));
              band = streak*(1.-smoothstep(.145,.203,abs(crown.x)))*(1.-.8*d.g);
            #endif
            c *= mix(vec3(.34,.33,.48),vec3(.67,.68,.77),lit) * bandShade;
            #ifdef KKS_CROWN
              c = mix(c,vec3(.98,.94,.98),band*(.22+.27*lit));
            #endif
            c = mix(c,vec3(.78,.79,.88),(.12*rim+.27*sheen)*(.64+.36*lit));
          } else {
            c = mix(c+vec3(.037,.012,.019),vec3(.38,.21,.225),band*(.65+.35*lit));
            c = mix(c,vec3(.35,.215,.222),(.095*rim+.68*sheen)*(.64+.36*lit));
          }
        } else if (kind<4.5) {
          float h = clamp(dot(n,normalize(v+l)),0.,1.);
          if (garment>5.5) {
            #ifdef KKS_CLOTH
              if (fabric>.5) c = pigment(c,fabric);
            #endif
          } else if (garment>.5 && (dye>.5 || fabric>.5 || garment>4.5)) {
            // Preserve the coordinate's original folds, trim and painted shading.
            float value = dot(c,vec3(.2126,.7152,.0722));
            vec3 twill = dye>1.5 ? vec3(.12,1.27,1.12) : vec3(.50,.91,1.62);
            if (garment>1.5 && garment<2.5) twill = dye>1.5 ? vec3(.69,.92,.83) : vec3(.42,.54,.69);
            if (dye>2.5) twill = (garment>1.5 && garment<2.5) ? vec3(.97,.86,.70) : vec3(.91,.55,1.62);
            float gold = smoothstep(.08,.22,c.r-c.b);
            if (dye>.5) c = mix(c,twill*value*(garment<1.5 ? 1.65 : 1.),.89*(1.-gold));
            #ifdef KKS_CLOTH
              if (fabric>.5) c = mix(c,pigment(c,fabric)*(garment<1.5 ? 1.5 : 1.),1.-gold);
              if (garment>4.5) {
                // A field of stars in bind-space polar coordinates follows
                // the hem during bending and winding without a UV seam.
                float a = atan(rest.x,rest.z+.043);
                float depth = clamp((1.09-rest.y)*2.8,0.,1.);
                float panel = cos(12.*a);
                c = mix(vec3(.026,.015,.059),vec3(.19,.10,.35),depth*depth);
                if (fabric>.5) c = pigment(c,fabric);
                float edge = .807+.03*panel;
                float thread = max(braid(rest.y-edge,.005),braid(rest.y-edge-.026,.002));
                float star = abs(sin(6.*a))*.037 + abs(rest.y-.894);
                thread = max(thread,braid(star,.013));
                c = mix(c,vec3(.98,.62,.2),thread);
                diffuseColor.a = 1.;
              }
              float trim = 0.;
              if (garment<1.5 && rest.y<.86) {
                float a = atan(rest.x,rest.z+.043);
                float arc = rest.y - .796 - .011*cos(14.*a);
                trim = max(braid(arc,.0035),braid(rest.y-.767,.003));
              } else if (garment>2.5 && garment<3.5) {
                trim = max(braid(abs(rest.x)-.499,.005),braid(abs(rest.x)-.484,.002));
              }
              c = mix(c,vec3(.9,.56,.18),trim);
            #endif
          }
          vec3 shadow = studio ? mix(vec3(.58),shade,.58) : vec3(.48,.55,.71);
          c *= mix(shadow,vec3(.81+.19*max(0.,nl)),smoothstep(-.1,.13,nl));
          c *= 1.-.33*d.g-.42*d.b;
          c *= mix(.77,1.,smoothstep(-.5,.65,dot(n,normalize(key))));
          c += (kind>3.5 ? .115*pow(h,54.) : .009*pow(h,12.))+.007*rim;
        }
        // Fade the inner contour in distant views instead of expanding
        // vertices on the transparent iris, brow or eyelash cards.
        if (kind<4.5 && !studio) c *= 1.-.46*(1.-smoothstep(.03,.145,facing))*(1.-smoothstep(3.,8.,length(view)));
        #ifdef KKS_FACE
          float shadow = bangs();
          c *= mix(vec3(1.),kind<.5 ? vec3(.82,.72,.79) : vec3(.88,.86,.92),shadow);
          float shade = hatShadow()*(1.-.44*shadow);
          c *= mix(vec3(1.),iris!=0. ? vec3(.89,.85,.98) : vec3(.78,.73,.87),shade);
          if (kind<.5) {
            c *= mix(vec3(.95,.89,.91),vec3(1.),smoothstep(.07,.68,facing));
            // Break up flat fill at the temples, leaving painted cheeks
            // and the nose bridge light even with lateral illumination.
            float side = smoothstep(.027,.079,abs(rest.x));
            float facingSun = clamp(.5+5.*rest.x*sun.x,.0,1.);
            c *= mix(vec3(1.),vec3(.97,.80,.81),side*(1.-facingSun));
            // Key-light modelling on the outer skin. Use the actual nose
            // ridge depth so shading stays on the tip from either side.
            float skin = smoothstep(.043,.059,rest.z);
            float ridge = smoothstep(.070,.077,rest.z)*(1.-smoothstep(.004,.015,abs(rest.y-1.425)));
            float falloff = 1.-smoothstep(-.28,.52,dot(n,normalize(key)));
            c *= mix(vec3(1.),vec3(.92,.79,.80),falloff*(.34*skin+.63*ridge));
          }
        #endif
        vec3 sky = silver ? min(ambient,vec3(1.04,1.05,1.1)) : ambient;
        c *= mix(vec3(1.),sky,kind<1.5||kind>4.5 ? .22 : .49);
        vec3 toStaff = cameraPosition-view-tip;
        #ifdef KKS_FACE
          if (iris!=0. && cap.z>0.) {
            // The upper highlight layer is empty on Outfit 04. The sun
            // is screened by the brim and hair, the nearby crystal isn't.
            float area = exposed*(1.-gaze.w);
            float beam = (.14+.86*direct)*(1.-.81*shadow)*(1.-.92*shade);
            float spot = reflection(normalize(v+normalize(key)),.077);
            c = mix(c,vec3(1.,.97,.99),.85*area*beam*spot);
            if (flash>.13) {
              float glint = reflection(normalize(v-normalize(toStaff)),.066);
              float glow = area*glint*smoothstep(.13,.77,flash);
              c += tint*vec3(.64,.89,1.)*(glow/(1.+1.2*dot(toStaff,toStaff)));
            }
          }
        #endif
        c += tint*vec3(.048,.42,.71)*flash/(1.+13.*dot(toStaff,toStaff));
        gl_FragColor = vec4(c,diffuseColor.a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `
  }
}
