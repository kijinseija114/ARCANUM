// 从仓库根目录启动。仅接受本机预览和全新的结果子目录，详见 ../A1.md。
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { chromium } from '@playwright/test'
import { observe } from './observe.mjs'

const [build, label, count = '3'] = process.argv.slice(2)
const loopback = process.env.ARCANUM_TEST_URL
assert(/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(loopback), 'Set ARCANUM_TEST_URL to local preview')
for (const name of [build, label]) assert(name && /^[\w-]+$/.test(name), 'Use a new build and run name')
assert(/^[1-9]$/.test(count))
const root = '.local/g0-a1/' + build
const output = root + '/' + label
const index = readFileSync(root + '/dist/index.html')
const response = await fetch(loopback, { redirect: 'error' })
assert(response.ok && index.equals(Buffer.from(await response.arrayBuffer())), 'Wrong preview')
mkdirSync(output)
const hash = data => createHash('sha256').update(data).digest('hex')
const identity = {
  head: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  index: hash(index), lock: hash(readFileSync('package-lock.json')),
  node: process.version, start: new Date().toISOString(), repeats: +count,
}
function save(file, record) {
  writeFileSync(output + '/' + file + '.json', JSON.stringify(record) + '\n', { flag: 'wx' })
}
save('identity', identity)
const local = { baseURL: loopback, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'zh-CN' }
const launch = { channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader', '--mute-audio'] }

async function isolated(name, fn) {
  const browser = await chromium.launch(launch)
  const context = await browser.newContext(local)
  try {
    const page = await context.newPage()
    const issues = { exceptions: 0, errors: 0, warnings: 0, rapier: 0, outside: 0 }
    page.on('pageerror', () => { issues.exceptions++ })
    page.on('console', message => {
      if (message.type() === 'error') issues.errors++
      if (message.type() === 'warning') {
        issues.warnings++
        if (/deprecated parameters for the initialization/i.test(message.text())) issues.rapier++
      }
    })
    page.on('request', req => {
      if (/^https?:/.test(req.url()) && new URL(req.url()).origin !== loopback) issues.outside++
    })
    const record = { start: new Date().toISOString(), chrome: browser.version(), issues }
    await fn(page, record)
    record.end = new Date().toISOString()
    save(name, record)
    console.log(name, record.start, record.end, issues)
    assert(!(issues.exceptions || issues.errors || issues.outside), 'Inspect unexpected browser issue counts')
  } finally {
    await context.close()
    await browser.close()
  }
}
const wait = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 45_000 })
const key = (page, value) => page.keyboard.press(value)
const button = (page, name) => page.getByRole('button', { name, exact: true }).click()
const chapter = async (page, title, id) => {
  await key(page, 'm')
  await page.getByTitle('进入' + title, { exact: true }).click()
  await wait(page, name => document.querySelector('.v-hud')?.dataset.chapter === name &&
    !document.querySelector('dialog[open]'), id)
}
const noGesture = page => wait(page, () => !document.querySelector('.v-actions').dataset.gesture)
async function storeSeals(page, number) {
  for (let i = 1; i <= number; i++) {
    await key(page, 'e')
    await key(page, 'f')
    await wait(page, n => Number(document.querySelector('.v-hud').dataset.prepared) === n, i)
    await noGesture(page)
  }
}
async function pressAndObserve(page, value, kind) {
  const code = ({ e: 'KeyE', f: 'KeyF' })[value] ?? value
  await page.evaluate(p => window.a1.arm(...p), [code, kind])
  await key(page, value)
  await wait(page, () => window.a1.completed())
}
async function begin(page, name) {
  console.log('  ' + name)
  await page.evaluate(scene => window.a1.begin(scene), name)
}
async function end(page, record, goal, peak) {
  if (peak) {
    await wait(page, n => Number(document.querySelector('.v-hud').dataset.entities) === n, peak)
    if (goal) await page.locator('.v-complete').waitFor()
  }
  if (goal || peak) {
    await wait(page, () => {
      const d = document.querySelector('.v-hud').dataset
      return d.entities === '0' && d.active === '0' && d.circles === '' && d.prepared === '0'
    })
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
  }
  const sample = await page.evaluate(() => window.a1.end())
  // 在首场结束后再查询 GL，避免额外同步开销进入首个输入的关键路径。
  if (!record.samples.length) {
    record.cold = await page.evaluate(() => window.a1.cold())
    assert.equal(record.cold.editor, sample.name === 'workshop')
  }
  assert(!sample.hidden && sample.raf.length > 2 && sample.events.every(event => event.next != null))
  if (goal) assert(sample.passed)
  if (goal || peak) assert(sample.cleared)
  if (peak) assert.equal(Math.max(...sample.hud.map(r => r[3])), peak)
  if (sample.name === 'six') assert(sample.hud.some(r => r[3] === 108 && r[4] === 6))
  record.samples.push(sample)
}
async function cold(page, record, route) {
  await page.addInitScript(observe)
  await page.goto(route)
  await wait(page, () => window.a1?.readyAt)
  record.samples = []
}
async function workshop(page, record) {
  await cold(page, record, '/')
  await begin(page, 'workshop')
  await pressAndObserve(page, 'F8', 'run')
  await wait(page, () => Number(document.querySelector('.telemetry-tag').textContent.slice(2)) >= 235)
  await end(page, record)
}
async function village(page, record) {
  await cold(page, record, '/#village')
  await begin(page, 'lantern')
  for (const n of [1, 2, 3]) {
    await pressAndObserve(page, 'Space', 'staff')
    await wait(page, number => document.querySelector('[data-testid="journey-goal"]').textContent === number + ' / 3', n)
    await noGesture(page)
  }
  await end(page, record, true)
  await chapter(page, '双生花庭', 'twins')
  await storeSeals(page, 2)
  await begin(page, 'twins')
  await pressAndObserve(page, 'f', 'ignite')
  await end(page, record, true, 60)
  for (const [title, id, stars] of [['日月大祭', 'eclipse', 108], ['星海合奏', 'duet', 216]]) {
    await chapter(page, title, id)
    await key(page, 'e')
    await begin(page, id)
    await pressAndObserve(page, 'e', 'ground')
    if (id === 'duet') await key(page, 'Space')
    await end(page, record, true, stars)
  }
  await chapter(page, '自由漫游', 'free')
  await key(page, '2')
  await storeSeals(page, 3)
  await begin(page, 'six')
  await pressAndObserve(page, 'f', 'ignite')
  for (let n = 4; n <= 6; n++) {
    await pressAndObserve(page, 'Space', 'staff')
    await wait(page, expected => Number(document.querySelector('.v-hud').dataset.active) === expected, n)
    await noGesture(page)
  }
  await end(page, record, false, 108)
}

for (let i = 1; i <= +count; i++) {
  await isolated('workshop-' + i, workshop)
  await isolated('village-' + i, village)
}
const { switches } = await import('./switches.mjs')
await isolated('switches', switches)
save('completed', { end: new Date().toISOString() })
