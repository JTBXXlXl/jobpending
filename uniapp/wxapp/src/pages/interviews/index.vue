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
import { today } from '../../domain.js'
import { makeId, isMiniProgram } from '../../platform.js'
import { readInterviewReviews, writeInterviewReviews, readLifeTools, writeLifeTools } from '../../store.js'
import { hasSession, createOperationId } from '../../lib/request.js'
import { reminderApi, askAndRegisterReminder, reminderErrorText, reminderSessionKey } from '../../lib/reminder-api.js'
import {
  lifeApi,
  describeLifeError,
  isFeatureDisabled,
  isUnknownFilterError,
  lifeCapabilities,
  planFromCloud,
} from '../../lib/life-api.js'
import { requireCloudOrLocal, settleCloudOperation, mergeById } from '../../lib/life-sync.js'
import { createPagedList, loadMorePaged, createBottomLoadGate, resetPagedList } from '../../lib/paged-list.js'
import {
  buildListFilterKey,
  persistPagedListCache,
  restorePagedListFromCache,
} from '../../lib/list-cloud-cache.js'
import Icon from '../../components/Icon.vue'
import LocalSaveSwitch from '../../components/LocalSaveSwitch.vue'
import FeatureDisabledBanner from '../../components/FeatureDisabledBanner.vue'
import DatePickerField from '../../components/DatePickerField.vue'

const localRecords = ref([])
const cloudPage = reactive(createPagedList({ limit: lifeApi.pageLimit }))
const plans = ref([])
const query = ref('')
const error = ref('')
const readError = ref('')
const editing = ref(false)
const detail = ref(null)
const closeFocused = ref(false)
const editorFocused = ref(false)
const draft = ref({})
const saveLocal = ref(false)
const busy = ref(false)
const featureDisabled = ref(false)
const deleting = ref(false)
const deleteLinkedPlan = ref(false)
const deleteTarget = ref(null)
/** @type {import('vue').Ref<Record<string, { id: string, operationId: string, snapshot: Record<string, unknown> }>>} */
const pendingDeletes = ref({})
const reminderState = ref(null)
const pendingPlanReminder = ref(null)
const reminderNotice = ref('')
const pendingLocalPlanLink = ref(null)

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

async function refreshListAfterDelete() {
  while (cloudPage.loading) {
    await new Promise(resolve => setTimeout(resolve, 40))
  }
  resetPagedList(cloudPage)
  await loadCloud({ append: false })
  await loadLinkedPlans()
}

async function finishDeleteSuccess(id) {
  clearPendingDelete(id)
  await refreshListAfterDelete()
}

function cloudHasReview(id) {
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
      await refreshListAfterDelete()
      return
    }
    await refreshListAfterDelete()
    if (settled.status === 'completed' || !cloudHasReview(id)) {
      await finishDeleteSuccess(id)
    }
  } catch (problem) {
    error.value = describeLifeError(problem)
  }
}

const records = computed(() => mergeById(cloudPage.items, localRecords.value.map(item => ({ ...item, source: 'local' }))))
const visible = computed(() => {
  const needle = query.value.trim().toLowerCase()
  const rows = records.value.filter(item => {
    if (!needle) return true
    if (lifeCapabilities.interviewSearch === true && item.source === 'cloud') return true
    return `${item.company} ${item.role} ${item.improve}`.toLowerCase().includes(needle)
  })
  const byId = new Map(rows.map(item => [item.id, item]))
  for (const pending of Object.values(pendingDeletes.value)) {
    if (!byId.has(pending.id) && pending.snapshot) {
      byId.set(pending.id, { ...pending.snapshot, source: pending.snapshot.source || 'cloud' })
    }
  }
  return [...byId.values()].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
})
const plannedInterviewIds = computed(() => new Set([
  ...plans.value.map(plan => plan.interviewId || plan.interview_review_id),
  ...localRecords.value.filter(item => item.linkedPlanId).map(item => item.id),
].filter(Boolean)))

function mapReview(item) {
  return {
    id: item.id,
    date: item.day || item.date || '',
    day: item.day || item.date || '',
    company: item.company || '',
    role: item.role || '',
    questions: item.questions || '',
    answer: item.answer || '',
    improve: item.improve || '',
    version: item.version,
    source: 'cloud',
  }
}

function interviewsFilterKey() {
  return buildListFilterKey({ q: query.value.trim() })
}

async function loadCloud({ append = false } = {}) {
  if (!hasSession()) {
    cloudPage.items = []
    cloudPage.nextCursor = null
    cloudPage.exhausted = true
    return
  }
  const needle = query.value.trim()
  const tryServerSearch = Boolean(needle) && lifeCapabilities.interviewSearch !== false
  const fetchPage = (cursor, limit, q) => lifeApi.listInterviewReviews({ cursor, limit, q })
  try {
    await loadMorePaged(cloudPage, (cursor, limit) => fetchPage(cursor, limit, tryServerSearch ? needle : undefined), {
      append,
      mapItem: mapReview,
    })
    if (tryServerSearch) lifeCapabilities.interviewSearch = true
    persistPagedListCache(cloudPage, 'interviews', interviewsFilterKey())
    bottomGate.reset()
  } catch (problem) {
    if (tryServerSearch && isUnknownFilterError(problem)) {
      lifeCapabilities.interviewSearch = false
      resetPagedList(cloudPage)
      try {
        await loadMorePaged(cloudPage, (cursor, limit) => fetchPage(cursor, limit), {
          append: false,
          mapItem: mapReview,
        })
        persistPagedListCache(cloudPage, 'interviews', interviewsFilterKey())
      } catch (retryProblem) {
        error.value = describeLifeError(retryProblem)
      }
      return
    }
    error.value = describeLifeError(problem)
  }
}

async function loadLinkedPlans() {
  const life = readLifeTools()
  const localLinked = life.plans.filter(plan => plan.interviewId || plan.interview_review_id)
  if (!hasSession()) {
    plans.value = localLinked
    return
  }
  try {
    // Prefer all recent cloud plans so links are not limited to Shanghai "today".
    const page = await lifeApi.listLifePlans({ limit: 50 })
    const cloudLinked = (page?.items || [])
      .filter(item => item.interview_review_id)
      .map(item => ({
        ...planFromCloud(item),
        interviewId: item.interview_review_id,
      }))
    const byInterview = new Map()
    for (const plan of [...cloudLinked, ...localLinked]) {
      const key = plan.interviewId || plan.interview_review_id
      if (key && !byInterview.has(key)) byInterview.set(key, plan)
    }
    plans.value = [...byInterview.values()]
  } catch {
    plans.value = localLinked
  }
}

const bottomGate = createBottomLoadGate(() => {
  if (!cloudPage.exhausted && !cloudPage.loading) loadCloud({ append: true })
})

let searchTimer = null
watch(query, () => {
  if (lifeCapabilities.interviewSearch === false) return
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    if (!hasSession()) return
    resetPagedList(cloudPage)
    loadCloud({ append: false })
  }, 320)
})

onShow(async () => {
  if (pendingPlanReminder.value?.sessionKey !== reminderSessionKey()) pendingPlanReminder.value = null
  if (pendingLocalPlanLink.value?.sessionKey !== reminderSessionKey()) pendingLocalPlanLink.value = null
  reminderState.value = null
  if (hasSession()) reminderApi.get().then(state => { reminderState.value = state }).catch(() => {})
  const result = readInterviewReviews()
  localRecords.value = result.records
  readError.value = result.error
  error.value = result.error
  const life = readLifeTools()
  if (life.error) error.value = life.error
  await loadLinkedPlans()
  if (!restorePagedListFromCache(cloudPage, 'interviews', interviewsFilterKey())) {
    resetPagedList(cloudPage)
    await loadCloud({ append: false })
  }
  bottomGate.reset()
  for (const pending of Object.values(pendingDeletes.value)) {
    if (pending.operationId) watchPendingDelete(pending.id)
  }
})

function isInPlan(item) { return Boolean(item?.id && plannedInterviewIds.value.has(item.id)) }
function open(item) {
  detail.value = null
  draft.value = item
    ? { ...item, answer: item.answer || item.wentWell || '', improve: item.improve || item.next || '' }
    : { id: '', date: today(), company: '', role: '', questions: '', answer: '', wentWell: '', improve: '', next: '' }
  saveLocal.value = item?.source === 'local'
  featureDisabled.value = false
  error.value = ''
  editing.value = true
  editorFocused.value = true
}
function showDetail(item) {
  if (isDeleting(item)) return
  detail.value = item
  closeFocused.value = true
}
function closeDetail() { detail.value = null; closeFocused.value = false }
function close() { editing.value = false; editorFocused.value = false; error.value = readError.value || '' }
function persistLocal(next) {
  if (readError.value) { error.value = '复盘记录未能读取，暂不能保存，以免覆盖原记录。'; return false }
  const problem = writeInterviewReviews(next)
  error.value = problem
  if (problem) return false
  localRecords.value = next
  return true
}
async function save() {
  if (busy.value) return
  const next = {
    ...draft.value,
    company: draft.value.company?.trim(),
    role: draft.value.role?.trim(),
    questions: draft.value.questions?.trim(),
    answer: draft.value.answer?.trim(),
    improve: draft.value.improve?.trim(),
  }
  if (!next.company || !next.role || !/^\d{4}-\d{2}-\d{2}$/.test(next.date) || !next.questions) {
    error.value = '请填写面试公司、岗位、日期和遇到的问题。'
    return
  }
  const gate = requireCloudOrLocal({ saveLocal: saveLocal.value })
  if (!gate.ok) { error.value = gate.message; return }

  if (gate.mode === 'local' || next.source === 'local') {
    if (!next.id) next.id = makeId()
    next.source = 'local'
    const nextRecords = draft.value.id
      ? localRecords.value.map(item => item.id === next.id ? next : item)
      : [next, ...localRecords.value]
    if (persistLocal(nextRecords)) close()
    return
  }

  busy.value = true
  error.value = ''
  featureDisabled.value = false
  const body = {
    day: next.date,
    company: next.company,
    role: next.role,
    questions: next.questions,
    answer: next.answer || '',
    improve: next.improve || '',
  }
  try {
    let saved
    if (next.source === 'cloud' && next.id) {
      saved = await lifeApi.updateInterviewReview(next.id, next.version, body)
    } else {
      saved = await lifeApi.createInterviewReview(body)
    }
    await loadCloud({ append: false })
    close()
    uni.showToast({ title: '复盘已保存', icon: 'success' })
    draft.value = mapReview(saved)
  } catch (problem) {
    if (isFeatureDisabled(problem)) {
      featureDisabled.value = true
      error.value = describeLifeError(problem)
    } else {
      error.value = describeLifeError(problem)
    }
  } finally {
    busy.value = false
  }
}
function remove(item = draft.value) {
  deleteTarget.value = item
  deleteLinkedPlan.value = false
  deleting.value = true
}
function cancelDelete() {
  deleting.value = false
  deleteTarget.value = null
}
async function confirmRemove() {
  if (busy.value || !deleteTarget.value) return
  const item = { ...deleteTarget.value }
  const deleteLinked = Boolean(deleteLinkedPlan.value)
  // Close dialogs first; pending state moves onto the list card.
  editing.value = false
  closeDetail()
  cancelDelete()
  error.value = ''

  if (item.source !== 'cloud') {
    if (readError.value) { error.value = '复盘记录未能读取，暂不能删除。'; return }
    const nextRecords = localRecords.value.filter(record => record.id !== item.id)
    persistLocal(nextRecords)
    return
  }

  markPendingDelete(item)
  busy.value = true
  try {
    // Soft-delete is applied before the 202 response. UI success follows the list,
    // not the slower independent-event confirmation (that was ~12s in the simulator).
    const result = await lifeApi.deleteInterviewReview(item.id, item.version, {
      delete_linked_life_plan: deleteLinked,
    })
    const operationId = result?.id || result?.operation_id || ''
    await refreshListAfterDelete()
    if (!cloudHasReview(item.id)) {
      clearPendingDelete(item.id)
      return
    }
    markPendingDelete(item, operationId)
    if (operationId) watchPendingDelete(item.id)
  } catch (problem) {
    clearPendingDelete(item.id)
    if (problem?.code === 'VERSION_CONFLICT') {
      await loadCloud({ append: false })
      const refreshed = cloudPage.items.find(record => record.id === item.id)
      if (refreshed?.version) {
        if (detail.value?.id === item.id) detail.value = { ...detail.value, version: refreshed.version }
        if (draft.value?.id === item.id) draft.value = { ...draft.value, version: refreshed.version }
      }
    } else {
      await loadCloud({ append: false })
    }
    error.value = describeLifeError(problem)
  } finally {
    busy.value = false
  }
}
function togglePlan(item) {
  if (isInPlan(item)) removeFromPlan(item)
  else addToPlan(item)
}
async function retryPlanReminderBinding() {
  const pending = pendingPlanReminder.value
  if (!pending?.planId || busy.value) return
  if (!hasSession() || pending.sessionKey !== reminderSessionKey()) { pendingPlanReminder.value = null; return }
  busy.value = true
  try {
    if (!pending.subscriptionId && pending.registration) {
      const registered = await askAndRegisterReminder('daily', pending.registration.templateId, pending.registration)
      pending.subscriptionId = registered.subscriptionId
      pending.registration = null
    }
    await reminderApi.bind(pending.subscriptionId, pending.planId, pending.bindOperationId)
    pendingPlanReminder.value = null
    reminderNotice.value = '学习计划已订阅每日提醒'
  } catch (problem) {
    if (problem.code === 'DAILY_WINDOW_PASSED') pendingPlanReminder.value = null
    reminderNotice.value = reminderErrorText(problem)
  } finally { busy.value = false }
}
function rememberLocalCloudPlan(item, plan) {
  const next = localRecords.value.map(record => record.id === item.id
    ? { ...record, linkedPlanId: plan.id, linkedPlanVersion: plan.version, linkedPlanDay: plan.day || plan.date || today() }
    : record)
  if (!persistLocal(next)) return false
  if (detail.value?.id === item.id) detail.value = next.find(record => record.id === item.id)
  return true
}
async function retryLocalPlanLink() {
  const pending = pendingLocalPlanLink.value
  if (!pending || busy.value) return
  if (pending.sessionKey !== reminderSessionKey()) { pendingLocalPlanLink.value = null; return }
  const item = localRecords.value.find(record => record.id === pending.reviewId)
  if (!item) { pendingLocalPlanLink.value = null; return }
  if (rememberLocalCloudPlan(item, pending.plan)) {
    pendingLocalPlanLink.value = null
    reminderNotice.value = '学习计划已加入云端'
  }
}
async function addToPlan(item) {
  if (busy.value) return
  const title = (item.improve || item.next || '').trim().slice(0, 80)
  if (!title) { error.value = '请先写下次想改进的事，再加入学习计划。'; return }
  if (!hasSession()) {
    uni.showModal({ title: '请先登录', content: '登录后可将学习计划保存到云端，并申请微信提醒。', confirmText: '去登录', success: result => { if (result.confirm) uni.navigateTo({ url: '/pages/login/index' }) } })
    return
  }
  if (pendingLocalPlanLink.value) { await retryLocalPlanLink(); return }
  if (pendingPlanReminder.value?.planId && pendingPlanReminder.value.reviewId !== item.id) {
    error.value = '请先重试绑定上一条学习计划提醒。'
    return
  }
  busy.value = true
  error.value = ''
  reminderNotice.value = ''
  try {
    let pending = pendingPlanReminder.value?.reviewId === item.id ? pendingPlanReminder.value : null
    if (isMiniProgram && !pending) {
      try {
        const result = await askAndRegisterReminder('daily', reminderState.value?.template_id)
        if (result.accepted) pending = { reviewId: item.id, subscriptionId: result.subscriptionId, linkOperationId: createOperationId(), bindOperationId: createOperationId(), sessionKey: reminderSessionKey() }
        else reminderNotice.value = '未订阅提醒，学习计划仍会保存'
      } catch (problem) {
        if (problem.reminderPending) pending = { reviewId: item.id, registration: problem.reminderPending, linkOperationId: createOperationId(), bindOperationId: createOperationId(), sessionKey: reminderSessionKey() }
        reminderNotice.value = reminderErrorText(problem)
      }
      if (pending) pendingPlanReminder.value = pending
    }
    // Linking a cloud review creates a life plan without changing the review's If-Match version.
    const plan = pending?.planId
      ? { id: pending.planId, version: pending.planVersion, day: today() }
      : item.source === 'cloud'
        ? await lifeApi.addInterviewToLifePlan(item.id, item.version, { day: today() }, pending?.linkOperationId)
        : await lifeApi.createLifePlan({ day: today(), title, category: '学习', done: false, time: null }, pending?.linkOperationId)
    if (pending) { pending.planId = plan.id; pending.planVersion = plan.version }
    if (item.source === 'cloud') await loadLinkedPlans()
    else if (!rememberLocalCloudPlan(item, plan)) {
      pendingLocalPlanLink.value = { reviewId: item.id, plan, sessionKey: reminderSessionKey() }
      error.value = '学习计划已存云端，本机关联保存失败，请点重试关联。'
    }
    if (pending) {
      if (pending.subscriptionId && plan.id) {
        try {
          await reminderApi.bind(pending.subscriptionId, plan.id, pending.bindOperationId)
          pendingPlanReminder.value = null
          reminderNotice.value = '学习计划已加入，已订阅每日提醒'
        } catch (problem) {
          if (problem.code === 'DAILY_WINDOW_PASSED') pendingPlanReminder.value = null
          reminderNotice.value = reminderErrorText(problem)
        }
      } else reminderNotice.value = '学习计划已加入，提醒登记待重试'
    }
    if (!pendingLocalPlanLink.value) uni.showToast({ title: reminderNotice.value || '已加入学习计划', icon: reminderNotice.value ? 'none' : 'success' })
  } catch (problem) { error.value = describeLifeError(problem) }
  finally { busy.value = false }
}
async function removeFromPlan(item) {
  if (item.source === 'local' && item.linkedPlanId) {
    if (busy.value) return
    busy.value = true
    error.value = ''
    try {
      await lifeApi.deleteLifePlan(item.linkedPlanId, item.linkedPlanVersion)
      const next = localRecords.value.map(record => record.id === item.id
        ? { ...record, linkedPlanId: '', linkedPlanVersion: '', linkedPlanDay: '' }
        : record)
      if (persistLocal(next)) {
        if (detail.value?.id === item.id) detail.value = next.find(record => record.id === item.id)
        if (pendingPlanReminder.value?.planId === item.linkedPlanId) pendingPlanReminder.value = null
        uni.showToast({ title: '已取消计划', icon: 'success' })
      }
    } catch (problem) { error.value = describeLifeError(problem) }
    finally { busy.value = false }
    return
  }
  if (item.source === 'cloud') {
    if (busy.value) return
    // If-Match must be the interview-review version, not the linked plan version.
    const version = item.version
    if (!version) {
      error.value = '缺少复盘版本，请刷新后再解除关联。'
      return
    }
    if (lifeCapabilities.interviewUnlink === false) {
      plans.value = plans.value.filter(plan => (plan.interviewId || plan.interview_review_id) !== item.id)
      uni.showToast({ title: '已取消本页标记（云端解绑暂不可用）', icon: 'none' })
      return
    }
    busy.value = true
    error.value = ''
    try {
      const cleared = await lifeApi.removeInterviewLifePlan(item.id, version)
      lifeCapabilities.interviewUnlink = true
      if (cleared?.version) item.version = cleared.version
      await loadLinkedPlans()
      if (pendingPlanReminder.value?.reviewId === item.id) pendingPlanReminder.value = null
      uni.showToast({ title: '已解除关联', icon: 'success' })
    } catch (problem) {
      // CLOUD-10: 404 means no association left — clear page mark, do not disable the API.
      if (problem?.status === 404 || problem?.code === 'RESOURCE_NOT_FOUND') {
        await loadLinkedPlans()
        uni.showToast({ title: '已解除关联', icon: 'success' })
      } else {
        error.value = describeLifeError(problem)
      }
    } finally {
      busy.value = false
    }
    return
  }
  const saved = readLifeTools()
  if (saved.error) { error.value = '计划记录未能读取，暂不能取消，以免覆盖原记录。'; return }
  const nextPlans = saved.plans.filter(plan => plan.interviewId !== item.id)
  const problem = writeLifeTools({ plans: nextPlans, habits: saved.habits })
  error.value = problem
  if (!problem) {
    plans.value = nextPlans
    uni.showToast({ title: '已取消计划', icon: 'success' })
  }
}
</script>

<template src="../../themes/shared/pages/interviews.html"></template>

<style scoped src="../../themes/default/v1/pages/interviews.css"></style>
<style scoped src="../../themes/moon/v1/pages/interviews.css"></style>
<style scoped src="../../themes/sunny/v1/pages/interviews.css"></style>
<style scoped src="../../themes/sea/v1/pages/interviews.css"></style>
