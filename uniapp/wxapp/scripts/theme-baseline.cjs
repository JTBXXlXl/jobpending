// Reviewable, repeatable CURRENT-state baselines; never rewrite archived migration evidence.
const { chromium, expect } = require('@playwright/test')
const fs = require('fs'), path = require('path'), crypto = require('crypto')
const { execFileSync } = require('child_process')
const { reviewAntialias } = require('./theme-antialias.cjs')
const base = process.env.THEME_H5_URL || 'http://127.0.0.1:5199'
const mode = process.argv[2] || 'check'
if (!['record', 'check', 'probe', 'moon', 'sunny','sea'].includes(mode)) throw Error('Use record, check, probe, moon, sunny or sea')
const illustrated = ['moon','sunny','sea'].includes(mode)
const root = illustrated ? 'delivery/theme/'+mode : 'delivery/theme/baseline'
if (mode === 'record' && fs.existsSync(`${root}/manifest.json`)) throw Error('Baseline exists; review and archive it before recording a replacement')
if (mode === 'check' && !fs.existsSync(`${root}/manifest.json`)) throw Error('A complete reviewed baseline manifest is required before checking')
const partialReport = 'delivery/theme/baseline-record-result.json'
const manifest = mode === 'check' ? JSON.parse(fs.readFileSync(`${root}/manifest.json`)) : mode === 'record' && fs.existsSync(partialReport) ? JSON.parse(fs.readFileSync(partialReport)) : null
const isRasterNoise = pixels => pixels.sameSize && pixels.changedPixels <= 64 && pixels.maxChannelDelta <= 6
const routes = JSON.parse(fs.readFileSync('src/pages.json')).pages.map(p => p.path)
const card = { id: 'visual-card', version: 1, title: '有光公司 · 前端工程师', company: '有光公司（虚构）', role: '前端工程师', source: '招聘网站', status: 'pending_application', discovered_on: '2026-12-26', note: '虚构视觉验收记录；用于检查较长内容与换行。'.repeat(4) }
const publicPages = ['home', 'toolbox', 'followups', 'me', 'help', 'login', 'agreement', 'privacy', 'themes']
const scenarios = routes.map(route => ({ name: route.split('/')[1], route, signed: !publicPages.includes(route.split('/')[1]), query: ['card-detail', 'card-edit'].includes(route.split('/')[1]) ? '?id=visual-card' : '', target: route.includes('card-detail') ? '.detail-dialog' : route.includes('card-edit') ? '.edit-dialog' : '.page' }))
scenarios.push(
  { name: 'cards-error', route: 'pages/cards/index', signed: true, target: '.form-error' },
  { name: 'cards-empty', route: 'pages/cards/index', signed: true, empty: true, target: '.cards-section-head' },
  { name: 'cards-create', route: 'pages/cards/index', signed: true, query: '?create=1', target: '.create-dialog' },
  { name: 'cards-create-date', route: 'pages/cards/index', signed: true, query: '?create=1', steps: ['.create-dialog .date-trigger'], target: '.calendar' },
  { name: 'cards-create-channel', route: 'pages/cards/index', signed: true, query: '?create=1', steps: ['.channel-toggle'], target: '.channel-options' },
  { name: 'cards-create-status', route: 'pages/cards/index', signed: true, query: '?create=1', steps: ['.status-trigger'], target: '.status-options' },
  { name: 'cards-filter', route: 'pages/cards/index', signed: true, steps: ['.cards-date-button'], target: '.date-filter-dialog' },
  { name: 'plan-calendar', route: 'pages/followups/index', steps: ['.week-month-title'], target: '.week-panel.open' },
  { name: 'plan-create', route: 'pages/followups/index', steps: ['.followups-create-button'], target: '.plan-edit-modal' },
  { name: 'plan-category', route: 'pages/followups/index', steps: ['.followups-create-button', '.plan-inline-trigger'], target: '.plan-category-panel' },
  { name: 'plan-date', route: 'pages/followups/index', steps: ['.followups-create-button', '.plan-modal .date-trigger'], target: '.plan-modal .calendar' },
  { name: 'plan-time', route: 'pages/followups/index', steps: ['.followups-create-button', '.plan-modal .date-trigger', '.time-compact'], target: '.time-sheet' },
  { name: 'learning-create', route: 'pages/followups/index', steps: ['.plan-learning .text-button'], target: '.learning-modal' },
  { name: 'habit-create', route: 'pages/life/index', signed: true, query: '?tool=habit', steps: ['.habit-new-button'], target: '.habit-modal' },
  { name: 'habit-validation', route: 'pages/life/index', signed: true, query: '?tool=habit', steps: ['.habit-new-button', '.habit-save'], target: '.habit-modal-feedback' },
  { name: 'mood-create', route: 'pages/life/index', signed: true, query: '?tool=mood', steps: ['.mood-create-button'], target: '.mood-edit-modal' },
  { name: 'life-plan-create', route: 'pages/life/index', signed: true, steps: ['.plan-create-button'], target: '.plan-modal' },
  { name: 'skills-create', route: 'pages/skills/index', signed: true, steps: ['.skills-create'], target: '[role=dialog]' },
  { name: 'stories-create', route: 'pages/stories/index', signed: true, steps: ['.stories-create'], target: '[role=dialog]' },
  { name: 'interview-create', route: 'pages/interviews/index', signed: true, steps: ['.create'], target: '.editor-modal' },
  { name: 'reminder', route: 'pages/me/index', steps: ['.me-reminder-entry'], target: '.reminder-dialog' },
  { name: 'profile', route: 'pages/me/index', signed: true, steps: ['.me-edit-button'], target: '.profile-modal' },
  { name: 'help-dialog', route: 'pages/help/index', steps: ['.help-row'], target: '.help-dialog' },
  { name: 'theme-preview', route: 'pages/themes/index', steps: [illustrated ? '.preview-'+mode : '.preview-default'], target: '.theme-preview-dialog' }
)
;(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu', '--force-color-profile=srgb', '--disable-lcd-text'] })
  const report = { kind: 'current-state reproducibility, NOT reconstructed pre-migration evidence', mode, capture: 'fixed 844px viewport; no fullPage resize', rasterNoiseBudget: { maxChangedPixels: 64, maxChannelDelta: 6, masks: false }, antialiasReview: { maxRawPixels: 512, maxChannelDelta: 40, threshold: 0.1, maxDiffPixels: 0, updateSnapshots: 'none' }, rendering: 'software GPU disabled; sRGB; LCD text disabled', date: '2026-12-26T04:00:00Z', backend: 'intercepted existing card/me reads only; other APIs 503; no theme HTTP adapter', widths: [320, 390, 768], cases: [], failures: [] }
  if (illustrated) {
    report.kind = mode+' H5 route, layout and theme isolation checks; no pixel comparison'
    delete report.rasterNoiseBudget
    delete report.antialiasReview
  }
  fs.mkdirSync(root, { recursive: true })
  try {
    const selected = ['probe', 'moon', 'sunny','sea'].includes(mode) ? (process.env.THEME_BASELINE_CASES || '').split(',').filter(Boolean) : []
    await Promise.all(report.widths.map(async width => { for (const scenario of scenarios.filter(item => !selected.length || selected.includes(item.name))) {
      const key = `${width}/${scenario.name}`
      console.log(mode, key)
      // Resume an incomplete recording without replacing already captured evidence.
      // The independent check still reopens every case after the manifest is complete.
      const recorded = mode === 'record' ? manifest?.cases.find(item => item.key === key) : null
      if (recorded && !manifest.failures.some(item => item.key === key) && fs.existsSync(`${root}/${key}.png`) && crypto.createHash('sha256').update(fs.readFileSync(`${root}/${key}.png`)).digest('hex') === recorded.sha256) {
        report.cases.push(recorded)
        continue
      }
      const context = await browser.newContext({ viewport: { width, height: 844 }, timezoneId: 'Asia/Shanghai', reducedMotion: 'reduce' })
      if (illustrated) await context.addInitScript(id => localStorage.setItem('gap_device_theme_v1', id+'/v1'), mode)
      const errors = [], writes = []
      await context.addInitScript(signed => {
        const OriginalDate = Date
        window.Date = class extends OriginalDate { constructor(...args) { super(...(args.length ? args : ['2026-12-26T04:00:00Z'])) } static now() { return 1798257600000 } }
        // Exact H5 setStorageSync object encoding from the installed uni runtime.
        // Production tree-shakes window.uni; no debug API is added to the app.
        if (signed) localStorage.setItem('gap_session', JSON.stringify({ type: 'object', data: { access_token: 'visual-test-only', user_id: 'visual-user', provider: 'manual' } }))
      }, Boolean(scenario.signed))
      await context.route(url => url.pathname.startsWith('/v1/'), route => {
        const request = route.request(), pathname = new URL(request.url()).pathname.replace(/^\/v1/, '')
        if (request.method() !== 'GET') writes.push(`${request.method()} ${pathname}`)
        let data
        if (request.method() === 'GET' && pathname === '/me') data = { id: 'visual-user', display_name: '视觉验收（虚构）' }
        if (request.method() === 'GET' && pathname === '/cards/visual-card') data = card
        if (request.method() === 'GET' && /^\/cards\/visual-card\/(progress|status-events|actions)$/.test(pathname)) data = { items: [] }
        if (request.method() === 'GET' && pathname === '/cards' && scenario.empty) data = { items: [], next_cursor: null }
        return route.fulfill(data ? { status: 200, json: data } : { status: 503, json: { code: 'EXPLICIT_VISUAL_FIXTURE', message: '视觉测试替身：服务暂不可用' } })
      })
      const page = await context.newPage()
      page.setDefaultTimeout(20000); page.setDefaultNavigationTimeout(120000)
      page.on('pageerror', error => errors.push(error.message))
      try {
        await page.goto(`${base}/#/${scenario.route}${scenario.query || ''}`)
        await page.locator('.page').first().waitFor({ state: 'visible' })
        await page.waitForLoadState('networkidle')
        const expectedRoute = ['card-detail', 'card-edit'].includes(scenario.name) ? 'pages/cards/index' : scenario.route
        if (!page.url().includes(`#/${expectedRoute}`)) throw Error(`Unexpected redirect: ${page.url()}`)
        for (const selector of scenario.steps || []) await page.locator(selector).first().click()
        const target = page.locator(scenario.target).first()
        await expect(target).toBeVisible()
        if (scenario.name === 'card-detail') await expect(target).toContainText(card.company)
        if (scenario.name === 'card-edit') await expect(target.locator('.form-field').filter({ hasText: '公司 *' }).locator('input')).toHaveValue(card.company)
        await page.evaluate(() => document.fonts.ready)
        // A network-idle image may still be waiting for its first decoded frame.
        await page.evaluate(() => Promise.all(Array.from(document.images, image => image.decode())))
        // Click's implicit scrolling depends on how much of the trigger was visible.
        // Explicitly center the final target inside its scroll containers instead.
        await target.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }))
        await page.evaluate(() => window.scrollTo(0, 0))
        await page.waitForTimeout(scenario.name === 'plan-time' ? 1800 : 900)
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
        if (overflow) throw Error('Document horizontal overflow')
        const geometry = await target.evaluate(el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })
        if (geometry.x < -1 || geometry.x + geometry.width > width + 1) throw Error('Target outside horizontal viewport')
        if (scenario.name === 'plan-time') {
          const selected = await page.locator('.time-wheel').evaluate(wheel => {
            const rect = wheel.getBoundingClientRect(), center = rect.y + rect.height / 2
            const rows = Array.from(wheel.querySelectorAll('.time-wheel-item'))
            const nearest = items => items.reduce((best, row) => {
              const r = row.getBoundingClientRect(), distance = Math.abs(r.y + r.height / 2 - center)
              return !best || distance < best.distance ? { distance, text: row.textContent.trim() } : best
            }, null)?.text
            return [nearest(rows.slice(0, 24)), nearest(rows.slice(24))]
          })
          expect(selected).toEqual(['12时', '0分'])
        }
        const file = `${root}/${key}.png`
        if (illustrated) {
          await expect(page.locator('.page').first()).toHaveClass(new RegExp('hz-theme-'+mode+'-v1'))
          await expect(page.locator('.hz-theme-default-v1')).toHaveCount(0)
          if (errors.length || writes.length) throw Error(JSON.stringify({ errors, writes }))
          const contrast = ['sunny','sea'].includes(mode) ? await page.evaluate(require('./theme-contrast.cjs')) : undefined
          await page.screenshot({ path: file, animations: 'disabled', caret: 'hide' })
          report.cases.push({ key, geometry, route: scenario.route, contrast })
          continue
        }
        let buffer = await page.screenshot({ fullPage: false, animations: 'disabled', caret: 'hide' })
        // A second capture must agree before a file can become a baseline.
        let stable = false
        let stability = { kind: 'exact' }
        for (let attempt = 0; attempt < 5; attempt++) {
          await page.waitForTimeout(300)
          const repeat = await page.screenshot({ fullPage: false, animations: 'disabled', caret: 'hide' })
          if (buffer.equals(repeat)) { stable = true; break }
          const staging = `delivery/theme/baseline-stability/${mode}/${key}`
          fs.mkdirSync(path.dirname(staging), { recursive: true })
          fs.writeFileSync(`${staging}-a.png`, buffer); fs.writeFileSync(`${staging}-b.png`, repeat)
          const pixels = JSON.parse(execFileSync('python', ['scripts/theme-image-diff.py', `${staging}-a.png`, `${staging}-b.png`], { encoding: 'utf8' }))
          if (isRasterNoise(pixels)) { stability = { kind: 'raster-noise', ...pixels, before: `${staging}-a.png`, after: `${staging}-b.png` }; stable = true; break }
          buffer = repeat
        }
        if (!stable) throw Error('Unstable capture; baseline rejected')
        if (errors.length || writes.length) throw Error(JSON.stringify({ errors, writes }))
        let comparison = { kind: 'exact' }
        const expected = manifest?.cases.find(item => item.key === key)
        if (mode === 'record' && !fs.existsSync(file)) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, buffer) }
        else {
          if (!fs.existsSync(file)) throw Error(`Missing baseline: ${file}`)
          const baseline = fs.readFileSync(file)
          if (manifest && (!expected || expected.sha256 !== crypto.createHash('sha256').update(baseline).digest('hex'))) throw Error('Baseline file does not match its immutable manifest')
          if (expected && JSON.stringify(expected.geometry) !== JSON.stringify(geometry)) throw Error('Target geometry differs from baseline')
          if (!baseline.equals(buffer)) {
          const actual = `delivery/theme/baseline-actual/${key}.png`
          fs.mkdirSync(path.dirname(actual), { recursive: true }); fs.writeFileSync(actual, buffer)
          const pixels = JSON.parse(execFileSync('python', ['scripts/theme-image-diff.py', file, actual], { encoding: 'utf8' }))
          // Measured Windows Edge image-edge raster noise: <=64 pixels and <=6/255.
          // Any larger colour, position or content change still fails; no region is masked.
          comparison = { kind: 'raster-noise', ...pixels, actual }
          if (!isRasterNoise(pixels)) {
            if (!pixels.sameSize || pixels.changedPixels > 512 || pixels.maxChannelDelta > 40) throw Error(`Baseline differs: ${actual}; ${JSON.stringify(pixels)}`)
            const review = reviewAntialias([key])
            if (!review.passed.includes(key)) throw Error(`Baseline differs: ${actual}; ${JSON.stringify(pixels)}; antialias review: ${review.report}`)
            comparison = { kind: 'antialias-only', ...pixels, actual, review }
          }
          }
        }
        report.cases.push({ key, route: scenario.route, url: page.url(), target: scenario.target, geometry, comparison, stability, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'), writes: 0 })
        if (scenario.name === 'cards-create-channel') {
          await page.locator('.channel-option').last().click()
          await expect(page.locator('.channel-control input')).toHaveValue('58同城')
          await expect(page.locator('.channel-options')).toHaveCount(0)
        }
        if (scenario.name === 'plan-time') {
          await page.locator('.time-sheet-ok').click()
          await expect(page.locator('.plan-modal .time-compact-value')).toHaveText('12:00')
        }
      } catch (error) { report.failures.push({ key, message: error.message, pageErrors: errors, writes }); console.error(key, error.message); await page.screenshot({ path: `delivery/theme/failed-${width}-${scenario.name}.png`, fullPage: false }).catch(() => {}) }
      finally { await context.close() }
    } }))
  } finally { await browser.close() }
  const suffix = illustrated && process.env.THEME_BASELINE_CASES ? '-subset' : ''
  fs.writeFileSync(`delivery/theme/baseline-${mode}${suffix}-result.json`, JSON.stringify(report, null, 2))
  if (report.failures.length) throw Error(`${report.failures.length} failed cases; see baseline-${mode}${suffix}-result.json`)
  if (mode === 'record') fs.writeFileSync(`${root}/manifest.json`, JSON.stringify(report, null, 2))
  console.log(`PASS ${report.cases.length} route/state/width cases`)
})().catch(error => { console.error(error); process.exitCode = 1 })
