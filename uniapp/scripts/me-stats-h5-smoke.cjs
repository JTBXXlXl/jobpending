const { chromium, expect } = require('@playwright/test')

async function main() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
    let failing = false
    let empty = false
    let pages = 0
    await page.route('**/v1/**', async route => {
      const url = new URL(route.request().url())
      let data = {}
      let status = 200
      if (url.pathname.endsWith('/cards')) {
        pages++
        if (failing) { status = 503; data = { message: '模拟网络失败' } }
        else if (empty) data = { items: [], next_cursor: null }
        else data = url.searchParams.has('cursor')
          ? { items: [{ id: '3', status: 'rejected', applied_on: '2026-12-01' }], next_cursor: null }
          : { items: [{ id: '1', status: 'pending_application' }, { id: '2', status: 'applied' }], next_cursor: 'page2' }
      } else if (url.pathname.endsWith('/actions')) data = empty ? [] : [{ id: 'a', status: 'pending', due_on: '2099-01-01' }]
      else if (url.pathname.endsWith('/me')) data = { id: 'fictional-user', display_name: '测试用户', avatar_url: null }
      await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) })
    })
    await page.goto('http://localhost:5188/')
    await page.evaluate(() => {
      uni.setStorageSync('gap_session', { access_token: 'fictional-test-token', user_id: 'fictional-user' })
      uni.switchTab({ url: '/pages/me/index' })
    })
    const values = page.locator('.me-stat-value')
    await expect(values).toHaveText(['3', '2', '1'])
    await expect(page.locator('.me-stat-label').first()).toHaveText('投递记录')
    if (pages !== 2) throw new Error('未读取完整分页')
    await page.reload()
    await expect(values).toHaveText(['3', '2', '1'])
    failing = true
    await page.reload()
    await expect(values).toHaveText(['—', '—', '—'])
    await expect(page.getByText(/统计加载失败/)).toBeVisible()
    failing = false
    await page.getByText('重试', { exact: true }).click()
    await expect(values).toHaveText(['3', '2', '1'])
    await page.setViewportSize({ width: 1280, height: 900 })
    await expect(values.first()).toBeVisible()
    empty = true
    await page.reload()
    await expect(values).toHaveText(['0', '0', '0'])
    await page.evaluate(() => { uni.removeStorageSync('gap_session') })
    await page.reload()
    await expect(page.locator('.me-stat-label').first()).toHaveText('本地存储')
    console.log('PASS: 云端完整分页、刷新、失败、重试、空数据、退出及手机/桌面显示')
  } finally { await browser.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
