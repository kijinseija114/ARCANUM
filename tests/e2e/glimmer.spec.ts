import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const hud = (page: Page) => page.getByTestId('village-hud')
const stepper = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true })
const press = (target: Locator, touch = false) => touch ? target.tap() : target.click()
const quest = (page: Page) => page.locator('.v-quest')
const shelf = (page: Page) => page.locator('.revision-entry').first()

async function checkAttempt(page: Page, slot: number, old?: string | null) {
  const ui = hud(page)
  await expect(ui).toHaveAttribute('data-chapter', 'twins', { timeout: 45000 })
  await expect(ui).toHaveAttribute('data-variant', 'glimmer')
  await expect(ui).toHaveAttribute('data-rule-version', '1')
  await expect(ui).toHaveAttribute('data-slot', String(slot))
  await expect(ui).toHaveAttribute('data-attempt', /.+/)
  if (old) await expect(ui).not.toHaveAttribute('data-attempt', old)
  await expect(ui).toHaveAttribute('data-complete', 'false')
  await expect(ui).toHaveAttribute('data-entities', '0')
  return ui.getAttribute('data-attempt')
}

async function enter(page: Page, touch = false) {
  await page.goto('/#village')
  await expect(hud(page)).toHaveAttribute('data-chapter', 'lantern', { timeout: 45000 })
  if (touch) await quest(page).tap()
  else await page.keyboard.press('m')
  await press(page.getByTitle('进入微光委托'), touch)
  return checkAttempt(page, 3)
}

async function rewriteSun(page: Page, touch = false) {
  await press(quest(page), touch)
  await press(button(page, '调整花瓣数'), touch)
  await expect(stepper(page, '花瓣数')).toHaveValue('6', { timeout: 45000 })
  await expect(page.getByLabel('返回微光委托')).toContainText('规则 v1')
  await expect(page.getByLabel('返回微光委托')).toContainText('回村将重开本局')
  if (touch) {
    for (let i = 0; i < 4; i++) await button(page, '减少花瓣数').tap()
  } else {
    await stepper(page, '花瓣数').focus()
    await page.keyboard.press('2')
  }
  await expect(page.locator('.travel-result')).toContainText('预计 10 星')
  await expect(button(page, '回村重开')).toBeEnabled()
}

async function prepare(page: Page, count: number, touch = false) {
  if (touch) {
    await button(page, '地面布阵 E').tap()
    await page.locator('.v-store').tap()
  } else {
    await page.keyboard.press('e')
    await page.keyboard.press('f')
  }
  await expect(hud(page)).toHaveAttribute('data-prepared', String(count))
  await expect(page.locator('.v-actions')).not.toHaveAttribute('data-gesture', 'ground')
}

async function ignite(page: Page, touch = false) {
  if (touch) await page.locator('.v-store').tap()
  else await page.keyboard.press('f')
  await expect(hud(page)).toHaveAttribute('data-entities', '20')
  await expect(hud(page)).toHaveAttribute('data-complete', 'true', { timeout: 25000 })
  expect(await page.evaluate(() => localStorage.getItem('arcanum.village.journey.v1'))).toBeNull()
}

async function download(page: Page, control: Locator, touch = false) {
  const pending = page.waitForEvent('download')
  await press(control, touch)
  const file = await pending
  return { name: file.suggestedFilename(), text: await readFile(await file.path(), 'utf8') }
}

async function editSource(page: Page, source: string) {
  await page.locator('.monaco-editor .overflow-guard').first().click({ position: { x: 85, y: 32 } })
  await page.keyboard.press('Control+Home')
  await page.keyboard.press('Control+a')
  await page.locator('.monaco-editor textarea.inputarea').first().evaluate((input, value) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', value)
    input.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }))
  }, source)
  await expect(page.getByLabel('未保存')).toBeAttached()
}

async function archive(page: Page) {
  return page.evaluate(async () => {
    if (!(await indexedDB.databases()).some(d => d.name === 'arcanum-commissions')) return
    return new Promise<{ attempts: number; snapshots: number; saved: number }>((resolve, reject) => {
      const request = indexedDB.open('arcanum-commissions')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        const tx = db.transaction(['attempts', 'revisions'])
        const history = tx.objectStore('attempts').getAll()
        const count = tx.objectStore('revisions').count()
        tx.oncomplete = () => {
          db.close()
          resolve({ attempts: history.result.length, snapshots: count.result, saved: history.result.filter(s => s.savedAt).length })
        }
      }
    })
  })
}

test.describe('B9 · 微光委托', () => {
  test.describe.configure({ timeout: 180000 })

  test('全新会话从通用工坊装入无源码 SVG，改写同名独立图后旧修订保持原值', async ({ page }) => {
    const initial = await enter(page)
    await quest(page).click()
    await button(page, '通用工坊').click()
    await expect(button(page, '回村重开')).toBeEnabled({ timeout: 45000 })
    await page.getByLabel('导入法术文件').setInputFiles('docs/examples/JadeWard-5.svg')
    await expect(stepper(page, '每圈星数')).toHaveValue('5')
    await expect(button(page, '回到源码')).toHaveCount(0)
    await button(page, '回村重开').click()
    await checkAttempt(page, 6, initial)
    await prepare(page, 1)
    await prepare(page, 2)
    await page.keyboard.press('2')
    await ignite(page)
    await page.locator('.v-complete').click()
    await expect(page.locator('.v-glimmer')).toContainText('首次达标 2,132 MP')
    await button(page, '保存这一版').click()
    await expect(button(page, '已保存到委托修订')).toBeVisible()
    const graph = await download(page, button(page, '导出右印'))
    expect(graph.name).toMatch(/\.acn\.json$/)
    expect(JSON.parse(graph.text).nodes.every((n: { span?: unknown }) => !n.span)).toBe(true)
    await button(page, '继续旅途').click()
    await button(page, '返回工坊').click()
    await stepper(page, '每圈星数').fill('4')
    await expect(button(page, '回村重开')).toBeEnabled()
    await button(page, '法术库').click()
    await button(page, '委托修订').click()
    await shelf(page).getByLabel('查看左印修订').click()
    await expect(shelf(page).locator('.revision-preview')).toContainText('每圈星数 5')
    await expect(shelf(page)).toContainText('2,132 MP')
    expect(await download(page, shelf(page).getByLabel('导出左印'))).toEqual(graph)
    await button(page, '关闭修订预览').click()
    await expect(shelf(page).getByLabel('查看左印修订')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(stepper(page, '每圈星数')).toHaveValue('4')
    await expect(page.locator('.travel-result')).toContainText('预计 8 星')
    await expect(page.getByLabel('未保存')).toBeAttached()
  })

  test('非法源码留在工坊可修正，普通旅途只停用第六格，直接刷新不重放委托', async ({ page }) => {
    const start = await enter(page)
    await rewriteSun(page)
    await editSource(page, 'spell Damaged(')
    await button(page, '回村重开').click()
    await expect(page.locator('.notice.error')).toBeVisible()
    await expect(page.getByLabel('返回微光委托')).toBeVisible()
    await expect(hud(page)).toHaveCount(0)
    await button(page, '关闭消息').click()
    const jade = (await readFile('src/field/spells/JadeWard.arc', 'utf8')).replace('let count = 9;', 'let count = 5;')
    await editSource(page, jade)
    await button(page, '回村重开').click()
    await checkAttempt(page, 6, start)
    await expect(page.locator('.v-equipped')).toContainText('JadeWard')
    await button(page, '返回工坊').click()
    await expect(stepper(page, '每圈星数')).toHaveValue('5')
    await editSource(page, 'spell AnotherBadDraft(')
    await button(page, '回村重开').click()
    await expect(page.locator('.notice.error')).toBeVisible()
    await button(page, '普通旅途').click()
    await expect(hud(page)).toHaveAttribute('data-chapter', 'twins', { timeout: 45000 })
    await expect(hud(page)).not.toHaveAttribute('data-variant', /.+/)
    await expect(hud(page)).toHaveAttribute('data-slot', '3')
    await expect(page.locator('.v-slot:enabled')).toHaveCount(5)
    await expect(page.locator('.v-slot').last()).toBeDisabled()
    await page.keyboard.press('j')
    await page.getByTitle('进入微光委托').click()
    await checkAttempt(page, 3)
    await quest(page).click()
    await button(page, '调整花瓣数').click()
    await expect(stepper(page, '花瓣数')).toHaveValue('6')
    await button(page, '取消改写').click()
    await expect(page.locator('.monaco-editor .view-lines').first()).toContainText('AnotherBadDraft')
    await expect(button(page, '回村重开')).toHaveCount(0)
    await button(page, '进入星栖村').click()
    await expect(hud(page)).toHaveAttribute('data-chapter', 'twins', { timeout: 45000 })
    await expect(hud(page)).not.toHaveAttribute('data-variant', /.+/)
    await page.keyboard.press('j')
    await page.getByTitle('进入微光委托').click()
    await checkAttempt(page, 3)
    page.on('dialog', dialog => void dialog.accept())
    await page.reload()
    await expect(hud(page)).toHaveAttribute('data-chapter', 'lantern', { timeout: 45000 })
    await expect(hud(page)).not.toHaveAttribute('data-attempt', /.+/)
    await expect(hud(page)).not.toHaveAttribute('data-rule-version', /.+/)
    await expect(hud(page)).toHaveAttribute('data-slot', '1')
  })

  test('在回村校验中取消，旧 Worker 响应不会替换原稿或跳走', async ({ page }) => {
    await page.addInitScript(() => {
      window.Worker = class extends Worker {
        constructor(url: URL | string, options?: WorkerOptions) {
          super(url, options)
          this.addEventListener('message', e => {
            const { dataset } = document.documentElement
            if (!dataset.holdReturn || !e.data?.result?.program?.travelParameter) return
            delete dataset.holdReturn
            e.stopImmediatePropagation()
            dataset.heldReturn = 'yes'
            window.addEventListener('release-return', () => {
              this.dispatchEvent(new MessageEvent('message', { data: e.data }))
              delete dataset.heldReturn
            }, { once: true })
          })
        }
      }
    })
    await enter(page)
    await rewriteSun(page)
    await page.evaluate(() => { document.documentElement.dataset.holdReturn = 'yes' })
    await button(page, '回村重开').click()
    await expect(page.locator('html')).toHaveAttribute('data-held-return', 'yes')
    await button(page, '取消改写').click()
    await expect(page.locator('.filename')).not.toHaveText('Sunbloom.arc')
    const original = await page.locator('.filename').innerText()
    await page.evaluate(() => window.dispatchEvent(new Event('release-return')))
    await expect(page.locator('html')).not.toHaveAttribute('data-held-return', 'yes')
    await button(page, '编译 Ctrl + Enter').click()
    await expect(page.locator('.notice')).toContainText('编译通过')
    await expect(page.locator('.filename')).toHaveText(original, { useInnerText: true })
    await expect(hud(page)).toHaveCount(0)
    await expect(page).not.toHaveURL(/#village/)
  })

  test('键鼠重开后按 R 重试，再回工坊换独立图。两印不同，换槽后仍能按修订导出', async ({ page }, info) => {
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.message))
    const initial = await enter(page)
    await rewriteSun(page)
    await page.screenshot({ path: info.outputPath('workshop.jpg'), quality: 87 })
    await button(page, '回村重开').click()
    const first = await checkAttempt(page, 6, initial)
    await page.keyboard.press('r')
    const second = await checkAttempt(page, 6, first)
    await prepare(page, 1)
    await prepare(page, 2)
    await ignite(page)
    await page.keyboard.press('1')
    await expect(hud(page)).toHaveAttribute('data-slot', '1')
    await page.locator('.v-complete').click()
    await expect(page.locator('.v-glimmer')).toContainText('首次达标 2,116 MP')
    await expect.poll(() => archive(page)).toEqual({ attempts: 1, snapshots: 0, saved: 0 })
    await button(page, '保存这一版').click()
    await expect(button(page, '已保存到委托修订')).toBeVisible()
    await expect.poll(() => archive(page)).toEqual({ attempts: 1, snapshots: 1, saved: 1 })
    const sun = await download(page, button(page, '导出左印'))
    expect(sun.name).toMatch(/\.arc$/)
    expect(sun.text).toContain('let petals = 2;')
    await page.getByText('换种解法', { exact: true }).click()
    await button(page, '调整每圈星数').click()
    await expect(stepper(page, '每圈星数')).toHaveValue('9')
    await button(page, '编辑独立图').click()
    await expect(button(page, '回到源码')).toBeVisible()
    await stepper(page, '每圈星数').fill('5')
    await expect(button(page, '回村重开')).toBeEnabled()
    await button(page, '回村重开').click()
    await checkAttempt(page, 6, second)
    await quest(page).click()
    await page.getByText('已保存的委托修订', { exact: true }).click()
    await button(page, '用左印修订留阵').click()
    await expect(hud(page)).toHaveAttribute('data-prepared', '1')
    await expect(page.locator('.v-actions')).not.toHaveAttribute('data-gesture', 'ground')
    await prepare(page, 2)
    await ignite(page)
    await page.keyboard.press('4')
    await expect(hud(page)).toHaveAttribute('data-slot', '4')
    await expect(hud(page)).toHaveAttribute('data-active', '0', { timeout: 35000 })
    await expect(page.getByTestId('journey-goal')).toHaveText('达标 · 左 10 · 右 10 星')
    await page.locator('.v-complete').click()
    await expect(page.locator('.v-glimmer')).toContainText('自然结束 8,764 MP')
    await button(page, '保存这一版').click()
    await expect(button(page, '已保存到委托修订')).toBeVisible()
    await expect.poll(() => archive(page)).toEqual({ attempts: 2, snapshots: 2, saved: 2 })
    await page.screenshot({ path: info.outputPath('mixed.jpg'), quality: 87 })
    expect(await download(page, button(page, '导出左印'))).toEqual(sun)
    const graph = await download(page, button(page, '导出右印'))
    expect(graph.name).toMatch(/\.acn\.json$/)
    expect(JSON.parse(graph.text).nodes.length).toBeGreaterThan(0)
    await button(page, '继续旅途').click()
    await button(page, '返回工坊').click()
    await expect(stepper(page, '每圈星数')).toHaveValue('5')
    await button(page, '法术库').click()
    await page.getByRole('button', { name: /^我的法术/ }).click()
    await expect(page.locator('.library-entry.local')).toContainText('Sunbloom · 自动备份')
    await button(page, '委托修订').click()
    await shelf(page).getByLabel('查看左印修订').click()
    await expect(shelf(page).locator('pre')).toHaveText(sun.text)
    await shelf(page).getByLabel('查看右印修订').click()
    const picture = shelf(page).getByRole('img', { name: 'JadeWard 的符文图' })
    await expect(picture).toBeVisible()
    await expect.poll(() => picture.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    await expect(shelf(page).locator('.revision-preview')).toContainText('每圈星数 5')
    await page.screenshot({ path: info.outputPath('revision.jpg'), quality: 87 })
    await shelf(page).getByText('查看符文图 JSON', { exact: true }).click()
    await expect(shelf(page).locator('pre')).toHaveText(graph.text)
    expect(await download(page, shelf(page).getByLabel('导出右印'))).toEqual(graph)
    await page.keyboard.press('Escape')
    await expect(stepper(page, '每圈星数')).toHaveValue('5')
    await button(page, '回到源码').click()
    await expect(stepper(page, '每圈星数')).toHaveValue('9')
    await button(page, '取消改写').click()
    await expect(stepper(page, '每圈星数')).toHaveValue('5')
    await expect(button(page, '回到源码')).toBeVisible()
    await expect(button(page, '回村重开')).toHaveCount(0)
    page.on('dialog', dialog => void dialog.accept())
    await page.reload()
    await expect(button(page, '法术库')).toBeEnabled({ timeout: 45000 })
    await button(page, '法术库').click()
    await button(page, '委托修订').click()
    await expect(page.locator('.revision-entry')).toHaveCount(2)
    await expect(shelf(page)).toContainText('自然结束 8,764 MP')
    await expect(page.locator('.revision-entry').last()).toContainText('已离场，无自然结束耗蓝')
    expect(await download(page, shelf(page).getByLabel('导出左印'))).toEqual(sun)
    expect(await download(page, shelf(page).getByLabel('导出右印'))).toEqual(graph)
    await shelf(page).getByLabel('查看右印修订').click()
    const svg = await download(page, button(page, '导出 SVG'))
    await page.keyboard.press('Escape')
    await page.getByLabel('导入法术文件').setInputFiles({
      name: 'restored.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg.text),
    })
    await expect(stepper(page, '每圈星数')).toHaveValue('5')
    await expect(page.locator('.filename')).toHaveText('JadeWard.asm')
    expect(errors).toEqual([])
  })

  test('浏览器禁用委托库时仍能导出，恢复后可重试。旧局保存不会覆盖新局', async ({ page }) => {
    await page.addInitScript(() => {
      const open = IDBFactory.prototype.open
      IDBFactory.prototype.open = function (name, version) {
        if (name === 'arcanum-commissions' && !document.documentElement.dataset.unblocked) {
          throw new DOMException('disabled', 'SecurityError')
        }
        return open.call(this, name, version)
      }
    })
    await enter(page)
    await rewriteSun(page)
    await button(page, '回村重开').click()
    const attempt = await checkAttempt(page, 6)
    await prepare(page, 1)
    await prepare(page, 2)
    await ignite(page)
    await page.locator('.v-complete').click()
    await expect(page.locator('.v-glimmer')).toContainText('成绩暂未写入本机')
    await button(page, '保存这一版').click()
    await expect(button(page, '重试保存')).toBeVisible()
    const recovered = await download(page, button(page, '导出左印'))
    expect(recovered.text).toContain('let petals = 2;')
    await page.evaluate(() => { document.documentElement.dataset.unblocked = 'yes' })
    await button(page, '重试保存').click()
    await expect(button(page, '已保存到委托修订')).toBeVisible()
    await page.evaluate(() => { delete document.documentElement.dataset.unblocked })
    await button(page, '继续旅途').click()
    await page.keyboard.press('x')
    await page.locator('.v-complete').click()
    await expect(page.locator('.v-glimmer')).toContainText('已解除，无自然结束耗蓝')
    await expect(page.locator('.v-glimmer')).toContainText('作品已保存，结束成绩未写入')
    await expect(button(page, '重试保存')).toBeVisible()
    await page.evaluate(() => { document.documentElement.dataset.unblocked = 'yes' })
    await button(page, '重试保存').click()
    await expect(button(page, '已保存到委托修订')).toBeVisible()
    await button(page, '重新挑战').click()
    await checkAttempt(page, 6, attempt)
    await quest(page).click()
    await expect(button(page, '已保存到委托修订')).toHaveCount(0)
    await page.getByText('已保存的委托修订', { exact: true }).click()
    await expect(shelf(page)).toContainText('已解除，无自然结束耗蓝')
    expect(await download(page, shelf(page).getByLabel('导出左印'))).toEqual(recovered)
    await button(page, '继续旅途').click()
    const old = await hud(page).getAttribute('data-attempt')
    await prepare(page, 1)
    await prepare(page, 2)
    await ignite(page)
    await page.locator('.v-complete').click()
    // Delay the actual digest used by the explicit save, not the IDB result.
    // The previous attempt's terminal notification arrives before its save.
    await page.evaluate(() => {
      const digest = crypto.subtle.digest.bind(crypto.subtle)
      const gate = new Promise<void>(resolve => window.addEventListener('resume-save', () => {
        crypto.subtle.digest = digest
        resolve()
      }, { once: true }))
      crypto.subtle.digest = async (...args) => {
        const result = await digest(...args)
        document.documentElement.dataset.waitingSave = 'yes'
        await gate
        return result
      }
    })
    await button(page, '保存这一版').click()
    await expect(page.locator('html')).toHaveAttribute('data-waiting-save', 'yes')
    await button(page, '重新挑战').click()
    await checkAttempt(page, 6, old)
    await page.evaluate(() => window.dispatchEvent(new Event('resume-save')))
    await expect.poll(() => archive(page)).toEqual({ attempts: 2, snapshots: 1, saved: 2 })
    await prepare(page, 1)
    await prepare(page, 2)
    await ignite(page)
    await page.locator('.v-complete').click()
    await expect(button(page, '保存这一版')).toBeEnabled()
    await expect.poll(() => archive(page)).toEqual({ attempts: 3, snapshots: 1, saved: 2 })
  })

  test.describe('纯触控', () => {
    test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })
    test('触屏往返、两次留阵、配额失败后导出并重试、普通切关', async ({ page }, info) => {
      await page.addInitScript(() => {
        const put = IDBObjectStore.prototype.put
        IDBObjectStore.prototype.put = function (value, key) {
          if (this.name === 'revisions' && document.documentElement.dataset.full === 'yes') {
            throw new DOMException('quota', 'QuotaExceededError')
          }
          return put.call(this, value, key)
        }
      })
      const initial = await enter(page, true)
      await rewriteSun(page, true)
      await page.screenshot({ path: info.outputPath('touch-workshop.jpg'), quality: 87 })
      await button(page, '回村重开').tap()
      await checkAttempt(page, 6, initial)
      await prepare(page, 1, true)
      await prepare(page, 2, true)
      await ignite(page, true)
      await page.locator('.v-slot').first().tap()
      await expect(hud(page)).toHaveAttribute('data-slot', '1')
      await page.locator('.v-complete').tap()
      await page.evaluate(() => { document.documentElement.dataset.full = 'yes' })
      await button(page, '保存这一版').tap()
      await expect(page.getByRole('dialog', { name: '微光委托' }).getByRole('alert')).toContainText('保存失败')
      await expect.poll(() => archive(page)).toEqual({ attempts: 1, snapshots: 0, saved: 0 })
      expect((await download(page, button(page, '导出右印'), true)).text).toContain('let petals = 2;')
      await page.evaluate(() => { delete document.documentElement.dataset.full })
      await button(page, '重试保存').tap()
      await expect(button(page, '已保存到委托修订')).toBeVisible()
      await expect.poll(() => archive(page)).toEqual({ attempts: 1, snapshots: 1, saved: 1 })
      await page.screenshot({ path: info.outputPath('touch-result.jpg'), quality: 87 })
      await page.setViewportSize({ width: 320, height: 568 })
      await button(page, '查看左印修订').tap()
      await expect(page.getByLabel('左印修订预览')).toContainText('let petals = 2;')
      expect(await page.locator('.v-sheet').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      await button(page, '关闭修订预览').tap()
      await button(page, '选择关卡').tap()
      await page.getByTitle('进入双生花庭', { exact: true }).tap()
      await expect(hud(page)).toHaveAttribute('data-slot', '3')
      await expect(hud(page)).not.toHaveAttribute('data-variant', /.+/)
      await expect(hud(page)).toHaveAttribute('data-chapter', 'twins')
      await button(page, '返回工坊').tap()
      await expect(page.getByLabel('返回微光委托')).toHaveCount(0)
      await expect(stepper(page, '花瓣数')).toHaveValue('2')
      await button(page, '法术库').tap()
      await button(page, '委托修订').tap()
      await shelf(page).getByLabel('查看右印修订').tap()
      await expect(shelf(page).locator('pre')).toContainText('let petals = 2;')
      expect(await page.locator('.modal-body').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      await page.screenshot({ path: info.outputPath('narrow-library.jpg'), quality: 87 })
    })
  })
})
