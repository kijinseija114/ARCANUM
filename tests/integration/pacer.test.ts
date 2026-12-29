import { expect, it } from 'vitest'
import { FieldPacer } from '../../src/field/pacer'
import { STEP } from '../../src/field/motion'

it('keeps fractional time, including across short frames and a brief missed paint', () => {
  const pacer = new FieldPacer()
  let time = 0, tick = 0
  const paint = (s: number) => pacer.run(s, () => { time += 2; tick++ }, () => time)
  expect(paint(.75 * STEP)).toBe(0)
  expect(paint(.5 * STEP)).toBe(1)
  expect(paint(6 * STEP)).toBe(6)
  expect(paint(.8 * STEP)).toBe(1)
  expect(paint(5)).toBe(12)
  expect(tick).toBe(20)
})

it('yields only after both banks settle and bounds catch-up after a long stall', () => {
  const pacer = new FieldPacer()
  let time = 0, tick = 0, arrivals = 0, inbox = 0
  const paint = (s: number, ms: number) => pacer.run(s, () => {
    time += ms
    tick++
    arrivals += inbox
    inbox = tick % 4 === 0 ? 1 : 0
  }, () => time)
  for (let i = 0; i < 8; i++) expect(paint(.2, 60)).toBe(1)
  expect([tick, arrivals, inbox]).toEqual([8, 1, 1])
  expect(paint(0, 2)).toBe(2)
  expect([tick, arrivals, inbox]).toEqual([10, 2, 0])
  expect(paint(.2, 18)).toBe(2)
  pacer.reset()
  expect(paint(.5 * STEP, 2)).toBe(0)
})
