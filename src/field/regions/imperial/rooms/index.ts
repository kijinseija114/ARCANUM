import type { Chamber, Door } from '../../doors'
import { home, loft } from './homes'
import { type Blueprint, Layout } from './layout'
import { banquet, library, observatory } from './royal'
import { enclose } from './shell'
import { throneRoom } from './throne'
import { clothHall, pharmacy, teaRoom } from './trades'

const rooms: Record<Chamber,Blueprint> = {
  throne: throneRoom, archive: library, feast: banquet, orrery: observatory,
  tea: teaRoom, silk: clothHall, herbs: pharmacy, home, loft,
}

export function furnish(door: Door) {
  const blueprint = rooms[door.kind]
  const plan = new Layout(door,blueprint.size)
  enclose(plan)
  blueprint.furnish(plan)
  return plan.model()
}
