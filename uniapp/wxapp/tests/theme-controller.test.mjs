import test from 'node:test'
import assert from 'node:assert/strict'
import { createThemeController } from '../src/themes/controller.js'
import { releases } from '../src/themes/registry.js'

// Explicit test-only port. It proves frontend semantics, not API integration.
const second = { theme_id: 'test-layout', theme_version: 1, name: '仅测试', namespace: 'hz-theme-test-layout-v1' }
const registry = [...releases, second]
const pref = (id = 'default', revision = 0) => ({ theme_id: id, theme_version: 1, revision })
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b }); return { promise, resolve, reject } }
const session = user_id => ({ user_id, access_token: `fake-${user_id}` })
function fixture(overrides = {}, cache = new Map()) {
  let cloud = pref(), calls = [], ids = 0
  const transport = {
    catalog: async () => registry.map(item => ({ ...item, status: 'active' })),
    preference: async () => ({ ...cloud }),
    apply: async command => { calls.push(structuredClone(command)); cloud = pref(command.target.theme_id, command.revision + 1); return { changed: true, preference: cloud } },
    ...overrides,
  }
  const controller = createThemeController({ registry, transport, storage: { get: key => cache.get(key), set: (key, value) => cache.set(key, value) }, operationId: () => `op-${++ids}` })
  controller.bindSession(session('a'))
  return { ...controller, calls, cache, setCloud: value => { cloud = value }, ready: async () => { await controller.refresh(); await controller.loadCatalog() } }
}
test('no production transport: static default, guest requires login, no writes or false empty history', async () => {
  const f = createThemeController({ storage: { get() {}, set() { assert.fail('unexpected write') } } })
  assert.equal(f.state.effective.theme_id, 'sea')
  assert.equal(releases.find(r => r.theme_id === 'default').name, '轻绿日常')
  assert.deepEqual(await f.apply(second), { loginRequired: true })
  f.bindSession(session('a'))
  assert.deepEqual(await f.apply(second), { unavailable: true })
  assert.equal(f.state.catalogStatus, 'unavailable')
  assert.equal('historyStatus' in f.state, false)
})
test('repeated current selection is no write; A→B→A yields only two commands; external business state untouched', async () => {
  const f = fixture(); await f.ready()
  const business = { draft: { title: '旧草稿', day: '2026-12-02' }, filter: '面试中', scroll: 180, data: ['old-record'] }
  const before = structuredClone(business)
  assert.deepEqual(await f.apply(registry[0]), { unchanged: true })
  assert.equal(f.calls.length, 0)
  await f.apply(second); await f.apply(registry[0])
  assert.deepEqual(f.calls.map(call => call.target.theme_id), ['test-layout', 'default'])
  assert.equal(f.state.cloud.revision, 2)
  assert.deepEqual(business, before)
})
test('submit disables duplicates, confirms with latest GET instead of stale operation result', async () => {
  const write = deferred(); const f = fixture({ apply: () => write.promise }); await f.ready()
  const pending = f.apply(second)
  assert.equal(f.state.busy, true)
  assert.deepEqual(await f.apply(second), { blocked: true })
  f.setCloud(pref('default', 2)) // another device changes after our operation
  write.resolve({ preference: pref('test-layout', 1) }); await pending
  assert.equal(f.state.effective.theme_id, 'default')
  assert.equal(f.state.cloud.revision, 2)
})
test('timeout may have committed: preserve exact operation ID and body until confirmation', async () => {
  const commands = []; let attempt = 0
  const f = fixture({ apply: async command => { commands.push(structuredClone(command)); if (++attempt === 1) throw new Error('timeout') } }); await f.ready()
  await f.apply(second)
  assert.match(f.state.error, /结果待确认/)
  assert.equal(f.state.pending.operationId, 'op-1')
  assert.equal(f.state.effective.theme_id, 'default')
  f.setCloud(pref('test-layout', 1)); await f.retryPending()
  assert.deepEqual(commands[0], commands[1])
  assert.equal(f.state.pending, null)
  assert.equal(f.state.effective.theme_id, 'test-layout')
})
test('offline definite pre-send failure retains theme; conflict reads latest and never auto-overwrites', async () => {
  const f = fixture({ apply: async () => { throw Object.assign(new Error('离线'), { definitive: true }) } }); await f.ready()
  await f.apply(second)
  assert.equal(f.state.pending, null); assert.equal(f.state.cloud.revision, 0)
  const g = fixture({ apply: async () => { throw { code: 'THEME_REVISION_CONFLICT' } } }); await g.ready()
  g.setCloud(pref('test-layout', 4)); await g.apply(second)
  assert.match(g.state.error, /其他设备/); assert.equal(g.state.cloud.revision, 4)
})
test('slow A read and write after switching to B cannot change B or write A cache', async () => {
  const read = deferred(); let block = false
  const f = fixture({ preference: () => block ? read.promise : Promise.resolve(pref()) }); await f.ready()
  block = true; const pending = f.refresh()
  f.bindSession(session('b')); read.resolve(pref('test-layout', 7)); await pending
  assert.equal(f.state.userId, 'b'); assert.equal(f.state.cloud, null)
  assert.equal(f.cache.get('gap_theme_confirmed_v1:a').revision, 0)
  const write = deferred(); const g = fixture({ apply: () => write.promise }); await g.ready()
  const applying = g.apply(second); g.bindSession(null); g.bindSession(session('b')); write.resolve({}); await applying
  assert.equal(g.state.userId, 'b'); assert.equal(g.state.pending, null); assert.equal(g.state.cloud, null)
})
test('same-account logout/login invalidates requests; latest request generation wins', async () => {
  const reads = [deferred(), deferred()]; let i = 0
  const f = fixture({ preference: () => reads[i++].promise })
  const first = f.refresh(), last = f.refresh()
  reads[1].resolve(pref('test-layout', 3)); await last
  reads[0].resolve(pref('default', 1)); await first
  assert.equal(f.state.cloud.revision, 3)
  const slow = deferred(), g = fixture({ preference: () => slow.promise })
  const request = g.refresh(); g.bindSession(null); g.bindSession(session('a')); slow.resolve(pref('test-layout', 6)); await request
  assert.equal(g.state.cloud, null)
})
test('stable user cache isolation, corrupt and unknown caches safe fallback without cloud write', async () => {
  const f = fixture(); await f.ready(); await f.apply(second)
  f.bindSession(null); assert.equal(f.state.effective.theme_id, 'sea')
  f.bindSession(session('b')); assert.equal(f.state.effective.theme_id, 'sea')
  f.bindSession(session('a')); assert.equal(f.state.effective.theme_id, 'test-layout')
  f.cache.set('gap_theme_confirmed_v1:b', pref('future-theme', 9)); f.bindSession(session('b'))
  assert.equal(f.state.cloud.theme_id, 'future-theme'); assert.equal(f.state.effective.theme_id, 'sea')
  assert.match(f.state.notice, /暂不支持/); assert.equal(f.calls.length, 1)
  f.resourceFailure(); assert.equal(f.state.cloud.theme_id, 'future-theme')
  f.bindSession(null); f.cache.set('gap_theme_confirmed_v1:b', { revision: 'bad' }); f.bindSession(session('b'))
  assert.equal(f.state.cloud, null)
})
test('theme controller exposes no switching history', () => {
  const f = fixture()
  assert.equal('loadHistory' in f, false)
  assert.equal('history' in f.state, false)
})

test('expired original operation reads latest before another explicit application; malformed preference keeps confirmed theme', async () => {
  const f = fixture({ apply: async () => { throw { operationExpired: true } } }); await f.ready()
  f.setCloud(pref('test-layout', 4)); await f.apply(second)
  assert.equal(f.state.pending, null)
  assert.equal(f.state.cloud.revision, 4)
  assert.match(f.state.error, /期限/)
  const g = fixture(); await g.ready(); g.setCloud({ theme_id: 'future', theme_version: -1, revision: 20 }); await g.refresh()
  assert.equal(g.state.effective.theme_id, 'default')
  assert.equal(g.state.cloud.revision, 0)
  assert.match(g.state.error, /数据无效/)
})

test('retired release remains cloud preference while device falls back without a write', async () => {
  const f = fixture(); await f.ready()
  f.setCloud({ ...pref('test-layout', 6), needsRepair: true, available: false }); await f.refresh()
  assert.equal(f.state.cloud.theme_id, 'test-layout')
  assert.equal(f.state.effective.theme_id, 'sea')
  assert.match(f.state.notice, /不可用/)
  assert.equal(f.calls.length, 0)
})
