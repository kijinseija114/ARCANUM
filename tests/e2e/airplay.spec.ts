import { test, expect } from './fixture'

test('汽坊排险可在村庄布阵、闭门蒸制、开窗泄压并重试', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  page.on('request', request => {
    const url = request.url()
    if (url.startsWith('http') && !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(url)) {
      errors.push('Unexpected external request to ' + new URL(url).origin)
    }
  })
  const elaina = process.env.ARCANUM_KKS === '1' && process.env.ARCANUM_OFFLINE === '1'
  const loaded = elaina && page.waitForResponse(r => r.url().endsWith('/.local/kks-look/avatar.glb') && r.ok())
  await page.goto(elaina ? '/?avatar=kks#village' : '/#village')
  if (loaded) await loaded
  const hud = page.getByTestId('village-hud')
  await expect(hud).toBeVisible({ timeout: 30000 })
  await expect(page.locator('.v-world')).toBeFocused()
  await page.keyboard.press('j')
  await page.getByTitle('进入汽坊排险', { exact: true }).click()
  await expect(hud).toHaveAttribute('data-chapter', 'airplay')
  await expect(page.getByRole('button', { name: '1 启扉', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(hud).toHaveAttribute('data-sealed', 'false')
  await page.keyboard.press('e')
  await page.keyboard.press('e')
  await expect(hud).toHaveAttribute('data-circles', '-0.75,-1.20')
  await page.keyboard.press('Space')
  await expect(hud).toHaveAttribute('data-sealed', 'true', { timeout: 10000 })
  await expect(hud).toHaveAttribute('data-steamed', 'true', { timeout: 20000 })
  if (process.env.ARCANUM_CAPTURE) await page.screenshot({ path: test.info().outputPath('airplay.png') })
  await page.keyboard.press('Space')
  await expect(hud).toHaveAttribute('data-sealed', 'false')
  await expect(hud).toHaveAttribute('data-broken', '0')
  const button = page.getByRole('button', { name: /排险完成/ })
  await expect(button).toBeVisible({ timeout: 20000 })
  await button.click()
  await expect(hud).toHaveAttribute('data-steamed', 'false')
  await expect(hud).toHaveAttribute('data-complete', 'false')
  await expect(hud).toHaveAttribute('data-circles', '')
  await page.keyboard.press('m')
  await page.getByTitle('进入自由漫游', { exact: true }).click()
  await expect(hud).toHaveAttribute('data-chapter', 'free')
  expect(errors).toEqual([])
})
