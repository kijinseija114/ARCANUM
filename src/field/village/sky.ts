import * as T from 'three'
import type { Daylight } from './daylight'
import { dice, oval, paper, polygon, pool, sparkle, tau, texture, wash } from './paint'
import type { Brush } from './paint'

// Paint in angular coordinates. The panorama only covers the horizon band.
// The upper sky, the moon and the hairline planetary arcs stay sharp even
// as the camera zooms in.
function starfield() {
  const ctx = paper(4096, 512), rand = dice(8624)
  for (let i = 0; i < 4300; i++) {
    const x = rand() * 4096, y = rand() * 489, r = rand() ** 5 * 1.51 + .43
    const a = Math.hypot(x - 1993, y - 444)
    if (a < 51) continue
    ctx.globalAlpha = rand() * .47 + .53
    if (r > 1.89) {
      pool(ctx, x, y, 9, 9, '#afdfff', .46)
      sparkle(ctx, '#fffdea', x, y, r * 3)
    } else oval(ctx, i % 3 ? '#f1ecff' : '#ffdda7', x, y, r * .69)
  }
  ctx.globalAlpha = 1
  for (let i = 0; i < 17; i++) {
    const x = rand() * 4096, y = rand() * 430
    const tail = ctx.createLinearGradient(x, y, x + 110, y - 36)
    tail.addColorStop(0, '#ffedc9ef')
    tail.addColorStop(1, '#ffe7ce00')
    polygon(ctx, tail, x, y + 1.2, x, y - .8, x + 117, y - 38)
    sparkle(ctx, '#fffce6', x, y, 4)
  }
  return texture(ctx)
}

function panorama() {
  const ctx = paper(4096, 768), rand = dice(150)
  function cloud(x: number, y: number, w: number, h: number) {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(w, h)
    const bright = y > 428
    const edge = bright ? '#ffd4ac' : '#ffc4d4'
    const flesh = wash(ctx, -1.2, .2, bright ? '#ffa889' : '#d288b1', bright ? '#db87a6' : '#875eaf', bright ? '#c06997' : '#685eab')
    const pieces: [number, number, number, number][] = []
    for (let k = 0; k < 47; k++) {
      const p = rand() * 2 - 1, b = (1 - Math.abs(p)) * (.47 + rand() * .52)
      pieces.push([p, -b * .42, .043 + rand() * .196, rand() * .41 * b + .088])
    }
    for (const [u, v, a, b] of pieces) oval(ctx, edge, u, v - .056, a, b)
    for (const [u, v, a, b] of pieces) oval(ctx, flesh, u, v, a, b)
    for (let k = 0; k < 21; k++) {
      const p = rand() * 2.2 - 1.1
      oval(ctx, k % 3 ? '#eab0c168' : edge, p, rand() * .39 - .23, .041 + rand() * .23, rand() * .036 + .006)
    }
    ctx.restore()
  }
  for (let i = 0; i < 38; i++) {
    const x = rand() * 4096, y = 130 + rand() * 295
    if (x > 1700 && x < 2360) continue
    ctx.globalAlpha = .16 + rand() * .4
    cloud(x, y, 34 + rand() * 180, 18 + rand() * 81)
  }
  for (let i = 0; i < 54; i++) {
    const x = rand() * 4096, y = 421 + rand() * 112
    if (x > 1800 && x < 2285) continue
    ctx.globalAlpha = .43 + rand() * .46
    cloud(x, y, 26 + rand() * 133, 6 + rand() * 51)
  }
  ctx.globalAlpha = .69
  cloud(1806, 451, 113, 45)
  cloud(2195, 418, 94, 27)
  cloud(2115, 493, 86, 16)
  cloud(1891, 491, 122, 24)
  ctx.globalAlpha = 1
  for (let i = 0; i < 260; i++) {
    const x = rand() * 4096, y = 424 + rand() * 102
    oval(ctx, '#ffdab776', x, y, rand() * 41 + 6, rand() * .89 + .27, -.024)
  }
  hills(ctx, rand)
  return texture(ctx)
}

function hills(ctx: Brush, rand: () => number) {
  const colors = ['#b67daa', '#946fa5', '#796fa5', '#676998', '#555c85']
  colors.forEach((ink, k) => {
    const ridge = [0, 0]
    for (let pass = 0; pass < 11; pass++) {
      for (let j = ridge.length - 1; j > 0; j--) {
        ridge.splice(j, 0, (ridge[j] + ridge[j - 1]) * .5 + (rand() - .5) * Math.min(180, 630 * Math.pow(.534, pass)))
      }
    }
    const peak = ridge.map((height, i) => {
      const gap = Math.exp(-(((i * 2 - 2014) / 176) ** 2))
      return 453 + k * 28 + height * .46 * (1 - gap) + gap * 61 + rand() * 3
    })
    const gradient = wash(ctx, 423, 571, ink, '#c996ba')
    ctx.fillStyle = gradient
    ctx.beginPath()
    for (let i = 0; i < peak.length; i++)ctx.lineTo(i * 2, peak[i])
    ctx.lineTo(4096, 768)
    ctx.lineTo(0, 768)
    ctx.fill()
    for (let i = 0; i < peak.length - 1; i++) {
      if (k >= 3) {
        const u = i * 2, v = peak[i]
        polygon(ctx, gradient, u - 2, v + 3, u, v - rand() * 8, u + 2, v + 3)
      }
    }
  })
}

function lunarTexture() {
  const ctx = paper(256), rand = dice(412)
  ctx.fillStyle = wash(ctx, 0, 256, '#fffef6', '#fff5d3', '#ffc28d')
  ctx.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 24; i++) {
    const x = rand() * 232 + 12, y = rand() * 232 + 12, r = rand() * 32 + 10
    for (let j = 0; j < 28; j++) {
      const u = x + (rand() - .5) * r * 2, v = y + (rand() - .5) * r * 2
      oval(ctx, i % 4 ? '#fc94691c' : '#ffffff41', u, v, rand() * r * .53 + 1, rand() * r * .37 + 2, rand() * tau)
    }
  }
  return texture(ctx)
}

// A tiny tile of values sampled at different scales gives the drifting
// overcast layer depth without allocating a full-size animated texture.
function vapour() {
  const random = dice(914)
  const tile = new T.DataTexture(Uint8Array.from({ length: 128 * 128 }, () => random() * 256), 128, 128, T.RedFormat)
  tile.wrapS = tile.wrapT = T.RepeatWrapping
  tile.magFilter = tile.minFilter = T.LinearFilter
  tile.needsUpdate = true
  return tile
}

export function addSky(parent: T.Group, low: boolean, time: T.IUniform<number>, light: Daylight) {
  const material = new T.ShaderMaterial({
    uniforms: { ...light, uSky: { value: panorama() }, uMoon: { value: lunarTexture() }, uClock: time,
      uStars: { value: starfield() }, uClouds: { value: vapour() } },
    side: T.BackSide, depthWrite: false,
    vertexShader:/* glsl */`
      varying vec3 vRay;
      varying vec2 vUv;
      void main(){
        vRay=position;
        vUv=vec2(1.-uv.x, .316 + (uv.y-.5)*2.667);
        vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
        gl_Position=p.xyww;
      }
    `,
    fragmentShader:/* glsl */`
      varying vec3 vRay;
      varying vec2 vUv;
      uniform sampler2D uSky,uMoon,uStars,uClouds;
      uniform float uClock,uEclipse,uDay,uTwilight,uCover,uMist;
      uniform vec3 uSun,uMoonDir,uHaze;
      float arc(float d,float w) {
        return 1.-smoothstep(w,w+.0012,abs(d));
      }
      void main(){
        vec3 ray=normalize(vRay);
        float y=ray.y;
        vec3 sunset=mix(vec3(1.,.58,.27), vec3(.87,.209,.34),smoothstep(-.029,.097,y));
        sunset=mix(sunset,vec3(.154,.071,.431),smoothstep(.052,.184,y));
        sunset=mix(sunset,vec3(.022,.048,.216),smoothstep(.139,.293,y));
        sunset=mix(sunset,vec3(.009,.009,.058),smoothstep(.33,.84,y));
        vec3 night=mix(vec3(.083,.089,.29),vec3(.006,.009,.057),smoothstep(.0,.32,y));
        vec3 day=mix(vec3(.71,.88,1.),vec3(.095,.405,.84),smoothstep(-.04,.32,y));
        day=mix(day,vec3(.035,.14,.55),smoothstep(.25,.86,y));
        vec3 sky=mix(night,day,uDay)+(sunset-night)*uTwilight;
        float sunDist=length(uSun-ray);
        float sunlight=smoothstep(-.11,.01,uSun.y)*(1.-uEclipse);
        vec3 amber=mix(vec3(1.,.45,.1),vec3(1.,.92,.64),uDay);
        sky+=sunlight*amber*(.78*exp(-5.*sunDist)+1.3*exp(-33.*sunDist));
        sky=mix(sky,vec3(1.6,1.38,.91),sunlight*(1.-smoothstep(.048,.05,sunDist)));
        vec4 stars=texture2D(uStars,vec2(vUv.x,(vUv.y-1.)*1.5+1.));
        float visibility=(1.-uDay)*(1.-.34*uTwilight);
        sky=mix(sky,stars.rgb,stars.a*visibility*(1.-smoothstep(.94,1.,vUv.y)));
        // Rituals grant the moon its original place over the observatory
        // even when the natural moon is out of view.
        vec3 moon=normalize(mix(uMoonDir,vec3(-.085,.128,-1.),smoothstep(0.,.63,uEclipse)));
        float r=length(moon-ray);
        float moonlight=max(1.-uDay,uEclipse);
        sky+=mix(vec3(.21,.44,1.),vec3(1.,.47,.21),uTwilight)*moonlight*
          (.42*exp(-10.*r)+.47*exp(-40.*abs(r-.067)));
        if(r<.21) {
          vec3 right=normalize(cross(moon,vec3(0.,1.,0.)));
          vec2 q=vec2(dot(ray,right),dot(ray,cross(right,moon)));
          vec3 face=texture2D(uMoon,q*vec2(7.26,-7.26)+.5).rgb;
          sky=mix(sky,face*vec3(1.25,1.13,1.07),moonlight*(1.-smoothstep(.066,.0673,r)));
          float ring=arc(r-.068,.0006)+.32*arc(r-.089,.0001);
          ring+=arc(length(q-vec2(.017,.006))-.1,.0002)*.52;
          sky+=vec3(1.,.77,.42)*ring*moonlight;
        }
        vec4 layer=texture2D(uSky,vUv);
        vec3 clouds=mix(layer.rgb*vec3(.15,.23,.46),layer.rgb,uTwilight);
        vec3 pearl=vec3(.54,.72,.91)*(.62+.91*layer.r);
        clouds=mix(clouds,pearl,uDay);
        sky=mix(sky,clouds,layer.a*(1.-smoothstep(.94,1.,vUv.y)));
        if(uCover>.001){
          vec2 p=ray.xz/(.18+max(.0,y))*.018+vec2(.00085,.00019)*uClock;
          float bank=.54*texture2D(uClouds,p).r+.28*texture2D(uClouds,p*2.3).r
                    +.13*texture2D(uClouds,p*5.9).r+.05*texture2D(uClouds,p*15.).r;
          float cover=smoothstep(.68-uCover*.64,1.04-uCover*.65,bank);
          vec3 grey=mix(vec3(.044,.059,.13),vec3(.43,.54,.69),uDay)+vec3(.26,.12,.18)*uTwilight;
          sky=mix(sky,grey*(1.41-bank),uCover*(.47+.53*cover));
          sky=mix(sky,uHaze,uMist*(1.-smoothstep(.0,.52,y)));
        }
        if(uEclipse>.001) {
          // The same moon stays in the sky. A second disc crosses it as
          // field energy rises, leaving a corona and distant polar lights.
          vec2 q=ray.xy-moon.xy;
          float azimuth=atan(ray.x,-ray.z);
          float az=azimuth*5.+.24*uClock;
          float ribbon=ray.y-.24-.06*sin(az)-.028*sin(2.*az-.37*uClock);
          float surge=.59+.24*sin(azimuth*124.+uClock)+.17*sin(azimuth*51.-1.6*uClock);
          vec3 polar=mix(vec3(.032,.25,.39),vec3(.32,.10,.61),.5+.5*sin(az));
          vec3 dusk=sky*vec3(.106,.17,.41)+vec3(.008,.014,.05);
          dusk+=polar*(.18+.42*surge)*exp(-abs(ribbon)*16.)*smoothstep(-.06,.03,ribbon);
          dusk+=stars.rgb*.81*stars.a*smoothstep(.12,.29,y);
          sky=mix(sky,dusk,uEclipse);
          if(r<.18) {
            float approach=smoothstep(.02,.84,uEclipse);
            vec2 moving=q+vec2(-.15,.025)*(1.-approach);
            float occlusion=length(moving);
            float mask=1.-smoothstep(.0648,.0668,occlusion);
            float bearing=atan(q.y,q.x);
            float edge=max(0.,r-.065);
            float rays=.68+.17*sin(bearing*23.+uClock)+.15*sin(bearing*41.-.65*uClock);
            vec3 corona=vec3(.79,.41,.94)*exp(-edge*90.)+
              vec3(.64,.35,.82)*rays*exp(-edge*33.);
            sky+=corona*approach;
            sky=mix(sky,vec3(.028,.019,.104)+.033*r/.066,mask*approach);
            sky+=vec3(1.,.79,.43)*uEclipse*arc(r-.067,.001);
            sky+=vec3(.47,.68,1.)*uEclipse*arc(r-.089,.0001);
          }
        }
        gl_FragColor=vec4(sky,1.);
        #include <colorspace_fragment>
      }
    `,
  })
  const sky = new T.Mesh(new T.SphereGeometry(1, low ? 36 : 64, low ? 20 : 36, Math.PI / 2), material)
  sky.frustumCulled = false
  sky.renderOrder = 6
  parent.add(sky)
}
