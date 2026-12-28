import test from 'node:test'
import assert from 'node:assert/strict'
import { createSessionRecovery } from '../src/lib/session-recovery.js'

function setup(overrides = {}) {
  let session = { access_token: 'expired', user_id: 'alice' }
  let renewals = 0
  const run = createSessionRecovery({
    getSession: () => session,
    canRenew: () => true,
    renew: async () => { renewals++; session = { ...session, access_token: 'fresh' } },
    ...overrides,
  })
  return { run, set: value => { session = value }, count: () => renewals }
}

test('expired session: parallel page reads share one renewal and retry successfully', async () => {
  const app = setup()
  const calls = []
  const send = async token => { calls.push(token); return { status: token === 'fresh' ? 200 : 401 } }
  const results = await Promise.all([app.run(send), app.run(send), app.run(send)])
  assert.deepEqual(results.map(r => r.status), [200, 200, 200])
  assert.equal(app.count(), 1)
  assert.equal(calls.filter(t => t === 'fresh').length, 3)
})

test('a late rejection uses the already renewed session', async () => {
  const app = setup()
  let release
  const late = app.run(token => token === 'fresh' ? { status: 200 } : new Promise(resolve => { release = resolve }))
  await app.run(async token => ({ status: token === 'fresh' ? 200 : 401 }))
  release({ status: 401 })
  assert.equal((await late).status, 200)
  assert.equal(app.count(), 1)
})

test('persistent rejection retries only once', async () => {
  const app = setup()
  let calls = 0
  await assert.rejects(app.run(async () => { calls++; return { status: 401 } }), /重新登录/)
  assert.equal(calls, 2)
  assert.equal(app.count(), 1)
})

test('network failures and server errors never replay a write', async () => {
  const app = setup()
  await assert.rejects(app.run(async () => { throw new Error('offline') }), /offline/)
  assert.equal((await app.run(async () => ({ status: 500 }))).status, 500)
  assert.equal(app.count(), 0)
})

test('renewal failure is readable and a later attempt can recover', async () => {
  let failures = 1
  const app = setup({ renew: async () => { if (failures--) throw new Error('offline'); app.set({ access_token: 'fresh', user_id: 'alice' }) } })
  const send = async token => ({ status: token === 'fresh' ? 200 : 401 })
  await assert.rejects(app.run(send), /登录状态恢复失败/)
  assert.equal((await app.run(send)).status, 200)
})

test('logout or account switch while a request is pending prevents replay', async () => {
  for (const next of [null, { access_token: 'bob-token', user_id: 'bob' }]) {
    const app = setup()
    let calls = 0
    await assert.rejects(app.run(async () => { calls++; app.set(next); return { status: 401 } }), /登录状态已改变/)
    assert.equal(calls, 1)
    assert.equal(app.count(), 0)
  }
})

test('manual sessions and visitors do not invoke WeChat login', async () => {
  const app = setup({ canRenew: () => false })
  await assert.rejects(app.run(async () => ({ status: 401 })), /登录已过期/)
  app.set(null)
  await assert.rejects(app.run(async () => assert.fail('visitor request sent')), /请先登录/)
  assert.equal(app.count(), 0)
})
