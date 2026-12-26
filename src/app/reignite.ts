import { vec3, type AirFrame } from '../contracts'
import { testHut, testPane as pane, smokeProps } from '../field/objectives/smoke'
import { createFieldWorld } from '../world'
import { ATM } from '../world/atmosphere'

export const interventions = { closed: '保持密闭', open: '开窗', break: '破窗', cool:'降温开窗' }
export type Intervention = keyof typeof interventions
export const lastStep = 2000
export const changeStep = 1701
const origin = vec3(0, 1, -1)

export interface BurnSample {
  tick: number
  oxygen: number
  gaugePa: number
  temperatureC: number
  fuel: number
  burning: boolean
  sealed: boolean
  broken: boolean
  x: number
  y: number
  cells: Float32Array
  front: Float32Array
  gasFuelJ: number
  releaseJ: number
  burnedJ: number
  smokeKg: number
}
export interface BurnRun {
  frames: BurnSample[]
  geometry: Pick<AirFrame, 'center' | 'half'>[]
  extinguished: number
  opened: number
  reignited: number
  peakPa: number
  flash: number
  pulsePa: number
  transferJ: number
}

// All cases use the same geometric room. Its reinforced panels isolate
// oxygen transport from accidental pressure-induced structural failure.
export async function measureReignition(mode: Intervention, signal?: AbortSignal,
  progress?: (tick: number) => void): Promise<BurnRun> {
  signal?.throwIfAborted()
  const world = await createFieldWorld({obstacles:testHut, props:smokeProps})
  try {
    const host = world.openCast({ id: 1, origin, aim: pane, ground: true, caster: () => origin })
    const frames: BurnSample[] = []
    const geometry = world.frame.air?.map(({ center, half }) => ({ center, half })) ?? []
    if (!geometry.length) throw new Error('未识别出实验室内的空气单元。')
    let extinguished = -1, opened = -1, reignited = -1, peakPa = 0
    let flash = -1, floor = Infinity, pulsePa = 0
    for (let tick = 0; tick <= lastStep; tick++) {
      if (tick % 60 === 0) {
        signal?.throwIfAborted()
        progress?.(tick)
        await new Promise(resolve => setTimeout(resolve, 0))
        signal?.throwIfAborted()
      }
      if (mode === 'cool' && (tick === changeStep - 100 || tick === changeStep - 50)) {
        const [wood, stone] = world.frame.bodies
        host.call('transfer_heat',[wood.handle,stone.handle,2048n])
      }
      if (tick === changeStep) {
        if (mode === 'break') host.call('breach', [pane, 200n])
        if (mode === 'open' || mode === 'cool') host.call('set_open', [pane, true])
      }
      const frame = tick ? world.step() : world.frame
      const wood = frame.bodies[0]
      const window = frame.panels!.find(p => p.part === 'window')!
      const burning = !!wood.burning
      const oxygen = host.call('oxygen_at', [wood.position]) as number
      const gaugePa = (host.call('pressure_at', [wood.position]) as number) - ATM
      peakPa = Math.max(peakPa, gaugePa)
      if (opened < 0 && (window.open || window.broken)) opened = tick
      if (extinguished < 0 && !burning && frames.at(-1)?.burning) extinguished = tick
      if (reignited < 0 && extinguished >= 0 && burning) reignited = tick
      const air = frame.air!
      const releaseJ = air.reduce((n,c) => n+(c.gasBurnJ ?? 0),0)
      if (flash < 0 && releaseJ > 0) flash = tick
      if (opened >= 0 && flash < 0) floor = Math.min(floor,gaugePa)
      if (flash >= 0 && tick < flash + 60) pulsePa = Math.max(pulsePa,gaugePa - floor)
      frames.push({
        releaseJ, burnedJ:frame.matter?.gasBurnJ ?? 0, front:Float32Array.from(air,c=>c.gasBurnJ ?? 0),
        gasFuelJ:air.reduce((n,c)=>n+(c.gasFuelJ ?? 0),0), smokeKg:air.reduce((n,c)=>n+(c.smokeKg ?? 0),0),
        tick, oxygen, gaugePa, burning, temperatureC: wood.temperatureC!, fuel: wood.fuelFraction!,
        sealed: frame.air!.every(c => c.sealed), broken: window.broken,
        x: wood.position.x, y: wood.position.y, cells: Float32Array.from(frame.air!, c => c.oxygen),
      })
    }
    return { frames, geometry, extinguished, opened, reignited, peakPa, flash, pulsePa,
      transferJ:world.frame.matter?.transferJ ?? 0 }
  } finally { world.dispose() }
}
