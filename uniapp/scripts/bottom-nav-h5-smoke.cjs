const { chromium, expect } = require('@playwright/test')
async function main() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
    await page.route('**/v1/**', route => route.fulfill({ json: { items: [], next_cursor: null, dates: [] } }))
    await page.goto('http://localhost:5196/')
    const nav = () => page.locator('.bottom-nav:visible')
    await expect(nav().locator('.bottom-nav-item')).toHaveCount(5)
    await nav().locator('[aria-label="新增投递记录"]').click()
    await expect(page.getByText('尚未登录', { exact: true })).toBeVisible()
    await page.getByText('取消', { exact: true }).click()
    await page.evaluate(() => uni.setStorageSync('gap_session', { access_token: 'fictional-nav' }))
    for (const [label, id] of [['工具箱', 'toolbox'], ['计划', 'followups'], ['我的', 'me'], ['首页', 'home']]) {
      await nav().locator(`[aria-label="${label}"]`).click()
      if (id !== 'home') await expect(page).toHaveURL(new RegExp(`/pages/${id}/index`))
      await expect(nav().locator('.selected')).toHaveAttribute('aria-label', label)
    }
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      const add = nav().locator('.bottom-nav-add')
      const box = await add.boundingBox()
      await expect(add.getByText('岗位', { exact: true })).toBeVisible()
      const navBox = await nav().boundingBox()
      if (box.y >= navBox.y) throw Error('中间按钮未凸起')
      if (Math.abs(box.x + box.width / 2 - width / 2) > 2) throw Error('添加按钮未居中')
      if (box.height < 44) throw Error('点击区域过小')
      await expect(nav().locator('image, img').first()).toBeVisible()
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({ path: 'delivery/qa/bottom-nav-390.png' })
    await nav().locator('[aria-label="新增投递记录"]').click()
    await expect(page.locator('.create-dialog')).toBeVisible()
    await expect(page).toHaveURL(/pages\/cards\/index\?create=1/)
    console.log('PASS: 五项导航、四个tab切换和选中态、游客登录提示、添加打开投递表单、320/390/1280px居中和点击区域')
  } finally { await browser.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
