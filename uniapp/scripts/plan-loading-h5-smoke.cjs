const { chromium, expect } = require('@playwright/test')
async function main() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
    let release
    let gate = new Promise(resolve => { release = resolve })
    let populated = false
    await page.route('**/v1/**', async route => {
      const path = new URL(route.request().url()).pathname
      let data = { items: [], next_cursor: null }
      if (path.endsWith('/actions')) {
        await gate
        const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
        data = populated ? [{ id: 'fixture-action', card_id: 'fixture-card', content: '准备虚构面试资料', due_on: today, status: 'pending' }] : []
      } else if (path.endsWith('/actions/calendar')) data = { dates: [], items: [], has_more: false }
      else if (path.endsWith('/me/weekly-review')) data = { new_cards: 0, updated_cards: 0 }
      await route.fulfill({ json: data })
    })
    await page.goto('http://localhost:5194/')
    await page.evaluate(() => { uni.setStorageSync('gap_session', { access_token: 'fictional-plan' }); uni.switchTab({ url: '/pages/followups/index' }) })
    const panel = page.locator('.plan-list')
    await expect(panel.locator('.day-items-spinner')).toBeVisible()
    await expect(panel.locator('.empty-state')).toHaveCount(0)
    await expect(panel.locator('.section-title-text').first()).toBeVisible()
    const animation = await panel.locator('.day-items-spinner').evaluate(el => getComputedStyle(el).animationName)
    if (animation === 'none') throw Error('转圈动画未启用')
    await page.screenshot({ path: 'delivery/qa/plan-loading-390.png', fullPage: true })
    release()
    await expect(panel.locator('.day-items-spinner')).toHaveCount(0)
    await expect(panel.locator('.empty-state')).toBeVisible()
    populated = true
    gate = new Promise(resolve => { release = resolve })
    await page.reload()
    await expect(panel.locator('.day-items-spinner')).toBeVisible()
    release()
    await expect(panel.getByText('准备虚构面试资料', { exact: true })).toBeVisible()
    await expect(panel.locator('.day-items-spinner')).toHaveCount(0)
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 900 })
      await expect(panel.getByText('准备虚构面试资料', { exact: true })).toBeVisible()
    }
    console.log('PASS: 卡片固定显示、转圈加载、不提前显示空态、空列表和有事项响应、320/390/1280px')
  } finally { await browser.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
