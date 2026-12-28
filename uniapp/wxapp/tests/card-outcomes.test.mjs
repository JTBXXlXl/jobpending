import test from 'node:test'
import assert from 'node:assert/strict'
import { STATUS_OPTIONS, statusLabel } from '../src/lib/status-labels.js'
import { isTerminalStatus } from '../src/lib/action-form.js'

test('outcome choices replace closed, with readable legacy values', () => {
  for (const [code, label] of [['hired','已入职'],['rejected','未通过'],['withdrawn','主动放弃'],['position_closed','岗位关闭']]) {
    assert.equal(statusLabel(code), label)
    assert.equal(isTerminalStatus(code), true)
  }
  assert.equal(STATUS_OPTIONS.some(([code]) => code === 'closed'), false)
  assert.equal(statusLabel('closed'), '历史结束（原因未填写）')
  assert.equal(isTerminalStatus('closed'), true)
  assert.equal(isTerminalStatus('offer'), false)
})
