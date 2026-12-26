// 只读重算。默认使用随单交接的 data，传入目录即可复核下一轮样本。
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
const dir = process.argv[2] ?? fileURLToPath(new URL('./data', import.meta.url))
const read = name => JSON.parse(readFileSync(join(dir, name + '.json'), 'utf8'))
const identity = read('identity')
const completed = read('completed')
const round = x => Math.round(10 * x) / 10
const gaps = series => series.slice(1).map((t, i) => round(t - series[i]))
const q = (xs, fraction = .95) => {
  assert(xs.length)
  return [...xs].sort((a,b) => a - b)[Math.ceil(fraction * xs.length) - 1]
}
const samples = [], launches = [], pooled = {}, actions = {}, lanternRelease = []
for (let roundId = 1; roundId <= identity.repeats; roundId++) {
  for (const route of ['workshop', 'village']) {
    const run = read(route + '-' + roundId)
    const cold = run.cold
    const trigger = run.samples[0].events[0]
    launches.push({ roundId, route, fcp: cold.fcp, ready: cold.ready, firstKey: trigger.start,
      firstDom: trigger.dom, firstFrame: trigger.next, bytes: cold.bytes, warnings: run.issues.warnings })
    assert.equal(cold.editor, route === 'workshop')
    assert.deepEqual(run.samples.map(s => s.name), route === 'workshop' ? ['workshop'] :
      ['lantern', 'twins', 'eclipse', 'duet', 'six'])
    for (const s of run.samples) {
      assert(!s.hidden && s.hud.length > 1 && s.raf.length === s.wall.length)
      assert(s.name === 'workshop' || (s.cleared && (s.passed || s.name === 'six')))
      const frames = gaps(s.raf)
      const wall = gaps(s.wall)
      assert(frames.every(n => n > 0))
      const stars = Math.max(...s.hud.map(row => row[3]))
      const active = Math.max(...s.hud.map(row => row[4]))
      // 两端都落在相同峰值 HUD 区间的帧间隔，排除进入和退出峰值的边界帧。
      const peak = []
      const buffers = new Set()
      for (let i = 0; i < s.hud.length; i++) {
        const [index, time, tick, entities, count, w, h] = s.hud[i]
        buffers.add(w + 'x' + h)
        assert(s.wall[index] === time && Number.isInteger(tick))
        if (i) assert(tick >= s.hud[i - 1][2])
        if (entities !== stars || count !== active) continue
        const next = s.hud[i+1]?.[0] ?? s.raf.length
        for (let j = index; j < next - 1; j++) peak.push(frames[j])
        const later = s.hud[i+1]
        if (later?.[3] === stars && later[4] === active) peak.push(frames[next - 1])
      }
      const first = s.hud[0], last = s.hud.at(-1)
      const ticks = last[2] - first[2]
      const elapsed = last[1] - first[1]
      const cap = s.name === 'workshop' ? 125 : 200
      const clipped = frames.reduce((sum, dt) => sum + Math.max(0, dt - cap), 0)
      const dom = s.events.map(e => round(e.dom - e.start))
      const next = s.events.map(e => round(e.next - e.start))
      for (const [i, event] of s.events.entries()) {
        const entry = actions[s.name + '/' + event.kind] ??= { dom: [], next: [] }
        entry.dom.push(dom[i])
        entry.next.push(next[i])
        if (s.name === 'lantern') {
          // 原版星芒在后一次出手时尚未结束。若以后不再重叠就返回空，避免错误配对。
          const nextStart = s.events[i+1]?.start ?? s.end
          const row = s.hud.find(r => r[1] >= event.start && r[1] < nextStart && r[4] === i+1)
          lanternRelease.push({ roundId, press: i+1, active: row?.[4] ?? null,
            entities: row?.[3] ?? null, latency: row ? round(row[1] - event.start) : null })
        }
      }
      const bucket = pooled[s.name] ??= { frames: [], wall: [], peak: [], dom: [], next: [] }
      for (const [key, data] of Object.entries({ frames, wall, peak, dom, next })) bucket[key].push(...data)
      samples.push({
        roundId, name: s.name, ms: round(s.end - s.start), buffers: [...buffers], stars, active,
        firstCallback: round(s.wall[0] - s.start), n: frames.length, p95: q(frames),
        wallP95: q(wall), max: Math.max(...frames), maxWall: Math.max(...wall),
        peakN: peak.length, peakP95: peak.length ? q(peak) : null, dom, next,
        ticks, elapsed: round(elapsed), signedLag: round(elapsed - ticks * 1000 / 60), clipped: round(clipped),
      })
    }
  }
}
const groups = Object.entries(pooled).map(([name, { frames, wall, peak, dom, next }]) => ({
  name, n: frames.length, p50: q(frames, .5), p95: q(frames), max: Math.max(...frames), wallP95: q(wall),
  peakN: peak.length, peakP95: peak.length ? q(peak) : null,
  keys: next.length, domMed: q(dom, .5), domMax: Math.max(...dom), nextMed: q(next, .5), nextMax: Math.max(...next),
}))
const inputs = Object.entries(actions).map(([action, { dom, next }]) => ({
  action, n: next.length, domMed: q(dom, .5), domMax: Math.max(...dom),
  nextMed: q(next, .5), nextMax: Math.max(...next),
}))
const states = read('switches').states.map(s => ({
  cycle: s.cycle, stage: s.stage, workshop: s.workshop, village: s.village,
  fieldCanvases: s.fieldCanvases, lost: s.lost, audio: [s.created, s.closed, s.destroyed],
  keys: s.keyboard, workers: s.workers, heapMiB: round(s.heap.usedSize / 1048576),
  nodes: s.dom.nodes, listeners: s.dom.jsEventListeners,
}))
console.log(JSON.stringify({ identity, completed, launches, samples, groups, inputs, lanternRelease, states }, null, 2))
