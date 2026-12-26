import { expect, test, type Page } from './fixture'
import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'

const errors = new WeakMap<Page, string[]>()
test.beforeEach(async ({ page }) => {
  const issues: string[] = []
  errors.set(page, issues)
  page.on('pageerror', error => issues.push(error.message))
  page.on('console', message => { if (message.type() === 'error') issues.push(message.text()) })
  page.on('request', request => {
    if (/^https?:/.test(request.url()) && !/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/)/.test(request.url())) {
      issues.push('External request: ' + new URL(request.url()).origin)
    }
  })
  await page.goto('/#workshop')
  await expect(page.getByTestId('phase')).toHaveText('预演', { timeout: 30000 })
  await page.getByRole('button', {name: '编写法术', exact: true}).click()
  await expect(page.locator('.monaco-editor .view-lines').first()).toBeVisible({ timeout: 25000 })
})
test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([])
})
const button = (page: Page, name: string) => page.getByRole('button', {
  name: name === '编译' ? '编译 Ctrl + Enter' : name === '施法' ? '施法 F5' : name, exact: true,
})
const tab = (page: Page, name: string) => page.getByRole('tab', { name: new RegExp('^' + name) })
const phase = (page: Page) => page.getByTestId('phase')

async function typeSource(page: Page, text: string) {
  await page.locator('.monaco-editor .overflow-guard').first().click({ position: { x: 88, y: 35 } })
  await page.keyboard.press('Control+Home')
  await page.keyboard.press('Control+a')
  if (!text) { await page.keyboard.press('Backspace'); return }
  // Dispatch a browser paste without reading or overwriting the user's clipboard.
  // insertText emulates a key sequence, so Monaco otherwise auto-closes braces.
  await page.locator('.monaco-editor textarea.inputarea').first().evaluate((input, value) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', value)
    input.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }))
  }, text)
}

async function exportText(page: Page, name: RegExp) {
  await button(page, '导入与导出').click()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name }).click()
  const download = await pending
  const path = await download.path()
  return { name: download.suggestedFilename(), buffer: await readFile(path), mimeType: 'text/plain' }
}

const lift = `spell Aurora(target: Entity) {
    mana_limit(2100);
    let power = 6.0;
    set_velocity(target, vec3(0, power, 0));
    wait_ticks(150);
}`
const height = async (page: Page) => Number((await page.getByTestId('position').locator('span').nth(1).textContent())!.slice(1))

test('真实预演和调试、单步、停止、复位与控制台', async ({ page }) => {
  const readPC = () => page.locator('.telemetry-tag').innerText()
  expect(await readPC()).toBe('T+0052')
  await expect(page.getByTestId('entities')).toHaveText('32')
  await expect(page.getByTestId('tasks')).toHaveText('33')
  await expect(page.locator('.arc-drawing [data-node-id]').first()).toBeVisible()
  await tab(page, '任务').click()
  await expect(page.locator('.task-line')).toHaveCount(33)
  await page.locator('.task-line').nth(1).click()
  await expect(page.getByLabel('查看任务寄存器')).toHaveValue('2')
  await expect(page.locator('.registers')).toContainText('orb')
  await button(page, '继续').click()
  await expect.poll(readPC).not.toBe('T+0052')
  await button(page, '暂停').click()
  await expect(phase(page)).toHaveText('已暂停')
  const execution = () => page.locator('.status-bar span[title]').allTextContents()
  const before = await execution()
  await button(page, '单步执行').click()
  await expect.poll(execution).not.toEqual(before)
  await tab(page, '执行追踪').click()
  await expect(page.locator('.trace-line').first()).toContainText('Gas')
  await page.locator('.trace-line').first().click()
  await expect(page.locator('.inspect-heading')).toBeVisible()
  await tab(page, '字节码').click()
  await expect(page.locator('.byte-line[aria-current=true]')).toBeVisible()
  await button(page, '停止').click()
  await expect(phase(page)).toHaveText('已停止')
  await expect(page.locator('.arc-drawing .is-active')).toHaveCount(0)
  await page.getByText('运行监视', { exact: true }).click()
  await expect(page.getByTestId('entities')).toHaveText('0')
  await button(page, '重置世界').click()
  await expect(phase(page)).toHaveText('已就绪')
  await expect(page.getByTestId('tasks')).toHaveText('0')
  await expect(page.getByTestId('position')).toContainText('Y1.65')
})

test('诊断定位、键盘编译、修改源码和新法术的物理结果', async ({ page }) => {
  await typeSource(page, 'spell Mist(target: Entity) {\n    let x: Bool = 4;\n}')
  await expect(page.locator('.count.has-errors')).not.toHaveText('0')
  await page.keyboard.press('Control+Enter')
  await expect(tab(page, '问题')).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.debug-diagnostics .type-error').first()).toContainText('2 行')
  await page.locator('.debug-diagnostics button').first().click()
  await expect(page.locator('.status-bar')).toContainText('行 2')
  await typeSource(page, lift)
  await page.keyboard.press('Control+Enter')
  await expect(page.locator('.filename')).toContainText('Aurora.arc')
  await expect(phase(page)).toHaveText('已就绪')
  await page.keyboard.press('F5')
  await expect.poll(() => height(page)).toBeGreaterThan(2.1)
  await page.keyboard.press('F8')
  await expect(phase(page)).toHaveText('已暂停')
  await typeSource(page, lift.replace('6.0', '-2.0'))
  await button(page, '施法').click()
  await expect.poll(() => height(page)).toBeLessThan(1.5)
})

test('移除源码后由 JSON 和 SVG 独立恢复，改动常量并重编译改变运动', async ({ page }) => {
  await typeSource(page, lift)
  const json = await exportText(page, /^符文图 JSON/)
  const svg = await exportText(page, /^魔法阵 SVG/)
  const arc = await exportText(page, /^源代码.*ArcanaScript/)
  expect(arc.buffer.toString()).toContain('let power = 6.0')
  expect(json.buffer.toString()).not.toContain('let power')
  expect(svg.buffer.toString()).toContain('data-node-id=')
  expect(svg.buffer.toString()).not.toContain('set_velocity(target,')
  await typeSource(page, '')
  await page.locator('input[type=file]').setInputFiles(json)
  await expect(page.locator('.filename')).toContainText('Aurora.asm')
  await expect(page.locator('.graph-mode')).toContainText('只读反汇编')
  await expect(page.locator('.view-lines').first()).not.toContainText('let power')
  await button(page, '施法').click()
  await expect.poll(() => height(page)).toBeGreaterThan(2.1)
  await button(page, '停止').click()
  await button(page, '常量').click()
  const value = page.getByLabel('常量值')
  await expect(value).toHaveValue('6')
  await value.fill('-2')
  await button(page, '应用并编译').click()
  await expect(phase(page)).toHaveText('已就绪')
  await button(page, '施法').click()
  await expect.poll(() => height(page)).toBeLessThan(1.5)
  await page.locator('input[type=file]').setInputFiles(svg)
  await expect(phase(page)).toHaveText('已就绪')
  await button(page, '施法').click()
  await expect.poll(() => height(page)).toBeGreaterThan(2.1)
  await page.locator('input[type=file]').setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
  await expect(page.locator('.notice.error')).toBeVisible()
  await expect(page.locator('.filename')).toContainText('Aurora.asm')
  await page.locator('input[type=file]').setInputFiles(arc)
  await expect(page.locator('.filename')).toContainText('Aurora.arc')
})

test('无限循环可停止，耗尽预算触发定位并可重新编译', async ({ page }) => {
  await typeSource(page, 'spell Loop() { while true { wait_ticks(1); } }')
  await button(page, '施法').click()
  await expect(phase(page)).toHaveText('运行中')
  await button(page, '停止').click()
  await expect(phase(page)).toHaveText('已停止')
  await typeSource(page, 'spell Endless() { while true {} }')
  await button(page, '施法').click()
  await expect(phase(page)).toHaveText('执行异常', { timeout: 25000 })
  await expect(page.locator('.notice')).toContainText('GAS_LIMIT')
  await expect(page.locator('.line-trap').first()).toBeVisible()
  await expect(page.locator('.inspect-heading')).toBeVisible()
  await typeSource(page, 'spell Dry() { mana_limit(1); summon(Light,vec3(0,2,3)); }')
  await button(page, '施法').click()
  await expect(page.locator('.notice')).toContainText('MANA_LIMIT')
  await button(page, '重置世界').click()
  await expect(page.getByTestId('entities')).toHaveText('0')
  await expect(page.getByTestId('tasks')).toHaveText('0')
  await typeSource(page, lift)
  await button(page, '施法').click()
  await expect(phase(page)).toHaveText('运行中')
})

test('文档存储与示例切换，真实输入事件通知', async ({ page }) => {
  await typeSource(page, `spell Ember() {
    let b = summon(Stone, vec3(2, 2, 0));
    b.on_collision(|e| { emit_particles(e.point, color(1,0,0),19); destroy(b); });
    wait_ticks(200);
  }`)
  await button(page, '编译').click()
  await expect(page.locator('.filename')).toContainText('Ember.arc')
  await page.keyboard.press('Control+s')
  await page.getByLabel('法术名称').fill('碰撞练习')
  await button(page, '保存').click()
  await expect(page.locator('.notice')).toContainText('已保存')
  await button(page, '法术库').click()
  await page.getByRole('button', { name: /引力井/ }).click()
  await expect(page.locator('.filename')).toContainText('GravityWell.arc')
  await button(page, '施法').click()
  await expect(page.getByTestId('entities')).toHaveText('1')
  await page.reload()
  await expect(phase(page)).toHaveText('预演')
  await button(page, '法术库').click()
  await page.getByRole('button', { name: /我的法术/ }).click()
  await page.getByRole('button', { name: /碰撞练习.*Ember/ }).click()
  await expect(page.locator('.filename')).toContainText('Ember.arc')
  await button(page, '施法').click()
  await tab(page, '事件').click()
  await expect(page.locator('.debug-events')).toContainText('#10 ↔ #0')
  await expect(page.getByTestId('entities')).toHaveText('0')
})

test('将未保存的源码转为图后单独保存，重开两份作品分别保留各自常量', async ({ page }) => {
  await typeSource(page, lift)
  await button(page, '编译').click()
  await expect(page.locator('.filename')).toContainText('Aurora.arc')
  await button(page, '常量').click()
  await page.getByLabel('常量值').fill('2.75')
  await button(page, '应用并编译').click()
  await expect(page.locator('.graph-mode')).toContainText('返回源码')
  await page.keyboard.press('Control+s')
  await page.getByLabel('法术名称').fill('变体')
  await button(page, '保存').click()
  await expect(page.locator('.notice')).toContainText('单独备份了源码')
  await page.reload()
  await expect(phase(page)).toHaveText('预演')
  await button(page, '法术库').click()
  await page.getByRole('button', { name: /我的法术 · 2/ }).click()
  await page.getByRole('button', { name: /自动备份.*Aurora.arc/ }).click()
  await expect(page.locator('.filename')).toContainText('Aurora.arc')
  const source = await exportText(page, /^源代码.*ArcanaScript/)
  expect(source.buffer.toString()).toBe(lift)
  await button(page, '法术库').click()
  await page.getByRole('button', { name: /我的法术 · 2/ }).click()
  await page.getByRole('button', { name: /变体.*Aurora.acn.json/ }).click()
  await expect(page.locator('.filename')).toContainText('Aurora.asm')
  await button(page, '常量').click()
  await expect(page.getByLabel('常量值')).toHaveValue('2.75')
})

test('超大法阵定位到源码后可恢复，错误文件不能替换已有的工作区', async ({ page }) => {
  const many = 'spell Many() { var a = 0;\n' + 'a += 1;\n'.repeat(1024) + '}'
  await typeSource(page, many)
  await page.keyboard.press('Control+Enter')
  await expect(page.locator('.debug-diagnostics')).toContainText('E_WORKBENCH_SIZE')
  await expect(page.locator('.status-bar [data-status]')).toHaveAttribute('data-status', 'error')
  await expect(page.locator('.arc-drawing [data-node-id]')).toHaveCount(144)
  await typeSource(page, lift)
  await page.keyboard.press('Control+Enter')
  await expect(page.locator('.filename')).toContainText('Aurora.arc')
  await page.locator('input[type=file]').setInputFiles({
    name: 'unsupported.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg><title>未提供符文</title></svg>'),
  })
  await expect(page.locator('.notice.error')).toBeVisible()
  await expect(page.locator('.filename')).toContainText('Aurora.arc')
  await button(page, '施法').click()
  await expect.poll(() => height(page)).toBeGreaterThan(2.1)
})

test('操作符文、相机、面板和自由试炼', async ({ page }) => {
  await button(page, '放大符文图').click()
  await button(page, '放大魔法阵').click()
  const svg = page.locator('.arc-drawing svg').first()
  await expect(svg).not.toHaveAttribute('viewBox', '0 0 1000 1000')
  await button(page, '还原魔法阵视图').click()
  await expect(svg).toHaveAttribute('viewBox', '0 0 1000 1000')
  await svg.focus()
  await page.keyboard.press('Home')
  await expect(page.locator('.inspect-heading')).toContainText('CONST')
  await page.keyboard.press('Escape')
  await button(page, '收起源码').click()
  await expect(page.locator('.source-pane')).toBeHidden()
  await button(page, '显示源码').click()
  await button(page, '放大试验场').click()
  const stage = page.locator('.stage canvas')
  const rect = (await stage.boundingBox())!
  await page.mouse.move(rect.x + 40, rect.y + 175)
  await page.mouse.down()
  await page.mouse.move(rect.x + 210, rect.y + 200, { steps: 5 })
  await page.mouse.up()
  await button(page, '复位相机').click()
  await button(page, '退出专注视图').click()
  await button(page, '试炼').click()
  await page.getByRole('button', { name: /法力效率/ }).click()
  await typeSource(page, 'spell Lift(target: Entity) { apply_impulse(target, vec3(0, 7, 0)); }')
  await button(page, '施法').click()
  await expect(page.locator('.trial-progress')).toContainText('试炼完成')
})

test('窄屏和宽屏可用，主要视图保持在窗口内', async ({ page }) => {
  for (const [width, height] of [[1920,1080], [1280,720], [1024,768],[820,900],[390,844],[320,640]]) {
    await page.setViewportSize({ width, height })
    const noOverflow = await page.evaluate(() => {
      const parts = [...document.querySelectorAll('.toolbar button, .view-selector button, main > section, main > aside')]
      return parts.every(el => {
        const box = el.getBoundingClientRect()
        return box.left >= -1 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1
      })
    })
    expect(noOverflow, width + 'px').toBe(true)
    if (width <= 940) {
      for (const [label, selector] of [['源码','.source-pane'], ['符文图','.rune-panel'], ['调试','.debugger'], ['试验场','.stage']]) {
        await button(page, label).click()
        await expect(page.locator(selector)).toBeVisible()
      }
    }
  }
})

test('Monaco 真实补全、悬浮、符文联动与定义跳转', async ({ page }) => {
  const line = page.locator('.monaco-editor .view-line').filter({ hasText: 'cos(a)' }).first()
  const use = line.locator('span').filter({ hasText: /radius/ }).last()
  await use.hover()
  await expect(page.locator('.monaco-hover').filter({ hasText: /radius: Float/ }).first()).toBeVisible()
  await use.click()
  await expect(page.locator('.arc-drawing [data-node-id][aria-selected="true"]')).toHaveCount(1)
  await page.keyboard.press('F12')
  await expect(page.locator('.status-bar')).toContainText('行 4，列 9')
  await page.keyboard.press('Control+Space')
  await expect(page.locator('.suggest-widget.visible').first()).toBeVisible()
  await expect(page.locator('.suggest-widget.visible').first()).toContainText('apply_impulse')
})

test('工坊常用操作的可访问性扫描', async ({ page }) => {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  const violations = result.violations.map(v => ({ id: v.id, impact: v.impact, examples: v.nodes.slice(0,3).map(n => [n.target, n.failureSummary]) }))
  expect(violations).toEqual([])
})
