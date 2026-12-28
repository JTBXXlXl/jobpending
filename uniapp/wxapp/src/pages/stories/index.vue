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

import { computed, reactive, ref, watch } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { makeId } from '../../platform.js'
import { readCareerStories, writeCareerStories } from '../../store.js'
import { hasSession } from '../../lib/request.js'
import { lifeApi, describeLifeError, isUnknownFilterError, lifeCapabilities } from '../../lib/life-api.js'
import { requireCloudOrLocal, settleCloudOperation, mergeById } from '../../lib/life-sync.js'
import { createPagedList, loadMorePaged, createBottomLoadGate, resetPagedList } from '../../lib/paged-list.js'
import {
  buildListFilterKey,
  persistPagedListCache,
  restorePagedListFromCache,
} from '../../lib/list-cloud-cache.js'
import Icon from '../../components/Icon.vue'
import LocalSaveSwitch from '../../components/LocalSaveSwitch.vue'

const categories = ['全部', '项目经历', '岗位经历', '专业技能']
const categoryOptions = categories.slice(1)
const localRecords = ref([])
const cloudPage = reactive(createPagedList({ limit: lifeApi.pageLimit }))
const category = ref('全部')
const query = ref('')
const mode = ref('list')
const draft = ref({})
const error = ref('')
const readError = ref('')
const deleting = ref(false)
const categoryOpen = ref(false)
const saveLocal = ref(false)
const busy = ref(false)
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
  await refreshStoryList()
}

function cloudHasStory(id) {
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
      await refreshStoryList()
      return
    }
    await refreshStoryList()
    if (settled.status === 'completed' || !cloudHasStory(id)) {
      await finishDeleteSuccess(id)
    }
  } catch (problem) {
    error.value = describeLifeError(problem)
  }
}

const records = computed(() => mergeById(cloudPage.items, localRecords.value.map(item => ({ ...item, source: 'local' }))))
const visible = computed(() => {
  const needle = query.value.trim().toLowerCase()
  const categoryFilter = category.value
  const serverFilters = lifeCapabilities.storySearch === true
  const rows = records.value.filter(item => {
    if (!serverFilters && categoryFilter !== '全部' && item.category !== categoryFilter) return false
    if (!serverFilters && needle) {
      return [item.title, item.situation, item.task, item.action, item.result].join(' ').toLowerCase().includes(needle)
    }
    if (serverFilters && categoryFilter !== '全部' && item.source !== 'cloud' && item.category !== categoryFilter) return false
    if (serverFilters && needle && item.source !== 'cloud') {
      return [item.title, item.situation, item.task, item.action, item.result].join(' ').toLowerCase().includes(needle)
    }
    return true
  })
  const byId = new Map(rows.map(item => [item.id, item]))
  for (const pending of Object.values(pendingDeletes.value)) {
    if (!byId.has(pending.id) && pending.snapshot) {
      byId.set(pending.id, { ...pending.snapshot, source: pending.snapshot.source || 'cloud' })
    }
  }
  return [...byId.values()]
})

function mapStory(item) {
  return {
    id: item.id,
    title: item.title || '',
    category: item.category || '项目经历',
    situation: item.situation || '',
    task: item.task || '',
    action: item.action || '',
    result: item.result || '',
    version: item.version,
    source: 'cloud',
  }
}

function storiesFilterKey() {
  return buildListFilterKey({
    q: query.value.trim(),
    category: category.value === '全部' ? '' : category.value,
  })
}

async function loadCloud({ append = false } = {}) {
  if (!hasSession()) {
    cloudPage.items = []
    cloudPage.nextCursor = null
    cloudPage.exhausted = true
    return
  }
  const needle = query.value.trim()
  const categoryValue = category.value === '全部' ? undefined : category.value
  const tryServer = lifeCapabilities.storySearch !== false && Boolean(needle || categoryValue)
  const fetchPage = (cursor, limit, filters = {}) => lifeApi.listCareerStories({ cursor, limit, ...filters })
  try {
    await loadMorePaged(
      cloudPage,
      (cursor, limit) => fetchPage(cursor, limit, tryServer ? { q: needle || undefined, category: categoryValue } : {}),
      { append, mapItem: mapStory },
    )
    if (tryServer) lifeCapabilities.storySearch = true
    persistPagedListCache(cloudPage, 'stories', storiesFilterKey())
    bottomGate.reset()
  } catch (problem) {
    if (tryServer && isUnknownFilterError(problem)) {
      lifeCapabilities.storySearch = false
      resetPagedList(cloudPage)
      try {
        await loadMorePaged(cloudPage, (cursor, limit) => fetchPage(cursor, limit), {
          append: false,
          mapItem: mapStory,
        })
        persistPagedListCache(cloudPage, 'stories', storiesFilterKey())
      } catch (retryProblem) {
        error.value = describeLifeError(retryProblem)
      }
      return
    }
    error.value = describeLifeError(problem)
  }
}

const bottomGate = createBottomLoadGate(() => {
  if (!cloudPage.exhausted && !cloudPage.loading) loadCloud({ append: true })
})

let searchTimer = null
function reloadCloudForFilters() {
  if (lifeCapabilities.storySearch === false) return
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    if (!hasSession()) return
    resetPagedList(cloudPage)
    loadCloud({ append: false })
  }, 320)
}
watch(query, reloadCloudForFilters)
watch(category, () => {
  if (lifeCapabilities.storySearch === false) return
  if (!hasSession()) return
  resetPagedList(cloudPage)
  loadCloud({ append: false })
})

async function refreshStoryList() {
  while (cloudPage.loading) {
    await new Promise(resolve => setTimeout(resolve, 40))
  }
  resetPagedList(cloudPage)
  await loadCloud({ append: false })
}

onShow(async () => {
  const saved = readCareerStories()
  localRecords.value = saved.records
  readError.value = saved.error
  error.value = saved.error
  if (!restorePagedListFromCache(cloudPage, 'stories', storiesFilterKey())) {
    resetPagedList(cloudPage)
    await loadCloud({ append: false })
  }
  bottomGate.reset()
  for (const pending of Object.values(pendingDeletes.value)) {
    if (pending.operationId) watchPendingDelete(pending.id)
  }
})

function edit(item) {
  if (isDeleting(item)) return
  draft.value = item ? { ...item } : { id: '', title: '', category: '项目经历', situation: '', task: '', action: '', result: '' }
  saveLocal.value = item?.source === 'local'
  error.value = ''
  categoryOpen.value = false
  mode.value = 'edit'
}
function detail(item) {
  if (isDeleting(item)) return
  draft.value = { ...item }
  error.value = ''
  categoryOpen.value = false
  mode.value = 'detail'
}
function back() { mode.value = 'list'; deleting.value = false; categoryOpen.value = false; error.value = readError.value }
function selectCategory(option) {
  draft.value.category = option
  categoryOpen.value = false
}
function persistLocal(next) {
  if (readError.value) { error.value = '原有经历未能读取，暂不能修改，以免覆盖记录。'; return false }
  const problem = writeCareerStories(next)
  error.value = problem
  if (problem) return false
  localRecords.value = next
  return true
}
async function save() {
  if (busy.value) return
  const item = Object.fromEntries(Object.entries(draft.value).map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value]))
  if (!item.title || !item.action || !categoryOptions.includes(item.category)) {
    error.value = '请填写标题和“我做了什么”，并选择分类。'
    return
  }
  const gate = requireCloudOrLocal({ saveLocal: saveLocal.value })
  if (!gate.ok) { error.value = gate.message; return }

  const body = {
    title: item.title,
    category: item.category,
    situation: item.situation || '',
    task: item.task || '',
    action: item.action,
    result: item.result || '',
  }

  if (gate.mode === 'local' || item.source === 'local') {
    if (!item.id) item.id = makeId()
    item.source = 'local'
    const next = draft.value.id
      ? localRecords.value.map(record => record.id === item.id ? { ...record, ...item } : record)
      : [item, ...localRecords.value]
    if (persistLocal(next)) {
      await refreshStoryList()
      draft.value = item
      mode.value = 'detail'
      uni.showToast({ title: '经历已保存', icon: 'success' })
    }
    return
  }

  busy.value = true
  error.value = ''
  try {
    let saved
    if (item.source === 'cloud' && item.id) {
      saved = await lifeApi.updateCareerStory(item.id, item.version, body)
    } else {
      saved = await lifeApi.createCareerStory(body)
    }
    await refreshStoryList()
    draft.value = mapStory(saved)
    mode.value = 'detail'
    uni.showToast({ title: '经历已保存', icon: 'success' })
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
  mode.value = 'list'
  categoryOpen.value = false
  error.value = ''

  if (item.source !== 'cloud') {
    persistLocal(localRecords.value.filter(row => row.id !== item.id))
    return
  }

  markPendingDelete(item)
  busy.value = true
  try {
    // Soft-delete is applied before the 202 response. UI success follows the list,
    // not the slower independent-event confirmation (that was ~12s in the simulator).
    const result = await lifeApi.deleteCareerStory(item.id, item.version)
    const operationId = result?.id || result?.operation_id || ''
    await refreshStoryList()
    if (!cloudHasStory(item.id)) {
      clearPendingDelete(item.id)
      return
    }
    markPendingDelete(item, operationId)
    if (operationId) watchPendingDelete(item.id)
  } catch (problem) {
    clearPendingDelete(item.id)
    await refreshStoryList()
    error.value = describeLifeError(problem)
  } finally {
    busy.value = false
  }
}
function copy(item) {
  const text = [item.title, `分类：${item.category}`, `S 背景：${item.situation || '未填写'}`, `T 任务：${item.task || '未填写'}`, `A 行动：${item.action}`, `R 结果：${item.result || '未填写'}`].join('\n')
  uni.setClipboardData({ data: text, fail() { error.value = '复制失败，请稍后再试。' } })
}
</script>

<template src="../../themes/shared/pages/stories.html"></template>

<style scoped src="../../themes/default/v1/pages/stories.css"></style>
<style scoped src="../../themes/moon/v1/pages/stories.css"></style>
<style scoped src="../../themes/sunny/v1/pages/stories.css"></style>
<style scoped src="../../themes/sea/v1/pages/stories.css"></style>
