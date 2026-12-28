const {chromium,expect}=require('@playwright/test')
const fs=require('node:fs')
async function main(){
 const browser=await chromium.launch({channel:'msedge',headless:true})
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}})
  const id='123e4567-e89b-42d3-a456-426614174000'
  let title='给自己留一点时间，整理本周求职记录'
  await page.route('**/v1/**',route=>{
   const url=new URL(route.request().url())
   const plan={id,title,day:'2026-12-15',time:'14:30',category:'求职',version:1,done:false}
   const json=url.pathname.endsWith('/me/life-plans')?{items:[plan],next_cursor:null}:url.pathname.endsWith('/actions')?[]:{items:[],dates:[],next_cursor:null}
   return route.fulfill({json})
  })
  await page.goto('http://127.0.0.1:5188/')
  await page.evaluate(async()=>{const api=await import('/src/lib/request.js');api.setSession('ui-fixture-token')})
  await page.goto(`http://127.0.0.1:5188/#/pages/followups/index?plan_id=${id}`)
  const card=page.locator('.notification-plan')
  await expect(card).toBeVisible()
  await expect(card.locator('.notification-plan-title')).toHaveText(title)
  await expect(card.locator('.notification-plan-date')).toContainText('14:30')
  await expect(page.getByText('已定位到 2026-12-15 的计划',{exact:true})).toHaveCount(1)
  fs.mkdirSync('delivery/qa',{recursive:true})
  await page.screenshot({path:'delivery/qa/notification-plan-390.png'})
  await card.locator('.notification-plan-action').click()
  await expect(page.locator('.plan-modal')).toBeVisible()
  await page.locator('.plan-cancel').click()
  title='整理本周求职记录与面试反馈，为下一次沟通准备一份清晰、从容的行动清单'
  await page.goto('about:blank')
  await page.goto(`http://127.0.0.1:5188/#/pages/followups/index?plan_id=${id}`)
  await page.setViewportSize({width:320,height:740})
  await expect(card.locator('.notification-plan-title')).toHaveText(title)
  const bounds=await card.boundingBox()
  if(bounds.x<0||bounds.x+bounds.width>321)throw Error('Card overflows narrow screen')
  await page.screenshot({path:'delivery/qa/notification-plan-320.png'})
  console.log('Notification landing UI passed: hierarchy, original location banner retained, detail action, long title at 320px; fixture API only')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
