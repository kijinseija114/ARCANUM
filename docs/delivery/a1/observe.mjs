// 仅在新建的 Playwright 页内读取公开 DOM、事件、rAF 和 Performance API。
// 无需源码入口、私有 React 属性、计时器替换或游戏调试开关。
export function observe() {
  const select = selector => document.querySelector(selector)
  const now = () => Math.round(performance.now() * 10) / 10
  const work = () => select('[data-testid="phase"]')
  const hud = () => select('[data-testid="village-hud"]')
  const actions = () => select('.v-actions')
  const village = location.hash === '#village'
  const counter = () => select('.telemetry-tag')
  const ready = () => village
    ? !!hud() && document.activeElement === select('canvas.v-world')
    : work()?.textContent === '预演' && counter()?.textContent === 'T+0052' &&
      !!select('.monaco-editor .view-lines')?.getClientRects().length && select('.stage canvas')?.width > 1
  let sample, pending, rafId, buffer
  function check() {
    if (!pending || pending.start == null || pending.dom != null) return
    const feedback = {
      run: () => work()?.textContent === '运行中',
      staff: () => actions()?.dataset.gesture === 'staff',
      ground: () => actions()?.dataset.gesture === 'ground',
      ignite: () => Number(hud().dataset.active) >= 2 && Number(hud().dataset.prepared) === 0,
    }
    if (!feedback[pending.kind]()) return
    const event = pending
    event.dom = now()
    pending = null
    requestAnimationFrame(() => { event.next = now() })
  }
  window.addEventListener('keydown', e => {
    if (!e.isTrusted || !pending || pending.key !== e.code) return
    pending.start = Math.round(e.timeStamp * 10) / 10
    pending.dispatch = now()
    if (!sample.start) sample.start = pending.start
  }, true)
  function frame(stamp) {
    if (!window.a1.readyAt && ready()) {
      window.a1.readyAt = now()
      const canvas = select(village ? 'canvas.v-world' : '.stage canvas')
      buffer = [canvas.width, canvas.height]
    }
    if (sample?.start) {
      const canvas = select(village ? 'canvas.v-world' : '.stage canvas')
      const timestamp = Math.round(stamp * 10) / 10
      const wall = now()
      const data = hud()?.dataset
      if (document.hidden) sample.hidden = true
      sample.raf.push(timestamp)
      sample.wall.push(wall)
      const tick = village ? Number(data?.tick) : Number(counter()?.textContent.slice(2))
      const entities = village ? Number(data?.entities) : Number(select('[data-testid="entities"]')?.textContent)
      const active = village ? Number(data?.active) : Number(work()?.textContent === '运行中')
      const row = [sample.raf.length - 1, wall, tick, entities, active, canvas.width, canvas.height]
      // 保存每次 HUD 变化及其首次观测帧，供离线重算。初始帧和停表前的最后帧也可复原。
      const last = sample.hud.at(-1)
      if (!last || row.slice(2).some((value, index) => last[index + 2] !== value)) sample.hud.push(row)
    }
    if (!window.a1.readyAt || sample) rafId = requestAnimationFrame(frame)
  }
  let listener
  window.a1 = {
    readyAt: null,
    cold() {
      const canvas = select(village ? 'canvas.v-world' : '.stage canvas')
      const gl = canvas.getContext('webgl2')
      const ext = gl.getExtension('WEBGL_debug_renderer_info')
      const nav = performance.getEntriesByType('navigation')[0]
      const resources = performance.getEntriesByType('resource').filter(r => r.responseEnd <= this.readyAt)
      return {
        ready: this.readyAt, fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null,
        ttfb: nav.responseStart, dcl: nav.domContentLoadedEventEnd, load: nav.loadEventEnd,
        renderer: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
        viewport: [innerWidth, innerHeight, devicePixelRatio], buffer,
        editor: !!select('.monaco-editor'), resources: resources.length,
        js: resources.map(r => new URL(r.name).pathname.split('/').at(-1)).filter(s => /^[\w.-]+\.js$/.test(s)),
        bytes: resources.reduce((sum, r) => sum + r.encodedBodySize, 0),
      }
    },
    begin(name) {
      if (sample || !this.readyAt) throw Error('Invalid sampling state')
      sample = { name, start: null, hidden: false, raf: [], wall: [], hud: [], events: [] }
      listener = new MutationObserver(check)
      if (village) {
        listener.observe(actions(), { attributeFilter: ['data-gesture'] })
        listener.observe(hud(), { attributeFilter: ['data-active', 'data-prepared'] })
      } else listener.observe(work(), { subtree: true, childList: true, characterData: true })
      rafId = requestAnimationFrame(frame)
    },
    arm(key, kind) {
      if (pending) throw Error('Previous input unobserved')
      pending = { key, kind }
      sample.events.push(pending)
    },
    completed() { return sample.events.at(-1)?.next != null },
    end() {
      cancelAnimationFrame(rafId)
      listener.disconnect()
      const result = sample
      result.end = now()
      result.cleared = village ? hud().dataset.circles === '' && hud().dataset.prepared === '0' &&
        hud().dataset.entities === '0' && hud().dataset.active === '0' : null
      result.passed = village && !!select('.v-complete')
      sample = null
      return result
    },
  }
  requestAnimationFrame(frame)
}
