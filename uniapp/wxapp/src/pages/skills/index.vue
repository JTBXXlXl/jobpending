<script setup>
import { themeClass, moonActive } from '../../themes/runtime.js'
// #ifdef MP-WEIXIN
// 在页面显式注册，确保编译器生成两个分享能力声明。
import { onLoad as onShareEntryLoad, onShow as onShareMenuShow, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { appMessageShare, timelineShare } from '../../lib/app-share.js'
import { showAppShareMenu, openTimelineEntry } from '../../platform.js'
onShareEntryLoad(openTimelineEntry)
onShareMenuShow(showAppShareMenu)
onShareAppMessage(appMessageShare)
onShareTimeline(timelineShare)
// #endif

import { computed, reactive, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { makeId } from '../../platform.js'
import { readSkillGoals, writeSkillGoals } from '../../store.js'
import { hasSession } from '../../lib/request.js'
import { lifeApi, describeLifeError } from '../../lib/life-api.js'
import { requireCloudOrLocal, settleCloudOperation, mergeById } from '../../lib/life-sync.js'
import { createPagedList, loadMorePaged, createBottomLoadGate, resetPagedList } from '../../lib/paged-list.js'
import {
  buildListFilterKey,
  persistPagedListCache,
  restorePagedListFromCache,
} from '../../lib/list-cloud-cache.js'
import Icon from '../../components/Icon.vue'
import LocalSaveSwitch from '../../components/LocalSaveSwitch.vue'
import SaveStateHint from '../../components/SaveStateHint.vue'

const localRecords = ref([])
const cloudPage = reactive(createPagedList({ limit: lifeApi.pageLimit }))
const query = ref('')
const error = ref('')
const readError = ref('')
const mode = ref('')
const draft = ref({})
const saveLocal = ref(false)
const busy = ref(false)
const deleting = ref(false)
const pendingOperationId = ref('')
const saveKind = ref('idle')
/** @type {import('vue').Ref<Record<string, { id: string, operationId: string, snapshot: Record<string, unknown> }>>} */
const pendingDeletes = ref({})

function isDeleting(item) {
  return Boolean(item?.id && pendingDeletes.value[item.id])
}

function markPendingDelete(item, operationId = '') {
  if (!item?.id) return
  pendingDeletes.value = {
    ...pendingDeletes.value,
    [item.id]: {
      id: item.id,
      operationId: operationId || '',
      snapshot: { ...item },
    },
  }
}

function clearPendingDelete(id) {
  if (!id || !pendingDeletes.value[id]) return
  const next = { ...pendingDeletes.value }
  delete next[id]
  pendingDeletes.value = next
}

async function finishDeleteSuccess(id) {
  clearPendingDelete(id)
  await refreshSkillList()
}

function cloudHasSkill(id) {
  return cloudPage.items.some(record => record.id === id)
}

async function pollUntilSettled(operationId, { attempts = 8, delayMs = 300 } = {}) {
  if (!operationId) return null
  for (let i = 0; i < attempts; i += 1) {
    const op = await lifeApi.operation(operationId)
    if (op?.status === 'completed' || op?.status === 'failed') return op
    await new Promise(resolve => setTimeout(resolve, delayMs))
  }
  return { status: 'processing', id: operationId }
}

async function watchPendingDelete(id) {
  const entry = pendingDeletes.value[id]
  if (!entry?.operationId) return
  try {
    const settled = await settleCloudOperation(
      { id: entry.operationId, status: 'processing', httpStatus: 202 },
      { poll: (operationId) => pollUntilSettled(operationId) },
    )
    if (settled.status === 'failed') {
      clearPendingDelete(id)
      error.value = settled.message || '删除失败，请稍后重试'
      await refreshSkillList()
      return
    }
    await refreshSkillList()
    if (settled.status === 'completed' || !cloudHasSkill(id)) {
      await finishDeleteSuccess(id)
    }
  } catch (problem) {
    error.value = describeLifeError(problem)
  }
}

function clearPendingOperation() {
  pendingOperationId.value = ''
  saveKind.value = 'idle'
}

async function checkPendingOperation() {
  if (!pendingOperationId.value || busy.value) return
  busy.value = true
  try {
    const op = await lifeApi.operation(pendingOperationId.value)
    if (op?.status === 'completed') {
      clearPendingOperation()
      error.value = ''
      await refreshSkillList()
      close()
      uni.showToast({ title: '操作已确认', icon: 'success' })
      return
    }
    if (op?.status === 'failed') {
      saveKind.value = 'processing'
      error.value = op.message || '操作失败，请保留原操作 ID 后重试'
      return
    }
    saveKind.value = 'processing'
    error.value = '原操作仍在确认中，请稍后按原操作 ID 重试'
  } catch (problem) {
    error.value = describeLifeError(problem)
  } finally {
    busy.value = false
  }
}

const records = computed(() => mergeById(cloudPage.items, localRecords.value.map(item => ({ ...item, source: 'local' }))))
const visible = computed(() => {
  const needle = query.value.trim().toLowerCase()
  const rows = records.value.filter(item => `${item.title || ''} ${item.weekly || ''} ${item.outcome || ''}`.toLowerCase().includes(needle))
  const byId = new Map(rows.map(item => [item.id, item]))
  for (const pending of Object.values(pendingDeletes.value)) {
    if (!byId.has(pending.id) && pending.snapshot) {
      byId.set(pending.id, { ...pending.snapshot, source: pending.snapshot.source || 'cloud' })
    }
  }
  return [...byId.values()]
})

function mapSkill(item) {
  return {
    id: item.id,
    title: item.title || '',
    weekly: item.weekly || '',
    target: Number(item.target) || 1,
    progress: Number(item.progress) || 0,
    outcome: item.outcome || '',
    version: item.version,
    source: 'cloud',
  }
}

function progressPercent(item) {
  const target = Number(item.target) || 1
  const progress = Number(item.progress) || 0
  return Math.min(100, Math.round((progress / target) * 100))
}

function skillsFilterKey() {
  return buildListFilterKey({ q: '' })
}

async function loadCloud({ append = false } = {}) {
  if (!hasSession()) {
    cloudPage.items = []
    cloudPage.nextCursor = null
    cloudPage.exhausted = true
    return
  }
  try {
    await loadMorePaged(cloudPage, (cursor, limit) => lifeApi.listSkillGoals({ cursor, limit }), {
      append,
      mapItem: mapSkill,
    })
    persistPagedListCache(cloudPage, 'skills', skillsFilterKey())
    bottomGate.reset()
  } catch (problem) {
    error.value = describeLifeError(problem)
  }
}

async function refreshSkillList() {
  while (cloudPage.loading) {
    await new Promise(resolve => setTimeout(resolve, 40))
  }
  resetPagedList(cloudPage)
  await loadCloud({ append: false })
}

const bottomGate = createBottomLoadGate(() => {
  if (!cloudPage.exhausted && !cloudPage.loading) loadCloud({ append: true })
})

onShow(async () => {
  const result = readSkillGoals()
  localRecords.value = result.records
  readError.value = result.error
  error.value = result.error
  if (!restorePagedListFromCache(cloudPage, 'skills', skillsFilterKey())) {
    resetPagedList(cloudPage)
    await loadCloud({ append: false })
  }
  bottomGate.reset()
  for (const pending of Object.values(pendingDeletes.value)) {
    if (pending.operationId) watchPendingDelete(pending.id)
  }
})

function open(item, nextMode = 'edit') {
  if (item && isDeleting(item)) return
  draft.value = item ? { ...item } : { id: '', title: '', weekly: '', target: 4, progress: 0, outcome: '' }
  saveLocal.value = item?.source === 'local'
  error.value = ''
  deleting.value = false
  mode.value = nextMode
}
function close() {
  mode.value = ''
  deleting.value = false
  error.value = readError.value
}
function persistLocal(next) {
  if (readError.value) { error.value = '学习目标未能读取，暂不能修改，以免覆盖原记录。'; return false }
  const problem = writeSkillGoals(next)
  error.value = problem
  if (problem) return false
  localRecords.value = next
  return true
}
async function save() {
  if (busy.value) return
  const target = Number(draft.value.target)
  const progress = Number(draft.value.progress)
  const title = draft.value.title?.trim()
  const weekly = draft.value.weekly?.trim()
  if (!title || !weekly || !Number.isInteger(target) || target < 1) {
    error.value = '请填写学习目标、本周任务，并设置至少 1 次计划次数。'
    return
  }
  const gate = requireCloudOrLocal({ saveLocal: saveLocal.value })
  if (!gate.ok) { error.value = gate.message; return }

  const body = {
    title,
    weekly,
    target,
    outcome: draft.value.outcome?.trim() || '',
  }

  if (gate.mode === 'local' || draft.value.source === 'local') {
    const item = {
      ...draft.value,
      title,
      weekly,
      target,
      progress: Number.isInteger(progress) && progress >= 0 ? progress : 0,
      outcome: body.outcome,
      source: 'local',
    }
    if (!item.id) item.id = makeId()
    const next = draft.value.id
      ? localRecords.value.map(record => record.id === item.id ? item : record)
      : [item, ...localRecords.value]
    if (persistLocal(next)) {
      await refreshSkillList()
      draft.value = item
      mode.value = 'detail'
      uni.showToast({ title: '目标已保存', icon: 'success' })
    }
    return
  }

  busy.value = true
  error.value = ''
  try {
    let saved
    if (draft.value.source === 'cloud' && draft.value.id) {
      saved = await lifeApi.updateSkillGoal(draft.value.id, draft.value.version, body)
    } else {
      saved = await lifeApi.createSkillGoal(body)
    }
    await refreshSkillList()
    draft.value = mapSkill(saved)
    mode.value = 'detail'
    uni.showToast({ title: '目标已保存', icon: 'success' })
  } catch (problem) {
    error.value = describeLifeError(problem)
  } finally {
    busy.value = false
  }
}

async function complete(item) {
  if (busy.value || isDeleting(item) || Number(item.progress) >= Number(item.target)) return
  if (item.source !== 'cloud') {
    const next = localRecords.value.map(record => record.id === item.id
      ? { ...record, progress: Number(record.progress) + 1 }
      : record)
    if (persistLocal(next)) uni.showToast({ title: '已记录一次', icon: 'success' })
    return
  }
  busy.value = true
  error.value = ''
  try {
    await lifeApi.completeSkillGoal(item.id, item.version)
    await refreshSkillList()
    uni.showToast({ title: '已记录一次', icon: 'success' })
  } catch (problem) {
    error.value = describeLifeError(problem)
  } finally {
    busy.value = false
  }
}

function remove() {
  if (isDeleting(draft.value)) return
  deleting.value = true
  mode.value = 'delete'
}

async function confirmRemove() {
  if (busy.value) return
  const item = { ...draft.value }
  // Close dialog first; pending state moves onto the list card.
  deleting.value = false
  mode.value = ''
  error.value = ''

  if (item.source !== 'cloud') {
    persistLocal(localRecords.value.filter(row => row.id !== item.id))
    return
  }

  markPendingDelete(item)
  busy.value = true
  try {
    // Soft-delete is applied before the 202 response. UI success follows the list,
    // not the slower independent-event confirmation.
    const result = await lifeApi.deleteSkillGoal(item.id, item.version)
    const operationId = result?.id || result?.operation_id || ''
    await refreshSkillList()
    if (!cloudHasSkill(item.id)) {
      clearPendingDelete(item.id)
      return
    }
    markPendingDelete(item, operationId)
    if (operationId) watchPendingDelete(item.id)
  } catch (problem) {
    clearPendingDelete(item.id)
    await refreshSkillList()
    error.value = describeLifeError(problem)
  } finally {
    busy.value = false
  }
}
</script>

<template src="../../themes/shared/pages/skills.html"></template>

<style scoped src="../../themes/default/v1/pages/skills.css"></style>
<style scoped src="../../themes/moon/v1/pages/skills.css"></style>
<style scoped src="../../themes/sunny/v1/pages/skills.css"></style>
<style scoped src="../../themes/sea/v1/pages/skills.css"></style>
