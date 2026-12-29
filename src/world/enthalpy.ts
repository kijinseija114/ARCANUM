import { AMBIENT_C, PROPERTIES, WATER_LATENT_VAPOR_J_KG, type Material } from '../contracts/materials'
import type { Body } from './arena'
import {vec3,type Vec3} from '../contracts/values'

// The upper surface of a stone can reach across a low lip. Preview and
// solver must agree when that stone breaks into smaller, low-lying pieces.
export function conductionPort(body:{position:Vec3;size:number;halfHeight?:number}) {
  const p=body.position
  return vec3(p.x,p.y+.85*Math.min(body.size,body.halfHeight??body.size),p.z)
}

export function substance(material: Material) {
  if (material !== 'Field' && material !== 'Plasma') return PROPERTIES[material]
}

export const stockFuel = (material: Material, kg: number) => (substance(material)?.fuel ?? 0) * kg

// Heat is an extensive state in joules relative to the original solid.
// Derive both temperature and phase from it, including the latent plateau.
type Sample = Pick<Body, 'heat' | 'thermalMass' | 'material' | 'boilingC'>
export const STEAM_CP = 2010
// Difference between the vapor and liquid enthalpy curves at local saturation.
export const latentHeat = (b: Sample) =>
  WATER_LATENT_VAPOR_J_KG + (STEAM_CP - PROPERTIES.Ice.liquidCp) * ((b.boilingC ?? 100) - 100)
export function phase(b: Sample, heat = b.heat) {
  const p = substance(b.material)
  const m = b.thermalMass
  if (!p) return { temperatureC: AMBIENT_C, meltFraction: 0, capacity: 0 }
  const specific = heat / m
  const excess = specific - (p.melt - p.initial) * p.cp
  if (excess < 0) return { temperatureC: p.initial + specific / p.cp, meltFraction: 0, capacity: m * p.cp }
  if (excess < p.latent) return { temperatureC: p.melt, meltFraction: excess / p.latent, capacity: m * p.cp }
  const temperatureC = p.melt + (excess - p.latent) / p.liquidCp
  const boiling = b.boilingC ?? 100
  if (b.material === 'Ice' && temperatureC > boiling) {
    const superheat = (temperatureC - boiling) * p.liquidCp - latentHeat(b)
    return { temperatureC: boiling + Math.max(0, superheat) / STEAM_CP, meltFraction: 1,
      capacity: m * (superheat >= 0 ? STEAM_CP : p.liquidCp) }
  }
  return { temperatureC, meltFraction: 1, capacity: m * p.liquidCp }
}

export function coldEnergy(kg: number) {
  const ice = PROPERTIES.Ice
  return kg * (-ice.initial * ice.cp + ice.latent + AMBIENT_C * ice.liquidCp)
}

export const ambientHeat = (b: Body) => b.material === 'Ice' ? coldEnergy(b.thermalMass) : 0
export const waterBoiling = (b: Sample) =>
  coldEnergy(b.thermalMass) + ((b.boilingC ?? 100) - AMBIENT_C) * PROPERTIES.Ice.liquidCp * b.thermalMass
export const vaporFraction = (b: Body) => b.material === 'Ice'
  ? Math.max(0, Math.min(1, (b.heat - waterBoiling(b)) / (b.thermalMass * latentHeat(b)))) : 0

export function materialReading(b: Body) {
  if (!substance(b.material)) return { material: b.material }
  const { temperatureC, meltFraction } = phase(b)
  const fuel = stockFuel(b.material, b.thermalMass)
  return { material: b.material, temperatureC, meltFraction, vaporFraction: vaporFraction(b), halfHeight: b.halfHeight,
    integrity: b.integrity, burning: b.burning, fuelFraction: fuel ? b.fuelJ / fuel : 0, fragment: b.fragment }
}

// Solve on both enthalpy curves so even a powerful thermal link cannot
// reverse the temperature gradient or skip the latent heat of fusion.
export function equilibrate(hot: Sample, cold: Sample, limit: number) {
  const tc = phase(cold).temperatureC
  const p = substance(hot.material)
  if (!p || phase(hot).temperatureC <= tc) return 0
  // A 20 °C solid has zero reference enthalpy, but can still warm ice.
  const floor = Math.min(0, (tc - p.initial) * p.cp * hot.thermalMass)
  const max = Math.min(Math.max(0, hot.heat - floor), limit)
  return boundedExchange(max,q=>phase(hot,hot.heat-q).temperatureC >= phase(cold,cold.heat+q).temperatureC)
}

// Signed heat into a sensible reservoir (e.g. a film of lamp oil). Keep
// the full nonlinear enthalpy curve on the other end of the link.
export function conductSensible(b: Sample, t: number, capacity: number, limit: number, min: number, max: number) {
  if(!(capacity>0)) return 0
  const delta=phase(b).temperatureC-t
  if(Math.abs(delta)<1e-9) return 0
  const sign=Math.sign(delta)
  const cap=Math.max(0,Math.min(limit,(sign>0?max-t:t-min)*capacity))
  return sign*boundedExchange(cap,q=>sign*(phase(b,b.heat-sign*q).temperatureC-t)>=q/capacity)
}

export function boundedExchange(hi: number, positive:(joules:number)=>boolean) {
  let lo=0
  if (positive(hi)) return hi
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2
    if (positive(mid)) lo = mid
    else hi = mid
  }
  return lo
}
