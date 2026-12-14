import * as T from 'three'
import type { Sky } from '../calendar'

const { smoothstep } = T.MathUtils
const night = new T.Color(.31, .39, .69), twilight = new T.Color(1.1, .89, .89)
const noon = new T.Color(1.43, 1.48, 1.34), overcast = new T.Color(.63, .76, .92)
const eclipse = new T.Color(.25, .31, .59)
const fogNight = new T.Color(0x363c79), fogDawn = new T.Color(0xc68cb6), fogDay = new T.Color(0xb7d9fa)
const fogCloud = new T.Color(0xa2b4cf), fogEclipse = new T.Color(0x4f4d91)
const cool = new T.Color(0xaacaff), warm = new T.Color(0xffb577), white = new T.Color(0xfff3d9)
const foliage = {
  spring: new T.Vector4(1, 1, 1, 0), summer: new T.Vector4(.43, 1.12, .55, .92),
  autumn: new T.Vector4(1.56, .59, .12, .87), winter: new T.Vector4(1.04, 1.2, 1.49, .91),
}

export type Daylight = ReturnType<typeof createDaylight>['light']

// Shared world-space directions and linear colours for the hand-painted
// materials. The standard materials in the field use the same light rig.
export function createDaylight(parent: T.Group, fog: T.FogExp2) {
  const key = new T.DirectionalLight(), fill = new T.DirectionalLight(0xb9d9ff)
  const hemisphere = new T.HemisphereLight(0xdee2ff, 0xad85bf)
  fill.position.set(.42, .31, .59)
  parent.add(hemisphere, key, fill)
  const light = {
    uSun: { value: new T.Vector3() }, uMoonDir: { value: new T.Vector3() },
    uKey: { value: key.position }, uAmbient: { value: new T.Color() },
    uDay: { value: 0 }, uTwilight: { value: 0 }, uDirect: { value: 0 },
    uCover: { value: 0 }, uMist: { value: 0 }, uHaze: { value: fog.color }, uEclipse: { value: 0 },
    uLamp: { value: 0 }, uLeaves: { value: new T.Vector4() },
  }
  const shade = new T.Color()
  function update(sky: Sky, amount: number) {
    const { sun, cloud, rain, snow } = sky
    const day = smoothstep(sun.y, .05, .36)
    const twilightGlow = smoothstep(sun.y, -.2, .025) * (1 - day)
    const beam = smoothstep(sun.y, -.025, .29) * (1 - cloud) * (1 - amount)
    const diffuse = Math.min(1, day + twilightGlow)
    light.uDay.value = day
    light.uTwilight.value = twilightGlow
    light.uCover.value = cloud
    light.uMist.value = sky.fog + .32 * rain + .48 * snow
    light.uEclipse.value = amount
    light.uDirect.value = beam
    light.uLamp.value = 1 - day * (1 - amount) * (1 - cloud * .5)
    light.uLeaves.value.copy(foliage[sky.season])
    light.uSun.value.copy(sun)
    // The village moon rises over the northern observatory at dusk.
    const moon = light.uMoonDir.value.set(-.09 - .59 * (1 + sun.x), .19 - sun.y * .63, -1).normalize()
    key.position.copy(moon).lerp(sun, smoothstep(sun.y, -.035, .12) * (1 - amount)).normalize()
    key.color.copy(cool).lerp(warm, diffuse).lerp(white, day).lerp(cool, amount)
    key.intensity = .69 + 2.31 * beam
    fill.intensity = .58 + .42 * diffuse * (1 - amount)
    hemisphere.intensity = 1.06 + (.92 + .37 * day) * diffuse * (1 - amount)
    const tint = light.uAmbient.value
    tint.copy(night).lerp(twilight, diffuse).lerp(noon, day)
    tint.lerp(shade.copy(tint).multiply(overcast), cloud).lerp(eclipse, amount)
    fog.density = .0168 - .003 * day + .005 * cloud + .034 * light.uMist.value
    fog.color.copy(fogNight).lerp(fogDawn, diffuse).lerp(fogDay, day)
      .lerp(shade.copy(fogCloud).multiplyScalar(.27 + .73 * diffuse), cloud).lerp(fogEclipse, amount)
  }
  return { light, update }
}
