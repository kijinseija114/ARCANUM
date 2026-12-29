import { PROPERTIES, type Substance } from '../contracts/materials'
import { DT, type Body } from './arena'
import { phase } from './enthalpy'

// Effective game materials. E and tensile limits in Pa, alpha in 1/K.
// An exposed face has a lower tensile limit than an intact interior.
const ELASTIC = {
  Glass: { E: 70e9, alpha: 9e-6, nu: .22, face: 42e6, core: 110e6 },
  Metal: { E: 60e9, alpha: 20e-6, nu: .30, face: 350e6, core: 400e6 },
  Rock:  { E: 38e9, alpha: 8e-6, nu: .24, face: 65e6, core: 110e6 },
  Ice:   { E: 8e9, alpha: 40e-6, nu: .33, face: 4e6, core: 9e6 },
  Wood:  { E: 4e9, alpha: 4e-6, nu: .25, face: 18e6, core: 30e6 },
} satisfies Record<Substance, { E: number; alpha: number; nu: number; face: number; core: number }>

type Sample = Pick<Body, 'role' | 'shape' | 'material' | 'size' | 'thermalMass' | 'heat'
  | 'dynamic' | 'fragment' | 'integrity' | 'stressPa'>

// The whole body's enthalpy is authoritative. Store only enough history
// to recover a gradient, never a second spendable thermal reservoir.
interface Profile { meanC: number; surfaceOffsetK: number; solid: boolean }
const profiles = new WeakMap<Sample, Profile>()
export function stressHistory(body:Sample){
  const p=profiles.get(body)
  return p&&{...p}
}
export function resumeStress(body:Sample,p?:Profile){
  if(p)profiles.set(body,{...p})
}
const SKIN = .4
const CORE = 1 - SKIN
const SKIN_LOAD = .8

/** Scene samples with a specified initial enthalpy start at uniform temperature. */
export function resetStress(body: Sample) {
  body.stressPa = 0
  const { temperatureC, meltFraction } = phase(body)
  profiles.set(body, { meanC: temperatureC, surfaceOffsetK: 0, solid: meltFraction === 0 })
}

/** Run once after all heat exchanges and impacts, before the existing fracture pass. */
export function stressStep(bodies: Iterable<Sample>) {
  for (const b of bodies) {
    b.stressPa = 0
    if (b.fragment || b.role === 'floor' || b.role === 'obstacle' || b.role === 'character'
      || b.material === 'Plasma' || b.material === 'Field') continue
    const p = PROPERTIES[b.material]
    const state = profiles.get(b) ?? { meanC: p.initial, surfaceOffsetK: 0, solid: true }
    const { temperatureC: mean, meltFraction } = phase(b)
    if (meltFraction > 0 || !state.solid) {
      // A melt loses the old elastic reference. On resolidification the
      // parcel starts free of stress, with the same total enthalpy.
      state.solid = meltFraction === 0
      state.surfaceOffsetK = 0
      state.meanC = mean
      profiles.set(b, state)
      continue
    }
    const change = mean - state.meanC
    if (!change && !state.surfaceOffsetK) continue

    // With constant solid cp, a share of the signed heat enters/leaves
    // the skin. The core always takes the complement, even at a boundary.
    const slope = SKIN_LOAD / SKIN - 1
    const freeOffset = state.surfaceOffsetK + slope * change
    const freeSkin = mean + freeOffset
    const skin = Math.min(p.melt, Math.max(PROPERTIES.Ice.initial, freeSkin))
    const offset = skin - mean
    // A rapid quench can pass its largest gradient and nearly equilibrate
    // inside a single fixed step. Evaluate the turning point analytically.
    const turn = skin === freeSkin ? freeOffset
      : state.surfaceOffsetK + slope * (skin - state.meanC - state.surfaceOffsetK) / (1 + slope)

    // Equal in-plane strain and zero resultant load. Positive means tension.
    const { E, alpha, nu, face, core } = ELASTIC[b.material]
    const stiffness = E * alpha / (1 - nu)
    const surfacePa = -stiffness * Math.min(state.surfaceOffsetK, turn, offset)
    const corePa = stiffness * SKIN / CORE * Math.max(state.surfaceOffsetK, turn, offset)
    b.stressPa = Math.max(0, surfacePa, corePa)
    if (b.dynamic && b.role !== 'focus' && b.shape !== 'Crystal' && (surfacePa >= face || corePa >= core)) {
      b.integrity = 0
    }

    // Conductance G = k A/L (W/K) between two lumped heat capacities.
    // Exact exponential relaxation keeps the mean fixed and cannot overshoot.
    const area = (b.shape === 'Cube' ? 24 : 4 * Math.PI) * b.size ** 2 * CORE ** (2 / 3)
    const conductance = p.conductivity * area / (.4 * b.size)
    const tau = SKIN * CORE * b.thermalMass * p.cp / conductance
    const residual = offset * Math.exp(-DT / tau)
    state.surfaceOffsetK = Math.abs(residual) < 1e-9 ? 0 : residual
    state.meanC = mean
    profiles.set(b, state)
  }
}
