import { readFile } from 'node:fs/promises'
import { expect, isolate, test, type Page } from './fixture'
import AxeBuilder from '@axe-core/playwright'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const input = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true })
const result = (page: Page) => page.locator('.travel-result')
const cast = (page: Page) => button(page, '施法 F5')

async function openWorkshop(page: Page) {
  await page.goto('/#workshop')
  await expect(page.getByTestId('phase')).toHaveText('预演', { timeout: 45000 })
  await button(page, '编写法术').click()
}
async function sample(page: Page, name: string) {
  await button(page, '法术库').click()
  if (name !== '星爆术') await button(page, '村庄法术').click()
  await page.getByRole('button', { name: new RegExp('^' + name) }).click()
  await expect(page.getByTestId('phase')).toHaveText('已就绪')
}
async function save(page: Page, name: string) {
  await button(page, '保存法术').click()
  await page.getByLabel('法术名称').fill(name)
  await button(page, '保存').click()
  await expect(page.locator('.notice')).toContainText('已保存')
  await button(page, '关闭消息').click()
}
async function download(page: Page, name: RegExp) {
  await button(page, '导入与导出').click()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name }).click()
  return readFile(await (await pending).path(), 'utf8')
}

test.describe('旅行法术工坊', () => {
  test.describe.configure({ timeout: 120000 })

  test('真正的 Worker 回包乱序、失效或失败均保留上版，能撤销、重试和回到原稿', async ({ page }) => {
    // Hold one actual response until explicitly released. No timings, fake
    // compiler or production test flags are required for the race.
    await page.addInitScript(() => {
      window.Worker = class extends Worker {
        constructor(url: URL | string, options?: WorkerOptions) {
          super(url, options)
          this.addEventListener('message', event => {
            const response = event.data?.result
            if (!(response?.program ?? response)?.travelParameter) return
            const root = document.documentElement
            const mode = root.dataset.nextBuild
            if (!mode) return
            delete root.dataset.nextBuild
            if (mode === 'fail' || mode === 'hold-error') {
              delete event.data.result
              event.data.error = { code: -32603, message: '测试构建失败' }
              if (mode === 'fail') return
            }
            event.stopImmediatePropagation()
            root.dataset.held = 'yes'
            window.addEventListener('release-build', () => {
              delete root.dataset.held
              this.dispatchEvent(new MessageEvent('message', { data: event.data }))
            }, { once: true })
          })
        }
      }
    })
    const intercept = (mode: 'hold' | 'hold-error' | 'fail') => page.evaluate(m => { document.documentElement.dataset.nextBuild = m }, mode)
    const release = () => page.evaluate(() => { window.dispatchEvent(new Event('release-build')) })
    const held = () => expect(page.locator('html')).toHaveAttribute('data-held', 'yes')
    await openWorkshop(page)
    await sample(page, '星花庭')
    const petals = input(page, '花瓣数')
    const alert = page.getByRole('region', { name: '旅行法术调参' }).getByRole('alert')
    await expect(petals).toHaveValue('6')
    await expect(result(page)).toContainText('预计 30 星')
    await expect(result(page)).toContainText('尚未试放')
    await intercept('hold')
    await petals.fill('4')
    await held()
    await expect(cast(page)).toBeDisabled()
    await petals.fill('2')
    await expect(cast(page)).toBeEnabled()
    await release()
    await expect(result(page)).toContainText('预计 10 星')
    const text = await download(page, /^源代码/)
    expect(text).toContain('let petals = 2;')
    expect(text).toContain('wait_ticks(6);')
    await cast(page).click()
    await expect(result(page)).toContainText('实测峰值 10 星')
    await button(page, '撤销').click()
    await expect(petals).toHaveValue('6')
    await expect(cast(page)).toBeEnabled()
    await expect(result(page)).toContainText('尚未试放')
    await intercept('hold-error')
    await petals.fill('4')
    await held()
    await petals.press('ArrowDown')
    await expect(petals).toHaveValue('3')
    await expect(cast(page)).toBeEnabled()
    await release()
    await expect(alert).toHaveCount(0)
    await expect(result(page)).toContainText('预计 15 星')
    await petals.press('Control+z')
    await expect(petals).toHaveValue('6')
    await expect(cast(page)).toBeEnabled()
    await intercept('fail')
    await petals.fill('3')
    await expect(alert).toContainText('测试构建失败')
    expect(await download(page, /^源代码/)).toContain('let petals = 6;')
    await button(page, '重试').click()
    await expect(cast(page)).toBeEnabled()
    await expect(result(page)).toContainText('预计 15 星')
    await button(page, '返回原稿').click()
    await expect(cast(page)).toBeEnabled()
    await expect(petals).toHaveValue('6')
    await button(page, '编辑独立图').click()
    await expect(page.locator('.filename')).toHaveText('Sunbloom.asm')
    await intercept('hold')
    await petals.fill('3')
    await held()
    await petals.fill('0')
    await release()
    await expect(alert).toContainText('1 至 6')
    await expect(result(page)).toContainText('仍为 6 瓣')
    await expect(button(page, '增加花瓣数')).toBeDisabled()
    await button(page, '恢复为 6').click()
    await expect(petals).toHaveValue('6')
    await intercept('fail')
    await petals.fill('2')
    await expect(alert).toContainText('测试构建失败')
    await petals.press('Escape')
    await expect(alert).toHaveCount(0)
    await expect(petals).toHaveValue('6')
    await intercept('hold')
    await petals.fill('4')
    await held()
    await petals.fill('1')
    await expect(cast(page)).toBeEnabled()
    await release()
    await button(page, '常量').click()
    await expect(page.getByLabel('常量值')).toHaveValue('1')
    await button(page, '回到源码').click()
    await expect(page.locator('.filename')).toHaveText('Sunbloom.arc')
    await expect(petals).toHaveValue('6')
  })

  test('剪贴板不可用时可以手动复制，分享的是校验后重新绘制的 SVG', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined })
    })
    await openWorkshop(page)
    const svg = await readFile(new URL('../../docs/examples/Sunbloom-2.svg', import.meta.url), 'utf8')
    await button(page, '导入与导出').click()
    await page.getByRole('button', { name: /^粘贴 SVG/ }).click()
    // Whitespace of a received file must never reach a new export verbatim.
    await page.locator('.svg-transfer').fill('\n   ' + svg + '   ')
    await button(page, '校验并导入').click()
    await expect(input(page, '花瓣数')).toHaveValue('2')
    await button(page, '导入与导出').click()
    await page.getByRole('button', { name: /^分享 SVG/ }).click()
    await button(page, '复制 SVG 内容').click()
    await expect(page.getByRole('dialog')).toContainText('请复制下方内容')
    const manual = page.getByLabel('待复制的 SVG')
    await expect(manual).toBeVisible()
    const text = await manual.inputValue()
    expect(text.startsWith('<svg')).toBe(true)
    expect(text.endsWith('</svg>')).toBe(true)
    expect(text).toBe(svg.trim())
    const saved = page.waitForEvent('download')
    await button(page, '下载 SVG 文件').click()
    expect(await readFile(await (await saved).path(), 'utf8')).toBe(text)
  })

  test('同名源码与图分别保存，独立图经 SVG 到另一个上下文仍可改写', async ({ page, browser, baseURL }) => {
    await page.addInitScript(() => {
      // Use a private in-memory clipboard for this test. Never change the OS clipboard.
      Object.defineProperty(navigator, 'clipboard', { value: {
        writeText: async (svg: string) => { Object.defineProperty(window, 'testSvg', { value: svg }) },
      } })
    })
    await openWorkshop(page)
    await sample(page, '翡翠环')
    const count = input(page, '每圈星数')
    await count.fill('5')
    await save(page, '双环')
    await button(page, '编辑独立图').click()
    await expect(page.locator('.filename')).toHaveText('JadeWard.asm')
    await count.fill('6')
    await save(page, '双环')
    await button(page, '回到源码').click()
    await expect(page.locator('.filename')).toHaveText('JadeWard.arc')
    await expect(count).toHaveValue('5')
    await button(page, '法术库').click()
    await button(page, '我的法术 · 2').click()
    await expect(page.getByRole('button', { name: /双环.*JadeWard\.arc/ })).toBeVisible()
    await page.getByRole('button', { name: /双环.*JadeWard\.acn\.json/ }).click()
    await expect(count).toHaveValue('6')
    await button(page, '导入与导出').click()
    await page.getByRole('button', { name: /^分享 SVG/ }).click()
    await button(page, '复制 SVG 内容').click()
    await expect(page.getByRole('dialog')).toContainText('已复制')
    const svg = await page.evaluate<string>(() => Reflect.get(window, 'testSvg'))
    expect(svg.startsWith('<svg')).toBe(true)
    expect(svg.includes('let count')).toBe(false)
    const recipient = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true })
    try {
      await isolate(recipient)
      const second = await recipient.newPage()
      await openWorkshop(second)
      await button(second, '导入与导出').tap()
      await second.getByRole('button', { name: /^粘贴 SVG/ }).tap()
      await second.locator('.svg-transfer').fill(svg)
      await button(second, '校验并导入').tap()
      const stars = input(second, '每圈星数')
      await expect(stars).toHaveValue('6')
      await expect(second.getByTestId('phase')).toHaveText('已就绪')
      await expect(button(second, '回到源码')).toHaveCount(0)
      await button(second, '减少每圈星数').tap()
      await expect(cast(second)).toBeEnabled()
      await expect(stars).toHaveValue('5')
      await cast(second).tap()
      await expect(result(second)).toContainText('实测峰值 10 星')
      await button(second, '返回原稿').tap()
      await expect(stars).toHaveValue('6')
      await expect(cast(second)).toBeEnabled()
      await expect(result(second)).toContainText('尚未试放')
      for (const [width, height] of [[320, 640], [390, 844], [820, 390]]) {
        await second.setViewportSize({ width, height })
        expect(await second.locator('.travel-tuner').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      }
    } finally { await recipient.close() }
  })

  test('同名自创程序保留通用入口，非法拖入不替换；星爆术 SVG 可复现实际伤害', async ({ page }) => {
    await openWorkshop(page)
    const drop = async (name: string, value: string) => page.locator('.app').evaluate((el, { name, value }) => {
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(new File([value], name))
      el.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }))
    }, { name, value })
    await drop('Sunbloom.arc', 'spell Sunbloom() { let petals = 6; wait_ticks(petals); }')
    await expect(page.locator('.filename')).toHaveText('Sunbloom.arc')
    await expect(page.locator('.travel-tuner')).toHaveCount(0)
    await button(page, '常量').click()
    await expect(page.getByLabel('常量值')).toHaveValue('6')
    await drop('invalid.svg', '<svg onload="bad()"/>')
    await expect(page.locator('.notice.error')).toBeVisible()
    await expect(page.locator('.filename')).toHaveText('Sunbloom.arc')
    await button(page, '关闭消息').click()
    await sample(page, '星爆术')
    const stats = page.locator('.momentum-stats')
    await expect(stats).toBeVisible()
    await cast(page).click()
    await expect(page.getByTestId('phase')).toHaveText('已完成', { timeout: 30000 })
    await expect(stats).toContainText('400 MP')
    await expect(stats).toContainText('6.00 m')
    await expect(page.locator('.momentum-hits > div')).toHaveCount(7)
    const original = await stats.innerText()
    await drop('CometBurst.svg', await download(page, /^魔法阵 SVG/))
    await expect(page.locator('.filename')).toHaveText('CometBurst.asm')
    await page.getByRole('tab', { name: '动量与伤害' }).click()
    await cast(page).click()
    await expect(page.getByTestId('phase')).toHaveText('已完成', { timeout: 30000 })
    await expect(stats).toHaveText(original, { useInnerText: true })
    await button(page, '重置世界').click()
    await expect(page.locator('.momentum-hits')).toHaveCount(0)
    await sample(page, '翡翠环')
    const audit = await new AxeBuilder({ page }).include('.travel-tuner').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    expect(audit.violations.map(v => v.id)).toEqual([])
  })

  for (const touch of [false, true]) {
    test((touch ? '触屏' : '键鼠') + '从法术书调参，回村重开原章并实际施放第六格', async ({ browser, baseURL }) => {
      const context = await browser.newContext({ baseURL, hasTouch: touch, viewport: touch
        ? { width: 390, height: 844 } : { width: 1280, height: 800 } })
      try {
        await isolate(context)
        const page = await context.newPage()
        const hud = page.getByTestId('village-hud')
        const press = (label: string) => touch ? button(page, label).tap() : button(page, label).click()
        await page.goto('/#village')
        await expect(hud).toBeVisible({ timeout: 45000 })
        if (touch) await page.locator('.v-quest').tap()
        else await page.keyboard.press('j')
        const twins = page.getByTitle('进入双生花庭', { exact: true })
        if (touch) await twins.tap()
        else await twins.click()
        await expect(hud).toHaveAttribute('data-chapter', 'twins')
        await expect(hud).toHaveAttribute('data-slot', '3')
        if (touch) await press('法术书')
        else await page.keyboard.press('b')
        await press(touch ? '在工坊编辑翡翠环' : '在工坊编辑星花庭')
        await expect(button(page, '回村重开')).toBeVisible({ timeout: 45000 })
        if (touch) {
          for (let i = 0; i < 4; i++) await press('减少每圈星数')
        } else {
          await input(page, '花瓣数').focus()
          await page.keyboard.press('2')
        }
        await expect(result(page)).toContainText('预计 10 星')
        await press('回村重开')
        await expect(hud).toHaveAttribute('data-chapter', 'twins', { timeout: 45000 })
        await expect(hud).toHaveAttribute('data-slot', '6')
        if (touch) { await press('地面布阵 E'); await press('确认 E') }
        else { await page.keyboard.press('e'); await page.keyboard.press('e') }
        await expect(hud).toHaveAttribute('data-entities', '10', { timeout: 20000 })
        await press('返回工坊')
        await expect(button(page, '回村重开')).toHaveCount(0)
        await expect(result(page)).toContainText('预计 10 星')
      } finally { await context.close() }
    })
  }
})
