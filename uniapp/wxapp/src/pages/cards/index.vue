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

import { computed, ref } from 'vue'
import { onLoad, onShow, onHide } from '@dcloudio/uni-app'
import { request, m3, createOperationId, hasSession, getSession } from '../../lib/request.js'
import {
  FILTER_HANDOFF_KEY,
  CARDS_PAGE_SIZE,
  buildCardsQuery,
  dedupeCardsById,
  describeCardsListError,
  emptyFilters,
  validateCardsDateFilter,
} from '../../lib/cards-filter.js'
import { createBottomLoadGate } from '../../lib/paged-list.js'
import {
  buildListFilterKey,
  readListCloudCache,
  writeListCloudCache,
} from '../../lib/list-cloud-cache.js'
import { formatDisplayDateTime } from '../../lib/datetime-display.js'
import { STATUS_OPTIONS, statusClassIndex, statusLabel } from '../../lib/status-labels.js'
import Icon from '../../components/Icon.vue'
import OptionSelect from '../../components/OptionSelect.vue'
import DateRangePicker from '../../components/DateRangePicker.vue'
import CardCreateDialog from '../../components/CardCreateDialog.vue'
import CardEditDialog from '../../components/CardEditDialog.vue'
import CardDetailDialog from '../../components/CardDetailDialog.vue'

const cards = ref([])
const preview = ref(null)
const operation = ref(null)
const error = ref('')
const busy = ref(false)
const loggedIn = ref(false)
const deleteOperationId = ref('')
const search = ref('')
const status = ref('')
const dateType = ref('')
const from = ref('')
const to = ref('')
const cursor = ref(null)
const filterLabel = ref('')
const loadingMore = ref(false)
const listLoading = ref(false)

function cardsFilterKey() {
  return buildListFilterKey({
    search: search.value.trim(),
    status: status.value,
    dateType: dateType.value,
    from: from.value,
    to: to.value,
  })
}

function persistCardsCache() {
  writeListCloudCache('cards', {
    items: cards.value,
    nextCursor: cursor.value,
    exhausted: !cursor.value,
    filterKey: cardsFilterKey(),
  })
}

function restoreCardsCache() {
  const cache = readListCloudCache('cards')
  if (!cache.filterKey || cache.filterKey !== cardsFilterKey() || !cache.items.length) return false
  cards.value = dedupeCardsById(cache.items)
  cursor.value = cache.nextCursor || null
  return true
}
const dateFilterOpen = ref(false)
const draftDateType = ref('')
const draftFrom = ref('')
const draftTo = ref('')
const dateFilterActive = computed(() => Boolean(dateType.value || from.value || to.value))
const createDialogOpen = ref(false)
const detailCardId = ref('')
const detailSummary = ref(null)
const editCardId = ref('')
const detailDialog = ref(null)
let createOnShow = false
let pendingDetailId = ''
let pendingEdit = false
const statusTabs = [['', '全部'], ...STATUS_OPTIONS]
const dateTypes = [['', '不限日期'], ['discovered_on', '发现日期'], ['applied_on', '投递日期'], ['latest_progress_on', '最近进展']]
const categoryCounts = ref(null)
let countsGeneration = 0
async function refreshCategoryCounts(filters) {
  const generation = ++countsGeneration
  const identity = getSession()?.user_id || getSession()?.access_token
  categoryCounts.value = null
  const counts = Object.fromEntries(statusTabs.map(([code]) => [code, 0]))
  const seen = new Set()
  const cursors = new Set()
  let nextCursor = ''
  try {
    do {
      const query = buildCardsQuery({ ...filters, status: '' }, nextCursor, 100)
      const response = await request({ method: 'GET', path: `/cards?${query}` })
      if (generation !== countsGeneration || identity !== (getSession()?.user_id || getSession()?.access_token)) return
      if (response.status >= 400) throw new Error('分类数量暂不可用')
      for (const item of response.data?.items || []) {
        if (seen.has(item.id)) continue
        seen.add(item.id)
        counts[''] += 1
        if (Object.hasOwn(counts, item.status)) counts[item.status] += 1
      }
      nextCursor = response.data?.next_cursor || ''
      if (nextCursor && cursors.has(nextCursor)) throw new Error('分页未完成')
      cursors.add(nextCursor)
    } while (nextCursor)
    categoryCounts.value = counts
  } catch { /* Unknown counts remain a dash rather than a misleading zero. */ }
}

function message(problem) { error.value = describeCardsListError(problem) }

function currentFilters() {
  return {
    search: search.value,
    status: status.value,
    dateType: dateType.value,
    from: from.value,
    to: to.value,
    label: filterLabel.value,
  }
}

function applyFilters(next) {
  search.value = next.search || ''
  status.value = next.status || ''
  dateType.value = next.dateType || ''
  from.value = next.from || ''
  to.value = next.to || ''
  filterLabel.value = next.label || ''
}

function consumeHandoff() {
  try {
    const handoff = uni.getStorageSync(FILTER_HANDOFF_KEY)
    if (handoff && typeof handoff === 'object') {
      applyFilters({ ...emptyFilters(), ...handoff })
      uni.removeStorageSync(FILTER_HANDOFF_KEY)
      return true
    }
  } catch { /* ignore */ }
  return false
}

async function load(more = false) {
  error.value = ''
  loggedIn.value = hasSession()
  if (!loggedIn.value) {
    cards.value = []
    categoryCounts.value = null
    ++countsGeneration
    cursor.value = null
    error.value = '请先登录'
    return
  }
  if (more) {
    if (!cursor.value || loadingMore.value || listLoading.value) return
    loadingMore.value = true
  } else if (listLoading.value) {
    return
  } else {
    listLoading.value = true
  }
  try {
    const filters = currentFilters()
    const filterProblem = validateCardsDateFilter(filters)
    if (filterProblem) {
      error.value = filterProblem
      if (!more) {
        cards.value = []
        cursor.value = null
      }
      return
    }
    if (!more) void refreshCategoryCounts(filters)
    const query = buildCardsQuery(filters, more ? cursor.value : '', CARDS_PAGE_SIZE)
    const response = await request({ method: 'GET', path: `/cards${query ? '?' + query : ''}` })
    if (response.status >= 400) throw Object.assign(new Error(response.data?.message || '加载失败'), { data: response.data })
    const nextItems = response.data?.items || []
    cards.value = more ? dedupeCardsById([...cards.value, ...nextItems]) : dedupeCardsById(nextItems)
    cursor.value = response.data?.next_cursor || null
    persistCardsCache()
    bottomGate.reset()
  } catch (problem) {
    message(problem)
  } finally {
    loadingMore.value = false
    listLoading.value = false
  }
}

const bottomGate = createBottomLoadGate(() => {
  if (cursor.value && !loadingMore.value) load(true)
})

function clearFilters() {
  applyFilters(emptyFilters())
  load()
}

function openDateFilter() {
  draftDateType.value = dateType.value
  draftFrom.value = from.value
  draftTo.value = to.value
  dateFilterOpen.value = true
}

function closeDateFilter() {
  dateFilterOpen.value = false
}

function applyDateFilter() {
  const next = {
    dateType: draftDateType.value,
    from: draftFrom.value,
    to: draftTo.value,
  }
  // Choosing「不限日期」clears the range so we never send from/to alone.
  if (!next.dateType) {
    next.from = ''
    next.to = ''
    draftFrom.value = ''
    draftTo.value = ''
  }
  const problem = validateCardsDateFilter(next)
  if (problem) {
    error.value = problem
    uni.showToast({ title: problem, icon: 'none', duration: 2800 })
    return
  }
  dateType.value = next.dateType
  from.value = next.from
  to.value = next.to
  error.value = ''
  dateFilterOpen.value = false
  load()
}

function clearDateFilterDraft() {
  draftDateType.value = ''
  draftFrom.value = ''
  draftTo.value = ''
}

function setStatus(code, { toggle = true } = {}) {
  if (toggle && status.value === code) status.value = ''
  else status.value = code
  filterLabel.value = status.value ? statusLabel(status.value) : ''
  load()
}

function selectTab(code) {
  setStatus(code, { toggle: false })
}

function openCard(card) {
  detailSummary.value = card
  detailCardId.value = String(card.id)
}

function editCard(card) {
  editCardId.value = String(card.id)
}

function createCard() {
  if (!hasSession()) { uni.navigateTo({ url: '/pages/login/index' }); return }
  createDialogOpen.value = true
}

function cardCreated() {
  createDialogOpen.value = false
  applyFilters(emptyFilters())
  load()
  uni.showToast({ title: '记录已保存', icon: 'success' })
}

function closeDetail() {
  detailCardId.value = ''
  detailSummary.value = null
}

function closeEdit() {
  editCardId.value = ''
}

async function cardEdited() {
  editCardId.value = ''
  await load()
  if (detailCardId.value) detailDialog.value?.reload?.()
  uni.showToast({ title: '投递卡已更新', icon: 'success' })
}

function notifyDeleted(cardId = '') {
  const removedId = String(cardId || '')
  if (removedId) {
    cards.value = cards.value.filter(card => String(card.id) !== removedId)
  }
  detailCardId.value = ''
  detailSummary.value = null
  editCardId.value = ''
  preview.value = null
  operation.value = null
  deleteOperationId.value = ''
  load()
  uni.showToast({ title: '删除成功', icon: 'success' })
}

function cardDeleted(cardId = '') {
  notifyDeleted(cardId || detailCardId.value)
}

function openEditFromDetail(id) {
  editCardId.value = String(id)
}

function closeDeletePreview() {
  if (busy.value) return
  preview.value = null
}

async function inspect(card) {
  error.value = ''
  operation.value = null
  try {
    preview.value = await m3.previewDeletion(card.id)
    deleteOperationId.value = createOperationId()
  } catch (problem) {
    preview.value = null
    message(problem)
    uni.showToast({ title: problem?.message || '无法删除', icon: 'none' })
  }
}

async function remove() {
  if (!preview.value || busy.value) return
  const cardId = preview.value.card_id
  busy.value = true
  error.value = ''
  try {
    deleteOperationId.value ||= createOperationId()
    await m3.deleteCard(cardId, preview.value.card_version, deleteOperationId.value)
    // 服务端可能先返回 processing；确认删除后直接回列表，不再展示“删除确认中”弹窗
    notifyDeleted(cardId)
  } catch (problem) {
    if (problem?.code === 'VERSION_CONFLICT') { preview.value = null; deleteOperationId.value = '' }
    message(problem)
    uni.showToast({ title: problem?.message || '删除失败', icon: 'none' })
  } finally {
    busy.value = false
  }
}

function cardFollowup(card) {
  const action = card.current_action
  if (action?.content && action?.due_on) {
    return `${formatDisplayDateTime(action.due_on)} · ${action.content}`
  }
  return ''
}

onLoad(options => {
  createOnShow = options?.create === '1'
  pendingDetailId = options?.id || ''
  pendingEdit = options?.edit === '1'
})
onShow(() => {
  preview.value = null
  operation.value = null
  const hadHandoff = consumeHandoff()
  loggedIn.value = hasSession()
  if (!loggedIn.value) {
    cards.value = []
    categoryCounts.value = null
    ++countsGeneration
    cursor.value = null
    error.value = '请先登录'
  } else if (hadHandoff || !restoreCardsCache()) {
    cards.value = []
    cursor.value = null
    load()
  }
  bottomGate.reset()
  if (createOnShow) { createOnShow = false; createCard() }
  if (pendingDetailId) {
    if (pendingEdit) editCardId.value = String(pendingDetailId)
    else detailCardId.value = String(pendingDetailId)
    pendingDetailId = ''
    pendingEdit = false
  } else if (detailCardId.value) {
    detailDialog.value?.reload?.()
  }
})
onHide(() => { ++countsGeneration; categoryCounts.value = null;
  if (cards.value.length) persistCardsCache()
  preview.value = null
  operation.value = null
})
</script>

<template src="../../themes/shared/pages/cards.html"></template>

<style scoped src="../../themes/default/v1/pages/cards.css"></style>
<style scoped src="../../themes/moon/v1/pages/cards.css"></style>
<style scoped src="../../themes/sunny/v1/pages/cards.css"></style>
<style scoped src="../../themes/sea/v1/pages/cards.css"></style>
