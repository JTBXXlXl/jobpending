const { chromium, expect } = require('@playwright/test')
async function main() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
    let release
    let gate = new Promise(resolve => { release = resolve })
    let fail = false
    await page.route('**/v1/**', async route => {
      const path = new URL(route.request().url()).pathname
      let data = { items: [], next_cursor: null }
      if (path.endsWith('/me/dashboard')) {
        await gate
        if (fail) return route.fulfill({ status: 503, json: { message: '模拟加载失败' } })
        data = { active_cards: 130, new_this_week: 25, updated_this_week: 18 }
      } else if (path.endsWith('/actions')) data = [{ id: 'a', status: 'pending', due_on: '2020-01-01' }]
      else if (path.endsWith('/me/weekly-review')) data = { new_cards: 25, updated_cards: 18 }
      await route.fulfill({ json: data })
    })
    await page.goto('http://localhost:5192/')
    await page.evaluate(() => { uni.setStorageSync('gap_session', { access_token: 'fictional-overview' }) })
    await page.reload()
    const cards = page.locator('.home-overview-card')
    const grid = page.locator('.home-overview')
    await expect(cards).toHaveCount(4)
    await expect(grid).toHaveClass(/is-loading/)
    const before = await grid.boundingBox()
    const sweep = await cards.first().evaluate(el => getComputedStyle(el, '::before').animationName)
    if (sweep === 'none') throw Error('扫光未启用')
    release()
    await expect(grid).not.toHaveClass(/is-loading/)
    const values = () => page.locator('.home-card-number').evaluateAll(nodes => nodes.map(el => Number(el.textContent.match(/\d+/)?.[0])))
    let previous = [0, 0, 0, 0]
    const samples = []
    for (let i = 0; i < 12; i++) {
      const next = await values()
      if (next.some((n, index) => n < previous[index])) throw Error('数字倒退')
      samples.push(next)
      previous = next
      await page.waitForTimeout(85)
    }
    if (!samples.some(row => row[1] > 0 && row[1] < 130)) throw Error('未观察到递增过程')
    if (previous.join() !== '1,130,25,18') throw Error(`最终统计错误 ${previous}`)
    const after = await grid.boundingBox()
    if (Math.abs(before.height - after.height) > 1 || Math.abs(before.y - after.y) > 1) throw Error('加载造成布局变化')
    await page.screenshot({ path: 'delivery/qa/home-overview-loaded-390.png', fullPage: true })
    await page.setViewportSize({ width: 320, height: 740 })
    await expect(cards).toHaveCount(4)
    await page.setViewportSize({ width: 1280, height: 900 })
    await expect(cards).toHaveCount(4)
    fail = true
    await page.reload()
    await expect(page.getByText('重新加载统计', { exact: true })).toBeVisible()
    await expect(cards).toHaveCount(4)
    await expect(grid).not.toHaveClass(/is-loading/)
    fail = false
    await page.getByText('重新加载统计', { exact: true }).click()
    await expect(page.locator('.home-card-number').nth(1)).toHaveText('130 张')
    console.log('PASS: 四卡固定占位、扫光、数字单调递增及精确终值、加载前后布局稳定、失败重试、320/390/1280px')
  } finally { await browser.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
