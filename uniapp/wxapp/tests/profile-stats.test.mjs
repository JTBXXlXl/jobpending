import test from 'node:test'
import assert from 'node:assert/strict'
import { loadProfileStats } from '../src/lib/profile-stats.js'

test('我的统计读取全部云端分页，并包含终态投递和未来待跟进', async () => {
  const queries = []
  const stats = await loadProfileStats({
    cards: async query => {
      queries.push(query)
      return queries.length === 1
        ? { items: [{ id: 'a', status: 'pending_application' }, { id: 'b', status: 'applied' }], next_cursor: 'next+page' }
        : { items: [{ id: 'b', status: 'applied' }, { id: 'c', status: 'rejected', applied_on: '2026-12-01' }, { id: 'd', status: 'hired' }], next_cursor: null }
    },
    actions: async due => {
      assert.equal(due, 'all')
      return [{ id: 'x', status: 'pending', due_on: '2099-01-01' }, { id: 'y', status: 'completed' }]
    },
  })
  assert.deepEqual(queries, ['?limit=100', '?limit=100&cursor=next%2Bpage'])
  assert.deepEqual(stats, { total: 4, applied: 3, pending: 1 })
})

test('空数据库返回零；接口失败不能返回假零', async () => {
  assert.deepEqual(await loadProfileStats({ cards: async () => ({ items: [] }), actions: async () => [] }), { total: 0, applied: 0, pending: 0 })
  await assert.rejects(loadProfileStats({ cards: async () => { throw new Error('offline') } }), /offline/)
  await assert.rejects(loadProfileStats({ cards: async () => ({ items: [], next_cursor: 'same' }) }), /分页未完成/)
})

test('切换账号或退出后丢弃响应，停止旧账号后续请求', async () => {
  let current = true
  assert.equal(await loadProfileStats({ cards: async () => {
    current = false
    return { items: [{ id: 'old' }], next_cursor: 'next' }
  }, actions: async () => { throw new Error('must not request') } }, () => current), null)
})
