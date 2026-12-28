import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Keep the real request/auth helpers; replace build-time configuration and
// platform bindings so Node can exercise uni callbacks without a Vite runtime.
let source = readFileSync(new URL('../src/lib/request.js', import.meta.url), 'utf8')
source = source.replace("import { resolveApiBaseUrl } from './api-base.js'", "const resolveApiBaseUrl = () => 'https://example.invalid/v1'")
source = source.replace("import { isMiniProgram } from '../platform.js'", 'const isMiniProgram = true')
source = source.replace("import { clearAllDrafts } from './save-state.js'", "const clearAllDrafts = () => { throw new Error('drafts unexpectedly cleared') }")
source = source.replace(/from '(\.\/[^']+)'/g, (_, path) => `from '${new URL(`../src/lib/${path.slice(2)}`, import.meta.url).href}'`)
const api = await import(`data:text/javascript,${encodeURIComponent(source)}`)

test('real request layer renews legacy sessions and preserves write payload and Operation-Id', async () => {
  let saved = { access_token: 'expired', user_id: 'alice' }
  let logins = 0
  const writes = []
  globalThis.uni = {
    getStorageSync: () => saved,
    removeStorageSync: () => { saved = null },
    setStorageSync: (_, value) => { saved = value },
    login: options => { logins++; queueMicrotask(() => options.success({ code: 'wx-code' })) },
    request(options) {
      queueMicrotask(() => {
        if (options.url.endsWith('/auth/wechat')) {
          assert.deepEqual(options.data, { code: 'wx-code' })
          options.success({ statusCode: 200, data: { access_token: 'fresh', expires_at: '2026-12-16T00:00:00Z', profile: { id: 'alice' } } })
        } else if (options.url.endsWith('/me')) {
          options.success({ statusCode: 200, data: { id: 'alice' } })
        } else {
          writes.push(options)
          options.success({ statusCode: options.header.Authorization === 'Bearer fresh' ? 200 : 401, data: {} })
        }
      })
    },
  }
  try {
    const body = { title: '测试计划' }
    const result = await Promise.all([1, 2].map(i => api.request({ method: 'POST', path: '/plans', headers: { 'Operation-Id': `op-${i}` }, body })))
    assert.deepEqual(result.map(r => r.status), [200, 200])
    assert.equal(logins, 1)
    assert.equal(saved.provider, 'wechat')
    assert.equal(saved.expires_at, '2026-12-16T00:00:00Z')
    for (const id of ['op-1', 'op-2']) {
      const attempts = writes.filter(w => w.header['Operation-Id'] === id)
      assert.deepEqual(attempts.map(w => w.header.Authorization), ['Bearer expired', 'Bearer fresh'])
      assert.ok(attempts.every(w => w.data === body))
    }
  } finally { delete globalThis.uni }
})

test('logout during renewal cannot resurrect the old login', async () => {
  let saved = { access_token: 'expired', user_id: 'alice' }
  globalThis.uni = {
    getStorageSync: () => saved,
    removeStorageSync: () => { saved = null },
    setStorageSync: () => assert.fail('old login restored'),
    request(options) {
      saved = null
      options.success({ statusCode: 200, data: { id: 'alice' } })
    },
  }
  try {
    await assert.rejects(api.establishSession('fresh', { expectedSession: saved }), /登录状态已改变/)
    assert.equal(saved, null)
  } finally { delete globalThis.uni }
})
