// 在独立页面做切场检查，避免强制 GC 影响连续帧样本。
export async function switches(page, record) {
  const cdp = await page.context().newCDPSession(page)
  let created = 0, destroyed = 0
  const closed = new Set()
  cdp.on('WebAudio.contextCreated', () => { created++ })
  cdp.on('WebAudio.contextChanged', ({ context }) => {
    if (context.contextState === 'closed') closed.add(context.contextId)
  })
  cdp.on('WebAudio.contextWillBeDestroyed', () => { destroyed++ })
  await cdp.send('WebAudio.enable')
  await page.goto('/')
  await page.waitForFunction(() => document.querySelector('[data-testid="phase"]')?.textContent === '预演' &&
    !!document.querySelector('.monaco-editor .view-lines') && document.querySelector('.stage canvas')?.width > 1)
  await page.evaluate(() => { window.a1Lost = 0 })
  record.states = []
  async function read(stage, cycle) {
    await page.waitForTimeout(stage === 'settled' ? 5000 : 500)
    await cdp.send('HeapProfiler.collectGarbage')
    const state = await page.evaluate(() => {
      const w = document.querySelector('.stage canvas')
      const v = document.querySelector('.v-world')
      const d = document.querySelector('.v-hud')?.dataset
      return {
        time: performance.now(), workshop: [w.width, w.height],
        village: v && [v.width, v.height], active: Number(d?.active ?? 0), entities: Number(d?.entities ?? 0),
        fieldCanvases: document.querySelectorAll('canvas.v-world').length,
        lost: window.a1Lost, workshopTick: Number(document.querySelector('.telemetry-tag')?.textContent.slice(2)),
      }
    })
    const heap = await cdp.send('Runtime.getHeapUsage')
    const dom = await cdp.send('Memory.getDOMCounters')
    const keyboard = {}
    for (const expression of ['window', 'document']) {
      const objectGroup = 'a1-snapshot'
      const { result: { objectId } } = await cdp.send('Runtime.evaluate', { expression, objectGroup })
      try {
        const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId })
        for (const { type } of listeners) if (['keydown', 'keyup', 'blur', 'visibilitychange'].includes(type)) {
          keyboard[type] = (keyboard[type] ?? 0) + 1
        }
      } finally { await cdp.send('Runtime.releaseObjectGroup', { objectGroup }) }
    }
    record.states.push({ stage, cycle, ...state, heap, dom, keyboard, workers: page.workers().length,
      created, closed: closed.size, destroyed })
  }
  await read('base', 0)
  for (let cycle = 1; cycle <= 3; cycle++) {
    await page.getByRole('button', { name: '进入星栖村', exact: true }).click()
    await page.locator('.v-hud').waitFor()
    await page.locator('canvas.v-world').evaluate(canvas => {
      canvas.addEventListener('webglcontextlost', () => { window.a1Lost++ }, { once: true })
    })
    await page.getByRole('button', { name: '开启音效', exact: true }).click()
    await page.keyboard.press('2')
    await page.keyboard.press('q')
    await page.waitForFunction(() => document.querySelector('.v-hud')?.dataset.entities === '18')
    await read('active', cycle)
    await page.getByRole('button', { name: '返回工坊', exact: true }).click()
    await page.waitForFunction(() => !document.querySelector('canvas.v-world') &&
      document.querySelector('.stage canvas')?.width > 1)
    await read('return', cycle)
  }
  await read('settled', 3)
  await cdp.detach()
}
