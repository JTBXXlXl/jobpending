const path = require('node:path')
const { randomUUID, randomBytes, createHmac } = require('node:crypto')
const { NestFactory } = require('@nestjs/core')
const { AppModule } = require('../dist/module')
const { Database } = require('../dist/database')
const { ExportService } = require('../dist/exports')
const frontend = path.resolve(__dirname, '../../uniapp/wxapp')
const { chromium, expect } = require(require.resolve('@playwright/test', { paths: [frontend] }))

async function run() {
  const target = new URL(process.env.DATABASE_URL)
  if (process.env.THEME_DB_TEST_ALLOWED !== 'true' || target.host !== '127.0.0.1:55432' || target.pathname !== '/gap_test') throw Error('Local theme QA database required')
  const app = await NestFactory.create(AppModule, { logger: false })
  app.get(ExportService).onModuleInit = async () => {}
  const db = app.get(Database)
  let browser, user
  try {
    app.setGlobalPrefix('v1')
    app.useStaticAssets(path.join(frontend, 'dist/theme-sync-local'))
    await app.listen(0, '127.0.0.1')
    const origin = await app.getUrl()
    user = (await db.query("INSERT INTO users(wechat_openid,display_name) VALUES($1,'Theme H5 QA') RETURNING id",[randomUUID()])).rows[0].id
    browser = await chromium.launch({channel:'msedge'})
    async function device(width) {
      const token = randomBytes(32).toString('base64url')
      await db.query("INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '1 hour')",[user,createHmac('sha256',process.env.SESSION_HMAC_SECRET).update(token).digest('hex')])
      const page = await browser.newPage({viewport:{width,height:844}})
      page.setDefaultTimeout(10000)
      await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
      page.on('pageerror', e => console.error(e.message))
      page.on('response', r => {if(r.url().includes('/v1/')) console.log(width,r.request().method(),new URL(r.url()).pathname,r.status())})
      await page.addInitScript(data => localStorage.setItem('gap_session',JSON.stringify({type:'object',data})),{user_id:user,access_token:token,provider:'manual'})
      await page.goto(origin+'/#/pages/themes/index')
      await expect(page.locator('.theme-release')).toHaveCount(4)
      await expect(page.locator('.theme-selected .preview-sea')).toBeVisible()
      return page
    }
    const a = await device(390), b = await device(320)
    for (const [i,id] of ['moon','sunny','sea','default'].entries()) {
      const source = i%2 ? b : a, other = i%2 ? a : b
      await source.locator('.theme-release').filter({has:source.locator('.preview-'+id)}).locator('.theme-switch').click()
      const selected = '.hz-theme-'+id+'-v1 .theme-selected .preview-'+id
      await expect(source.locator(selected)).toBeVisible()
      await other.reload()
      await expect(other.locator(selected)).toBeVisible()
      console.log('Synced',id)
    }
    const events = await db.query('SELECT to_theme_id,reason FROM user_theme_switch_events WHERE user_id=$1 ORDER BY preference_revision',[user])
    expect(events.rows.map(row=>row.reason)).toEqual(['user_apply','user_apply','user_restore_default','user_apply'])
    expect(events.rows.map(row=>row.to_theme_id)).toEqual(['moon','sunny','sea','default'])
  } finally {
    await browser?.close()
    if(user) {
      for(const table of ['user_theme_switch_events','user_theme_preferences','operations','sessions']) await db.query('DELETE FROM '+table+' WHERE user_id=$1',[user])
      await db.query('DELETE FROM users WHERE id=$1',[user])
    }
    await app.close()
  }
}
run().catch(error=>{console.error(error.message);process.exitCode=1})
