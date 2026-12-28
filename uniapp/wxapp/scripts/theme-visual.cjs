const { chromium } = require('@playwright/test')
const fs = require('fs'), path = require('path')
const phase = process.argv[2] || 'after'
if (phase === 'before' && fs.existsSync('delivery/theme/before/measurements.json')) throw Error('Archived pre-migration evidence must not be overwritten')
const routes = JSON.parse(fs.readFileSync('src/pages.json','utf8')).pages.map(p=>p.path).filter(p=>!p.includes('/themes/'))
;(async()=>{
 const browser = await chromium.launch({channel:'msedge',headless:true})
 const context = await browser.newContext({viewport:{width:390,height:844},timezoneId:'Asia/Shanghai',reducedMotion:'reduce'})
 await context.addInitScript(()=> { const FixedDate=Date; window.Date=class extends FixedDate { constructor(...args){super(...(args.length?args:['2026-12-26T04:00:00Z']))} static now(){return new FixedDate('2026-12-26T04:00:00Z').getTime()} } })
 await context.route(url => url.pathname.startsWith('/v1/'),route=>route.fulfill({status:503,json:{code:'THEME_VISUAL_FIXTURE',message:'测试替身：服务暂不可用'}}))
 const page=await context.newPage(), result={conditions:{viewport:'390x844',date:'2026-12-26T04:00:00Z',font:'Windows system stack',data:'visitor; all APIs explicitly 503 test fixture; redirects are NOT content coverage',platform:'H5 Edge'},pages:[]}
 fs.mkdirSync(`delivery/theme/${phase}`,{recursive:true})
 try {
 for(const route of routes){
  console.log('capture',route); page.setDefaultTimeout(120000); page.setDefaultNavigationTimeout(120000)
  await page.goto(`http://localhost:5198/#/${route}`, {waitUntil:'domcontentloaded'});
  await page.locator('.page').first().waitFor({state:'visible',timeout:120000}); await page.waitForTimeout(1000)
  await page.screenshot({timeout:15000,path:`delivery/theme/${phase}/${route.split('/')[1]}.png`,fullPage:true})
  const geometry=await page.locator('.page').first().evaluate(el=>[el,...el.querySelectorAll('.topbar,.page-heading,.home-hero,.home-overview-card,.me-account-panel,.bottom-nav,.card,.form-error')].map(n=>{let r=n.getBoundingClientRect();return {class:n.className,x:r.x,y:r.y,width:r.width,height:r.height,font:getComputedStyle(n).fontSize}})).catch(()=>[])
  result.pages.push({route,url:page.url(),geometry})
 }
 fs.writeFileSync(`delivery/theme/${phase}/measurements.json`,JSON.stringify(result,null,2))
 } finally { await browser.close() }
 console.log(`${phase}: captured ${routes.length} route entries (redirects recorded)`)
})().catch(e=>{console.error(e);process.exitCode=1})
