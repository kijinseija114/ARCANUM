import AxeBuilder from '@axe-core/playwright'
import { isolate, test, expect, type Page } from './fixture'

const errors = new WeakMap<Page, string[]>()
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const hud = (page: Page) => page.getByTestId('village-hud')
const goal = (page: Page) => page.getByTestId('journey-goal')
const key = (page: Page, k: string) => page.keyboard.press(k)

function monitor(page: Page) {
  const issues: string[] = []
  errors.set(page, issues)
  page.on('pageerror', e => issues.push(e.message))
  page.on('console', msg => { if (msg.type() === 'error') issues.push(msg.text()) })
  page.on('request', req => {
    if (req.url().startsWith('http') && !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(req.url())) {
      issues.push('Unexpected external request to ' + new URL(req.url()).origin)
    }
  })
  return issues
}
test.beforeEach(({ page }) => { monitor(page) })
test.afterEach(({ page }) => { expect(errors.get(page)).toEqual([]) })

async function ready(page: Page) {
  await expect(hud(page)).toBeVisible({ timeout: 30000 })
  await expect(page.locator('.v-world')).toBeVisible()
  await expect(page.locator('.v-world')).toBeFocused()
}
async function direct(page: Page) {
  await page.goto('/#village')
  await ready(page)
  await expect(page.locator('.monaco-editor')).toHaveCount(0)
}
async function localLead(page: Page) {
  if (process.env.ARCANUM_OFFLINE !== '1' || process.env.ARCANUM_KKS !== '1') return direct(page)
  page.on('console', msg => { if (msg.type() === 'warning' && /KKS/.test(msg.text())) errors.get(page)!.push(msg.text()) })
  const skin = page.waitForResponse(r => /\/\.local\/kks-(?:look|elaina)\/avatar\.glb$/.test(r.url()) && r.ok())
  await page.goto('/?avatar=kks#village')
  await ready(page)
  await skin
  await key(page, 'i')
  await button(page, '更换外观').click()
  await expect(button(page, '伊蕾娜')).toHaveAttribute('aria-pressed', 'true', { timeout: 15000 })
  await key(page, 'Escape')
}

if (process.env.ARCANUM_KKS === '1' && process.env.ARCANUM_OFFLINE === '1') {
  test('伊蕾娜主角能切换本机衣装、返回原角色并穿戴巫师帽', async ({ page }) => {
    test.setTimeout(90000)
    await localLead(page)
    await key(page, 'i')
    await button(page, '更换外观').click()
    for (const name of ['JK01 训练装', 'JK01 水手服', '观星师', '伊蕾娜']) {
      const option = button(page, name)
      await option.click()
      await expect(option).toHaveAttribute('aria-pressed', 'true', { timeout: 15000 })
    }
    for (const camera of ['面部', '背面', '全身', '半身']) {
      await button(page, camera).click()
      await expect(button(page, camera)).toHaveAttribute('aria-pressed', 'true')
      if (camera === '面部' && process.env.ARCANUM_CAPTURE) await page.screenshot({ path: test.info().outputPath('elaina-face.png') })
    }
    await button(page, '穿戴装备').click()
    await button(page, '板甲').click()
    await button(page, '翼盔').click()
    await expect(page.getByLabel('伊蕾娜预览')).toBeVisible()
    if (process.env.ARCANUM_CAPTURE) await page.screenshot({ path: test.info().outputPath('elaina-plate.png') })
    await button(page, '长袍').click()
    await button(page, '巫师帽').click()
    await expect(page.getByLabel('伊蕾娜预览')).toBeVisible()
    if (process.env.ARCANUM_CAPTURE) await page.screenshot({ path: test.info().outputPath('elaina-outfit.png') })
    await button(page, '应用配装').click()
    await expect(page.locator('.v-world')).toBeFocused()
    await page.keyboard.down('w')
    try {
      await waitNumber(page, 'tick', Number(await hud(page).getAttribute('data-tick')) + 25)
      await key(page, 'Space')
      await waitNumber(page, 'tick', Number(await hud(page).getAttribute('data-tick')) + 14)
      if (process.env.ARCANUM_CAPTURE) await page.screenshot({ path: test.info().outputPath('elaina-cast.png') })
    } finally { await page.keyboard.up('w') }
  })
}
async function chapter(page: Page, title: string, id: string) {
  await key(page, 'j')
  await page.getByTitle('进入' + title, { exact: true }).click()
  await expect(hud(page)).toHaveAttribute('data-chapter', id)
}
async function freeHandAndBelt(page: Page) {
  await expect(hud(page)).toHaveAttribute('data-hand', 'heat')
  await expect(button(page, '引火')).toHaveAttribute('aria-pressed', 'true')
  await key(page, '1')
  await expect(button(page, '1 星芒')).toHaveAttribute('aria-pressed', 'true')
}
function waitNumber(page: Page, field: string, value: number, less = false) {
  return page.waitForFunction(({ field, value, less }) => {
    const n = Number(document.querySelector<HTMLElement>('[data-testid="village-hud"]')?.dataset[field])
    return less ? n <= value : n >= value
  }, { field, value, less }, { timeout: 14000 })
}

test('蒸汽调压能布阵控阀、挥杖产汽，稳压后可重试', async ({ page }) => {
  await localLead(page)
  await chapter(page, '蒸汽调压', 'steam')
  await expect(button(page, '1 汽鸣')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, '2 旋阀')).toBeVisible()
  await expect(goal(page)).toContainText('阀20%')
  await key(page, 'e')
  await key(page, 'e')
  await expect(hud(page)).toHaveAttribute('data-valve', '0')
  await expect(hud(page)).toHaveAttribute('data-circles', '0.00,-1.20')
  for (let shot = 0; shot < 3; shot++) {
    const tick = Number(await hud(page).getAttribute('data-tick'))
    await key(page, 'Space')
    await waitNumber(page, 'tick', tick + 55)
  }
  await waitNumber(page, 'pressure', 8000)
  if (process.env.ARCANUM_CAPTURE) await page.screenshot({ path: test.info().outputPath(process.env.ARCANUM_KKS === '1' ? 'elaina-steam.png' : 'steam.png') })
  const win = page.getByRole('button', { name: /稳压完成/ })
  await expect(win).toBeVisible({ timeout: 20000 })
  if (process.env.ARCANUM_CAPTURE && process.env.ARCANUM_KKS === '1') {
    await page.screenshot({ path: test.info().outputPath('elaina-saved.png') })
  }
  await win.click()
  await expect(goal(page)).toContainText('阀20%')
  await expect(hud(page)).toHaveAttribute('data-complete', 'false')
  await key(page, 'j')
  await page.getByTitle('进入自由漫游', { exact: true }).click()
  await freeHandAndBelt(page)
})

test('冰库救火的地阵压火与杖术移热能救下两箱，随后可重试', async ({ page }) => {
  const kks = process.env.ARCANUM_OFFLINE === '1' && process.env.ARCANUM_KKS === '1'
  await localLead(page)
  await key(page, 'j')
  await page.getByTitle('进入冰库救火', { exact: true }).click()
  await expect(hud(page)).toHaveAttribute('data-chapter', 'firewatch')
  await expect(button(page, '1 汲火')).toHaveAttribute('aria-pressed', 'true')
  await expect(goal(page)).toContainText('火1')
  if (process.env.ARCANUM_CAPTURE) await page.screenshot({ path: test.info().outputPath(kks ? 'kks-firewatch.png' : 'firewatch.png') })
  await key(page, 'e')
  await key(page, 'e')
  await expect(goal(page)).toContainText('火0', { timeout: 15000 })
  await expect(goal(page)).not.toContainText('冰100%')
  const win = page.getByRole('button', { name: /保住两箱/ })
  for (let shot = 0; shot < 5 && !await win.isVisible(); shot++) {
    await key(page, 'Space')
    await page.waitForTimeout(850)
  }
  await expect(win).toBeVisible({ timeout: 10000 })
  if (kks && process.env.ARCANUM_CAPTURE) await page.screenshot({ path: test.info().outputPath('kks-saved.png') })
  await win.click()
  await expect(goal(page)).toContainText('火1')
  await chapter(page, '自由漫游', 'free')
  await freeHandAndBelt(page)
})

test('广场抢运能用牵星入库、重试，离开后恢复原法术栏', async ({ page }) => {
  await direct(page)
  await key(page, 'j')
  await page.getByTitle('进入广场抢运', { exact: true }).click()
  await expect(hud(page)).toHaveAttribute('data-chapter', 'salvage')
  await expect(button(page, '1 牵星')).toHaveAttribute('aria-pressed', 'true')
  await expect(goal(page)).toContainText('0/4')
  await key(page, 'e')
  await key(page, 'e')
  await expect(hud(page)).toHaveAttribute('data-circles', '0.00,1.50')
  await key(page, 'Space')
  await expect(goal(page)).toContainText('1/4 · 1.0 kg', { timeout: 20000 })
  if (process.env.ARCANUM_CAPTURE) await page.screenshot({ path: test.info().outputPath('salvage.png') })
  await key(page, 'r')
  await expect(goal(page)).toContainText('0/4')
  await expect(hud(page)).toHaveAttribute('data-circles', '')
  await chapter(page, '自由漫游', 'free')
  await freeHandAndBelt(page)
})

test('历法跟随旅途，能预报降雪、暂停、跨季快进并在切关和刷新后延续', async ({ page }) => {
  await page.addInitScript(() => {
    const name = 'arcanum.village.clock.v1'
    if (!localStorage.getItem(name)) {
      localStorage.setItem(name, JSON.stringify({ ticks: Date.UTC(2024, 1, 29, 21, 25) / 60000 * 30, seed: 4 }))
    }
  })
  await direct(page)
  const clock = page.getByTitle('历法与天气 · T'), time = clock.locator('time')
  const dialog = page.getByRole('dialog', { name: '历法与天气' })
  await expect(clock).toContainText('冬 · 2月29日')
  const first = await time.innerText()
  await expect(time).not.toHaveText(first)
  await key(page, 't')
  await expect(dialog).toContainText('冬季天气概率')
  await expect(dialog).toContainText('22:00 · 雪')
  const paused = await time.innerText()
  await page.waitForTimeout(650)
  await expect(time).toHaveText(paused)
  await dialog.getByRole('button', { name: /下一时段/ }).click()
  await expect(page.locator('.v-world')).toBeFocused()
  await expect(clock).toContainText('雪')
  await expect(time).toHaveText(/^22:/)
  await page.setViewportSize({ width: 320, height: 568 })
  await clock.click()
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await dialog.getByRole('button', { name: /下一季/ }).click()
  await expect(clock).toContainText('春 · 3月1日')
  await expect(time).toHaveText(/^12:/)
  await key(page, 't')
  await expect(dialog).toContainText('春季天气概率')
  await expect(dialog).toContainText('34%')
  await key(page, 't')
  await expect(dialog).toHaveCount(0)
  await chapter(page, '自由漫游', 'free')
  await expect(clock).toContainText('春 · 3月1日')
  await page.reload()
  await ready(page)
  await expect(clock).toContainText('春 · 3月1日')
  await expect(time).toHaveText(/^12:/)
})

test('从村庄直接进入，鼠标点灯后用法杖完成第一关，风灯只接受移动施法', async ({ page }) => {
  await direct(page)
  await expect(goal(page)).toHaveText('0 / 3')
  await page.mouse.click(406, 397)
  await expect(goal(page)).toHaveText('1 / 3')
  for (const count of [2, 3]) {
    await key(page, 'Space')
    await expect(goal(page)).toHaveText(count + ' / 3')
  }
  await page.getByRole('button', { name: /下一关.*踏风而行/ }).click()
  await expect(hud(page)).toHaveAttribute('data-chapter', 'wind')
  await key(page, 'Space')
  await expect(page.getByText('风灯需要在移动中从法杖施法。')).toBeVisible()
  await expect(goal(page)).toHaveText('0 / 2')
  for (const [i, code] of ['d', 'a'].entries()) {
    await page.keyboard.down(code)
    await waitNumber(page, 'speed', 1)
    await key(page, 'Space')
    await expect(goal(page)).toHaveText((i + 1) + ' / 2')
    await page.keyboard.up(code)
  }
  await expect(page.getByRole('button', { name: /下一关.*双生花庭/ })).toBeVisible()
  await key(page, 'm')
  await button(page, '星栖村关卡').click()
  for (const name of ['点亮星灯', '踏风而行']) await expect(page.getByTitle('进入' + name)).toHaveAccessibleName(/已完成/)
  await page.reload()
  await ready(page)
  await key(page, 'j')
  await expect(page.getByTitle('进入踏风而行')).toHaveAccessibleName(/已完成/)
})

test('布阵预览与取消、双阵驻留、角色移动、暂停冻结和清场', async ({ page }) => {
  await direct(page)
  await chapter(page, '双生花庭', 'twins')
  await expect(hud(page)).toHaveAttribute('data-slot', '3')
  await key(page, 'e')
  await expect(hud(page)).toHaveAttribute('data-mode', 'ground')
  await key(page, 'Escape')
  await expect(hud(page)).toHaveAttribute('data-mode', 'staff')
  await expect(hud(page)).toHaveAttribute('data-circles', '')
  await key(page, 'e')
  // Click near the left gold seal in the default third-person view.
  await page.mouse.click(364, 512)
  await expect(hud(page)).toHaveAttribute('data-circles', '-4.40,-0.65')
  await page.keyboard.down('w')
  await waitNumber(page, 'z', 3.84, true)
  await page.keyboard.up('w')
  await expect(hud(page)).toHaveAttribute('data-circles', '-4.40,-0.65')
  await key(page, 'e')
  await key(page, 'e')
  await expect(hud(page)).toHaveAttribute('data-circles', '-4.40,-0.65 4.40,-0.65')
  await waitNumber(page, 'entities', 60)
  await expect(page.getByRole('button', { name: /下一关.*巡星之路/ })).toBeVisible()
  await key(page, 'Escape')
  const paused = await hud(page).getAttribute('data-tick')
  await expect(page.getByRole('dialog')).toHaveAccessibleName('旅途暂停')
  await page.keyboard.down('w')
  await page.waitForTimeout(350)
  await page.keyboard.up('w')
  await expect(hud(page)).toHaveAttribute('data-tick', paused!)
  await button(page, '继续旅途').click()
  await key(page, 'x')
  await expect(hud(page)).toHaveAttribute('data-circles', '')
  await waitNumber(page, 'entities', 0, true)
  await expect(page.getByTestId('v-mana')).not.toHaveText('65,536')
  await key(page, 'r')
  await expect(page.getByTestId('v-mana')).toHaveText('65,536')
  await expect(goal(page)).toHaveText('0 / 2')
})

test('携星穿过三座星门并在祭台上完成高消耗天穹', async ({ page }) => {
  await direct(page)
  await chapter(page, '巡星之路', 'pilgrim')
  await expect(hud(page)).toHaveAttribute('data-slot', '2')
  await page.keyboard.down('Shift')
  await page.keyboard.down('w')
  await key(page, '1')
  await key(page, '2')
  await key(page, 'Space')
  await waitNumber(page, 'z', -.08, true)
  await page.keyboard.down('a')
  await waitNumber(page, 'z', -6.13, true)
  await page.keyboard.up('w')
  await waitNumber(page, 'x', -12.07, true)
  await page.keyboard.up('a')
  await page.keyboard.up('Shift')
  await expect(goal(page)).toHaveText('3 / 3')
  await page.getByRole('button', { name: /下一关.*日月大祭/ }).click()
  await expect(hud(page)).toHaveAttribute('data-slot', '5')
  await key(page, 'e')
  await key(page, 'e')
  await expect(hud(page)).toHaveAttribute('data-circles', '0.00,-2.70')
  await waitNumber(page, 'entities', 108)
  await expect(goal(page)).toContainText('90 / 90 星')
  await expect(page.getByRole('button', { name: /挑战完成.*星海合奏/ })).toBeVisible()
  await expect(page.getByTestId('v-cost')).toContainText('30,774 MP')
  await expect(hud(page)).toHaveAttribute('data-active', '0')
  await page.getByRole('button', { name: /挑战完成.*星海合奏/ }).click()
  await expect(hud(page)).toHaveAttribute('data-chapter', 'duet')
  await key(page, 'e')
  await key(page, 'e')
  await key(page, 'Space')
  await waitNumber(page, 'entities', 216)
  await expect(goal(page)).toContainText('50,000 MP')
  await page.getByRole('button', { name: /挑战完成.*自由漫游/ }).click()
  await expect(hud(page)).toHaveAttribute('data-chapter', 'free')
  await key(page, '4')
  await key(page, 'q')
  await expect(hud(page)).toHaveAttribute('data-circles', '0.00,6.00')
  await waitNumber(page, 'entities', 10)
})

test('能在离开落点后唤醒两座待机地阵，更换法术不会打断移动', async ({ page }) => {
  await direct(page)
  await chapter(page, '双生花庭', 'twins')
  await key(page, 'e')
  await page.getByRole('button', { name: /留阵/ }).click()
  await expect(hud(page)).toHaveAttribute('data-prepared', '1')
  await key(page, 'e')
  await key(page, 'f')
  await expect(hud(page)).toHaveAttribute('data-prepared', '2')
  await page.keyboard.down('s')
  await waitNumber(page, 'z', 7)
  await key(page, '1')
  await waitNumber(page, 'z', 9)
  await page.keyboard.up('s')
  await expect(hud(page)).toHaveAttribute('data-circles', '-4.40,-0.65 4.40,-0.65')
  await expect(hud(page)).toHaveAttribute('data-entities', '0')
  await expect(page.getByTestId('v-mana')).toHaveText('65,536')
  await page.getByRole('button', { name: /启阵 ×2/ }).click()
  await expect(hud(page)).toHaveAttribute('data-prepared', '0')
  await waitNumber(page, 'entities', 60)
  await expect(page.getByRole('button', { name: /下一关.*巡星之路/ })).toBeVisible()
})

test('工坊往返可带上未保存源码、独立图与村庄示例，编译失败仅停用第六格', async ({ page }) => {
  test.setTimeout(100000)
  await direct(page)
  await key(page, 'b')
  await button(page, '在工坊编辑星芒').click()
  const entry = button(page, '进入星栖村')
  await expect(page.locator('.filename')).toContainText('Starflare', { timeout: 30000 })
  const editor = page.locator('.monaco-editor .overflow-guard').first()
  await expect(editor).toBeVisible({ timeout: 30000 })
  const type = async (source: string) => {
    await editor.click({ position: { x: 98, y: 30 } })
    await key(page, 'Control+a')
    await page.locator('.monaco-editor textarea.inputarea').first().evaluate((node, text) => {
      const data = new DataTransfer()
      data.setData('text/plain', text)
      node.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }))
    }, source)
    await expect(page.locator('.filename i')).toBeVisible()
  }
  await type('spell RoamingStar() { mana_limit(8192); let s = summon(Light, cast_origin()); wait_ticks(110); destroy(s); }')
  await entry.click()
  await ready(page)
  await expect(hud(page)).toHaveAttribute('data-slot', '6')
  await expect(page.locator('.v-equipped')).toContainText('RoamingStar')
  await key(page, 'Space')
  await waitNumber(page, 'entities', 1)
  await button(page, '返回工坊').click()
  await expect(page.locator('.filename i')).toBeVisible()
  await expect(editor).toContainText('RoamingStar')
  await type('spell Broken(')
  await entry.click()
  await ready(page)
  await expect(button(page, '6 工坊法术')).toBeDisabled()
  await expect(button(page, '1 星芒')).toBeEnabled()
  await button(page, '返回工坊').click()
  await expect(editor).toContainText('Broken')
  await button(page, '法术库').click()
  await button(page, '村庄法术').click()
  await page.getByRole('button', { name: /日月天穹.*CelestialOrrery/ }).click()
  await expect(page.locator('.filename')).toContainText('CelestialOrrery')
  await button(page, '常量').click()
  const value = page.getByLabel('常量值')
  const old = await value.inputValue()
  const replacement = Number.isInteger(Number(old)) ? '2' : '0.3'
  await value.fill(replacement)
  await button(page, '应用并编译').click()
  await expect(page.locator('.graph-mode')).toContainText('返回源码')
  await entry.click()
  await ready(page)
  await expect(hud(page)).toHaveAttribute('data-slot', '6')
  await expect(page.locator('.v-equipped')).toContainText('CelestialOrrery')
  await button(page, '返回工坊').click()
  await expect(page.locator('.graph-mode')).toContainText('返回源码')
  await button(page, '常量').click()
  await expect(page.getByLabel('常量值')).toHaveValue(replacement)
})

test('导入护甲试验法术，生命条和受伤提示随直击、范围爆炸和板甲减伤变化', async ({ page }) => {
  await page.goto('/#workshop')
  await page.getByTestId('phase').waitFor({ timeout: 30000 })
  await page.locator('input[type=file]').setInputFiles('docs/examples/WardTrial.arc')
  await expect(page.locator('.filename')).toContainText('WardTrial.arc')
  await button(page, '进入星栖村').click()
  await ready(page)
  await expect(hud(page)).toHaveAttribute('data-slot', '6')
  const hp = page.getByRole('meter', { name: '生命' })
  const feedback = page.getByRole('status')
  const retry = async () => {
    await key(page, 'r')
    await expect(hp).toHaveAttribute('aria-valuenow', '100')
    await expect(page.locator('.v-world')).toBeFocused()
  }
  for (const plate of [false, true]) {
    if (plate) {
      await retry()
      await key(page, 'i')
      await button(page, '板甲').click()
      await button(page, '应用配装').click()
    }
    await key(page, 'Space')
    await expect(feedback).toContainText(plate ? '魔法直击 · 生命 −10 · 防御减免 8' : '魔法直击 · 生命 −18')
    await expect(hp).toHaveAttribute('aria-valuenow', plate ? '90' : '82')
    await retry()
    await key(page, 'e')
    await key(page, 'e')
    await expect(feedback).toContainText(plate ? '范围爆炸 · 生命 −9 · 防御减免 7' : '范围爆炸 · 生命 −16')
    await expect(hp).toHaveAttribute('aria-valuenow', plate ? '91' : '84')
  }
})

test('鼠标环视与缩放不会误施法，操作菜单适配窄屏并支持键盘', async ({ page }) => {
  await direct(page)
  await page.mouse.move(505, 540)
  await page.mouse.down()
  await page.mouse.move(720, 410, { steps: 6 })
  await page.mouse.up()
  await page.mouse.wheel(0, 240)
  await key(page, 'c')
  await expect(hud(page)).toHaveAttribute('data-active', '0')
  await expect(page.getByTestId('v-mana')).toHaveText('65,536')
  await key(page, 'F2')
  await expect(hud(page)).toBeHidden()
  await key(page, 'Escape')
  await expect(hud(page)).toBeVisible()
  await key(page, 'Escape')
  await button(page, '开启音效').click()
  await button(page, '关闭音效').click()
  await key(page, 'Escape')
  for (const [width, height] of [[1920,1080], [1024,768], [780,560], [390,844], [320,568], [640,360]]) {
    await page.setViewportSize({ width, height })
    await expect.poll(() => page.locator('.v-hud button:visible').evaluateAll(nodes => nodes.every(n => {
      const r = n.getBoundingClientRect()
      return r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1
    }))).toBe(true)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await key(page, 'h')
  await expect(page.getByRole('dialog')).toHaveAccessibleName('旅行手册')
  await key(page, 'Escape')
  await key(page, 'b')
  await page.getByTitle('装备日月天穹').click()
  await expect(hud(page)).toHaveAttribute('data-slot', '5')
  await key(page, 'm')
  await expect(page.getByTitle('进入自由漫游')).toBeVisible()
  await key(page, 'Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('触屏摇杆、点按法杖和双触点移动布阵', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, baseURL })
  await isolate(ctx)
  const page = await ctx.newPage()
  const issues = monitor(page)
  try {
    await direct(page)
    const stick = await page.locator('.v-joystick').boundingBox()
    const x = stick!.x + stick!.width / 2, y = stick!.y + stick!.height / 2
    const touch = await ctx.newCDPSession(page)
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 35, id: 1 }] })
    await waitNumber(page, 'z', 5.5, true)
    const wand = await button(page, '法杖施法 空格').boundingBox()
    const move = { x, y: y - 35, id: 1 }
    const tap = { x: wand!.x + 29, y: wand!.y + 29, id: 2 }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [move, tap] })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [tap] })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(hud(page)).not.toHaveAttribute('data-z', '6.000')
    await expect(goal(page)).toHaveText('1 / 3')
    const tapWhileMoving = async (name: string) => {
      const box = await button(page, name).boundingBox()
      const finger = { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2, id: 2 }
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [move, finger] })
      // CDP ends the specified contact. The first finger still holds the stick.
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [finger] })
    }
    move.y = y + 25
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [move] })
    await waitNumber(page, 'speed', 2)
    await tapWhileMoving('3 星花庭')
    await expect(hud(page)).toHaveAttribute('data-slot', '3')
    await tapWhileMoving('地面布阵 E')
    await expect(hud(page)).toHaveAttribute('data-mode', 'ground')
    await tapWhileMoving('确认 E')
    await expect(hud(page)).not.toHaveAttribute('data-circles', '')
    const site = await hud(page).getAttribute('data-circles')
    const startZ = Number(await hud(page).getAttribute('data-z'))
    await waitNumber(page, 'z', startZ + .75)
    expect(await hud(page).getAttribute('data-circles')).toBe(site)
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    expect(issues).toEqual([])
  } finally { await ctx.close() }
})

test('配装可预览、取消和保存，切关与刷新保留魔杖，留阵期间锁定配装', async ({ page }) => {
  await direct(page)
  const select = (name: string) => button(page, name).click()
  const apply = button(page, '应用配装')
  await key(page, 'i')
  await expect(page.getByRole('dialog')).toHaveAccessibleName('角色与装备')
  await select('板甲')
  await select('翼盔')
  await select('组装魔杖')
  await select('橡木')
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('超重')
  await expect(apply).toBeDisabled()
  await key(page, 'Escape')
  await select('角色与装备')
  await expect(button(page, '旅行装')).toHaveAttribute('aria-pressed', 'true')
  await select('长袍')
  await select('巫师帽')
  await select('组装魔杖')
  await select('琥珀')
  await select('弦月')
  await apply.click()
  await expect(page.getByTestId('v-mana')).toHaveText('61,440')
  await expect(page.locator('.v-equipped')).toContainText('840 MP')
  await chapter(page, '双生花庭', 'twins')
  await expect(page.locator('.v-equipped')).toContainText('12,596 MP')
  await key(page, 'e')
  await key(page, 'f')
  await expect(hud(page)).toHaveAttribute('data-prepared', '1')
  await key(page, 'i')
  await select('恢复初始配装')
  await expect(apply).toBeDisabled()
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('留阵')
  await key(page, 'Escape')
  await key(page, 'x')
  await page.reload()
  await ready(page)
  await expect(page.getByTestId('v-mana')).toHaveText('61,440')
  await key(page, '5')
  await key(page, 'e')
  await expect(page.getByRole('status')).toContainText('最大阵径')
  await key(page, 'Escape')
  await key(page, 'i')
  await expect(button(page, '巫师帽')).toHaveAttribute('aria-pressed', 'true')
  await select('恢复初始配装')
  await apply.click()
  await expect(page.getByTestId('v-mana')).toHaveText('65,536')
})

test.describe('触屏配装', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 568 } })
  test('竖屏更换杖身，存储受限仍可重试并沿用配装', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', { get() { throw new Error('disabled') } })
    })
    await direct(page)
    await button(page, '角色与装备').tap()
    await button(page, '组装魔杖').tap()
    await button(page, '风芦').tap()
    const panel = page.getByRole('dialog')
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await button(page, '应用配装').tap()
    await expect(page.getByRole('status')).toContainText('仅本次旅途有效')
    await key(page, 'r')
    await expect(page.getByRole('status')).toBeEmpty()
    await key(page, '5')
    await key(page, 'Space')
    await expect(page.getByRole('status')).toContainText('单次上限')
    await expect(hud(page)).toHaveAttribute('data-active', '0')
  })
})

test('村庄、旅途关卡、角色与装备和法术书的可访问性检查', async ({ page }) => {
  await direct(page)
  for (const code of ['', 'm', 'b', 'i', 't']) {
    if (code) await key(page, code)
    const audit = await new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()
    expect(audit.violations.map(v => [v.id, v.nodes.map(n => [n.target, n.failureSummary])])).toEqual([])
    if (code) await key(page, 'Escape')
  }
})

test('首帧之前丢失图形连接时自动换画布，并保留进入村庄的法术', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    const canvases = new Set<HTMLCanvasElement>()
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value(this: HTMLCanvasElement, ...args: unknown[]) {
        const gl = Reflect.apply(original, this, args)
        if (gl && args[0] === 'webgl2' && this.classList.contains('v-world') && !canvases.has(this)) {
          canvases.add(this)
          this.dataset.visit = String(canvases.size)
          if (canvases.size === 1) setTimeout(() => gl.getExtension('WEBGL_lose_context').loseContext(), 0)
        }
        return gl
      },
    })
  })
  await page.goto('/#workshop')
  await page.getByTestId('phase').waitFor({ timeout: 30000 })
  await page.locator('input[type=file]').setInputFiles('docs/examples/LittleGuide.svg')
  await expect(page.locator('.filename')).toContainText('LittleGuide.asm')
  await button(page, '进入星栖村').click()
  await ready(page)
  await expect(page.locator('.v-world')).toHaveAttribute('data-visit', '2')
  await expect(hud(page)).toHaveAttribute('data-slot', '6')
  await expect(page.locator('.v-equipped')).toContainText('LittleGuide')
  await key(page, 'Space')
  await waitNumber(page, 'entities', 1)
  await button(page, '返回工坊').click()
  await expect(page.locator('.filename')).toContainText('LittleGuide.asm')
  await expect.poll(() => page.locator('.stage canvas').evaluate(c => (c as HTMLCanvasElement).width)).toBeGreaterThan(1)
})

test('WebGL 暂时不可用时可重试进入，失败的启动不会遗留语言服务错误', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    let denied = 5
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value(this: HTMLCanvasElement, ...args: unknown[]) {
        if (args[0] === 'webgl2' && this.classList.contains('v-world') && denied-- > 0) return null
        return Reflect.apply(original, this, args)
      },
    })
  })
  await page.goto('/#village')
  await expect(page.getByText('未能进入星栖村')).toBeVisible()
  await button(page, '重新载入').click()
  await ready(page)
  await key(page, 'Space')
  await expect(goal(page)).toHaveText('1 / 3')

  // Losing an existing context mid-cast is separate from creation failure.
  await key(page, '5')
  await key(page, 'q')
  await waitNumber(page, 'entities', 18)
  await page.locator('.v-world').evaluate(canvas => {
    const gl = (canvas as HTMLCanvasElement).getContext('webgl2')!
    gl.getExtension('WEBGL_lose_context')!.loseContext()
  })
  await expect(page.getByRole('alert')).toContainText('图形连接中断')
  await button(page, '重新载入').click()
  await ready(page)
  await expect(goal(page)).toHaveText('0 / 3')
  await key(page, 'Space')
  await expect(goal(page)).toHaveText('1 / 3')
})
