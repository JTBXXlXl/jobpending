const { chromium, expect } = require('@playwright/test')
const base = process.env.THEME_H5_URL || 'http://127.0.0.1:5199'
const fs = require('node:fs')
const out = 'delivery/theme/sea/interaction'
fs.mkdirSync(out, { recursive:true })

async function check() {
  const browser = await chromium.launch({ channel:'msedge' })
  try {
    const page = await browser.newPage({ viewport:{ width:390, height:844 } })
    page.setDefaultTimeout(8000)
    await page.route(url => url.pathname.startsWith('/v1/'), route => route.fulfill({ status:503, json:{} }))
    await page.addInitScript(() => {
      const set = (key, data) => localStorage.setItem(key, JSON.stringify({ type:'object', data }))
      set('gap_session', { access_token:'visual-test-only', user_id:'visual-user', provider:'manual' })
      const key = 'gap-skill-goals-v1::visual-user'
      if (!localStorage.getItem(key)) set(key, [{ id:'test', title:'阅读', target:4, progress:1, source:'local' }])
    })
    const open = name => page.goto(base + '/#/pages/' + name)
    const snap = name => page.screenshot({ path:out+'/'+name+'.png' })
    await open('themes/index')
    await page.locator('.preview-sea').click()
    await page.locator('.theme-preview-dialog .theme-action').click()
    const sea = () => expect(page.locator('.page').first()).toHaveClass(/hz-theme-sea-v1/)
    await sea()
    await page.reload()
    await sea()
    await open('skills/index')
    await sea()
    const fill = page.locator('.fill').first()
    await expect(fill).toHaveAttribute('style', /25%/)
    await page.locator('.progress-row uni-button').first().click()
    await expect(fill).toHaveAttribute('style', /50%/)
    await expect(fill).toHaveCSS('background-color','rgb(0, 99, 95)')
    await expect(page.locator('.track').first()).toHaveCSS('background-color','rgb(204, 238, 229)')
    await snap('skills')
    await open('life/index?tool=habit')
    await page.locator('.habit-new-button').click()
    const options = page.locator('.habit-icon-option')
    for (const index of [1, 3]) {
      await options.nth(index).click()
      await expect(page.locator('.sea-check')).toHaveCount(1)
      await expect(options.nth(index).locator('.sea-check')).toBeVisible()
      await expect(options.nth(index)).toHaveCSS('background-color','rgb(175, 230, 212)')
    }
    await page.locator('uni-toast').waitFor({ state:'hidden' })
    await snap('habit')
    const field = page.locator('.habit-modal input').first()
    await expect(page.locator('.habit-modal .uni-input-placeholder').first()).toHaveCSS('color','rgb(82, 110, 118)')
    await field.fill('散步')
    await expect(field).toHaveCSS('color','rgb(6, 41, 51)')
    await open('home/index')
    const car = page.locator('.sea-car:visible').first()
    const position = () => page.evaluate(() => {
      const center = selector => {
        const box = [...document.querySelectorAll(selector)].find(el => el.getClientRects().length).getBoundingClientRect()
        return box.left + box.width / 2
      }
      return Math.abs(center('.sea-train') - center('.bottom-nav-item.selected'))
    })
    await expect(car).toBeVisible()
    await expect.poll(position).toBeLessThan(2)
    for (const index of [1, 4, 3, 0, 1]) {
      await page.locator('.bottom-nav-item:visible').nth(index).click()
      await expect(page.locator('.bottom-nav-item:visible').nth(index)).toHaveClass(/selected/)
      await expect(car).toBeVisible()
      const path = await car.evaluate(el => el.getAnimations()[0]?.effect.getKeyframes().map(k => k.transform))
      console.log(index, path)
      expect(path?.[0]).not.toEqual(path?.[1])
      await expect.poll(position).toBeLessThan(2)
    }
    await snap('rail')
    for (const id of ['moon', 'sunny', 'default', 'sea']) {
      await open('themes/index')
      await page.locator('.preview-' + id).click()
      await page.locator('.theme-preview-dialog .theme-action').click()
      await expect(page.locator('.page').first()).toHaveClass(new RegExp('hz-theme-' + id + '-v1'))
      await open('home/index')
      await expect(page.locator('.bottom-nav:visible')).toHaveClass(new RegExp('hz-theme-' + id + '-v1'))
      await expect(page.locator('.sea-rail:visible')).toHaveCount(id === 'sea' ? 1 : 0)
    }
    console.log('PASS switch, reload, progress, habit selection, input contrast and navigation')
  } finally { await browser.close() }
}
check().catch(error => { console.error(error); process.exitCode = 1 })

