const { chromium, expect } = require('@playwright/test')
const base = process.env.THEME_H5_URL || 'http://127.0.0.1:5199'
async function run() {
  const browser = await chromium.launch({ channel:'msedge' })
  try {
    for (const [id,width] of [['sea',390],['moon',320],['sunny',375],['default',768]]) {
      const page = await browser.newPage({ viewport:{width,height:width===320?640:844} })
      page.setDefaultTimeout(5000)
      await page.addInitScript(id=>localStorage.setItem('gap_device_theme_v1',id+'/v1'),id)
      await page.goto(base+'/#/pages/home/index')
      const click = selector=>page.locator(selector+':visible').first().click()
      await click('.guide-entry')
      const focus=page.locator('.guide-focus:visible')
      for (const n of [1,2,1,2,3,4,5,6]) {
        await expect(page.locator('.guide-title:visible')).toContainText(n+'/6')
        await expect(focus).toBeInViewport()
        await page.waitForTimeout(550)
        const bounds = await focus.evaluate(el => {
          const rect = () => el.getBoundingClientRect().toJSON()
          const highlighted = rect()
          el.classList.remove('guide-focus')
          const normal = rect()
          el.classList.add('guide-focus')
          return { highlighted, normal }
        })
        expect(bounds.highlighted).toEqual(bounds.normal)
        if(n===5) await page.screenshot({path:'delivery/theme/guide-plan-'+id+'.png'})
        await focus.click({timeout:2500})
        await expect(page.locator('.guide-example:visible')).toBeVisible()
        await expect(page.locator('uni-modal:visible')).not.toBeVisible()
        if(n===1 || n===5) await page.screenshot({path:'delivery/theme/guide-'+id+n+'.png'})
        if(n===2 && !page.retried){page.retried=true;await click('.previous');await click('.previous')}
        else await click('.forward')
      }
      await expect(page.locator('.guide-layer:visible')).toHaveCount(0)
      await page.goto(base+'/#/pages/help/index')
      await click('.guide-entry')
      await click('.skip')
      await expect(page.locator('.home-page')).toBeVisible()
      await expect(page.locator('.guide-entry:visible')).toHaveCount(0)
      console.log('PASS',id,width)
      await page.close()
    }
  } finally {await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
