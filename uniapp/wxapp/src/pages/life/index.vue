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

import { computed, nextTick, reactive, ref, watch } from 'vue'
import { onHide, onLoad, onShow } from '@dcloudio/uni-app'
import { today, nowTime, habitTemplates, habitIconOptions, normalizeHabitIcon, habitLogs, habitStreakDays, toggleHabitDate, validateHabit, validateHabitTitleUnique, moodOptionList, moodOption, defaultMoodNote, validateMoodJournal } from '../../domain.js'

// Capture function references once. Async regenerator + minify can shadow the domain
// module binding inside save handlers (local consts compressed to the same short name).
const checkHabitFields = validateHabit
const checkMoodEntry = validateMoodJournal
const toHabitIcon = normalizeHabitIcon
const streakDays = habitStreakDays
import { makeId, isMiniProgram } from '../../platform.js'
import { readLifeTools, writeLifeTools, readHabitCheckDrafts, writeHabitCheckDrafts, readTodayMood, writeTodayMood, readMoodJournal, writeMoodJournal, readMoodPrivacy, writeMoodPrivacy, readMoodCloudCache, writeMoodCloudCache } from '../../store.js'
import { hasSession, createOperationId } from '../../lib/request.js'
import { reminderApi, askAndRegisterReminder, reminderErrorText, reminderSessionKey } from '../../lib/reminder-api.js'
import { hasFutureReminderStart, reminderKindOnPlanSave } from '../../lib/reminder-rules.js'
import {
  lifeApi,
  describeLifeError,
  isFeatureDisabled,
  isHabitTitleConflict,
  isUnknownPlanFieldError,
  isProcessingResult,
  habitFromCloud,
  habitToCloudBody,
  moodFromCloud,
  moodWriteVersion,
  planFromCloud,
  planToCloudBody,
  planScheduleEchoed,
  lifeCapabilities,
} from '../../lib/life-api.js'
const mapHabitFromCloud = habitFromCloud
const toHabitCloudBody = habitToCloudBody
const mapMoodFromCloud = moodFromCloud
const toMoodWriteVersion = moodWriteVersion
import { requireCloudOrLocal, settleCloudOperation, mergeById, promptHabitSaveDestination } from '../../lib/life-sync.js'
import {
  buildLocalHabitDefaults,
  mergeHabitsPreferCloud,
  missingHabitTemplates,
  purgeLocalHabitShadows,
  shouldSeedLocalHabitDefaults,
} from '../../lib/life-habit-defaults.js'
import {
  absorbLocalHabitLogsIntoDrafts,
  applyHabitCheckDraft,
  clearSyncedHabitCheck,
  countPendingHabitChecks,
  effectiveHabitLogs,
  isLikelyOfflineHabitError,
  listHabitCheckSyncActions,
  normalizeHabitCheckDrafts,
  toggleHabitCheckDraft,
} from '../../lib/life-habit-sync.js'
import { createPagedList, loadMorePaged, createBottomLoadGate, resetPagedList } from '../../lib/paged-list.js'
import {
  MOOD_PAGE_SIZE,
  filterMoodPool,
  sliceMoodPage,
  previousMonthAnchor,
  pickOlderMoodDays,
  mergeMoodCloudCache,
} from '../../lib/mood-list.js'
import Icon from '../../components/Icon.vue'
import LocalSaveSwitch from '../../components/LocalSaveSwitch.vue'
import FeatureDisabledBanner from '../../components/FeatureDisabledBanner.vue'
import SaveStateHint from '../../components/SaveStateHint.vue'
import DatePickerField from '../../components/DatePickerField.vue'
import TimePickerSheet from '../../components/TimePickerSheet.vue'
import MoodCalendar from '../../components/MoodCalendar.vue'
import HabitCalendar from '../../components/HabitCalendar.vue'
import { collectPlanMarkedDates } from '../../lib/calendar-marks.js'

const mode = ref('plan')
const localPlans = ref([])
const calendarCloudPlans = ref([])
const calendarMarksError = ref('')
let calendarPlansGeneration = 0
let calendarPlansSession = ''
const localHabits = ref([])
const cloudHabits = ref([])
const habitCheckDrafts = ref({})
const cloudPlanPage = reactive(createPagedList({ limit: lifeApi.pageLimit }))
const error = ref('')
const storageReadError = ref('')
const planCategories = ['求职', '学习', '生活', '运动']
const planEditing = ref(false)
const planTimePicking = ref(false)
const planCategoryOpen = ref(false)
const planDraft = ref({ id: '', title: '', category: '生活', date: today(), time: '', important: false })
const planSaveLocal = ref(false)
const planReminderPending = ref(null)
const dailyReminderPending = ref(null)
const planReminderMessage = ref('')
const planReminderState = ref(null)
const editingPlanReminderState = ref(null)
const habitTitle = ref('')
const habitGoal = ref('')
const habitIcon = ref('ToolHeart')
const habitIconById = ref({})
const habitEditId = ref('')
const habitEditSource = ref('')
const habitEditVersion = ref(null)
const habitEditTemplateId = ref('')
const habitEditing = ref(false)
const habitSaveLocal = ref(false)

function loadHabitIconMap() {
  try {
    const value = uni.getStorageSync('gap-habit-icons-v1')
    habitIconById.value = value && typeof value === 'object' ? value : {}
  } catch {
    habitIconById.value = {}
  }
}

function rememberHabitIcon(id, icon) {
  if (!id) return
  const next = { ...habitIconById.value, [id]: toHabitIcon(icon) }
  habitIconById.value = next
  try { uni.setStorageSync('gap-habit-icons-v1', next) } catch { /* keep in-memory */ }
}
let habitReturnFocus = null
const selectedDate = ref(today())
const busy = ref(false)
const featureDisabled = ref(false)
const pendingOperationId = ref('')
const saveKind = ref('idle')
/** @type {import('vue').Ref<Record<string, { id: string, operationId: string, snapshot: Record<string, unknown> }>>} */
const pendingHabitDeletes = ref({})
const cloudMoodVersion = ref(null)
const cloudMoodByDay = ref({})

function isDeletingHabit(item) {
  return Boolean(item?.id && pendingHabitDeletes.value[item.id])
}

function markPendingHabitDelete(item, operationId = '') {
  if (!item?.id) return
  pendingHabitDeletes.value = {
    ...pendingHabitDeletes.value,
    [item.id]: {
      id: item.id,
      operationId: operationId || '',
      snapshot: { ...item },
    },
  }
}

function clearPendingHabitDelete(id) {
  if (!id || !pendingHabitDeletes.value[id]) return
  const next = { ...pendingHabitDeletes.value }
  delete next[id]
  pendingHabitDeletes.value = next
}

function cloudHasHabit(id) {
  return cloudHabits.value.some(item => item.id === id)
}

async function pollHabitDeleteUntilSettled(operationId, { attempts = 8, delayMs = 300 } = {}) {
  if (!operationId) return null
  for (let i = 0; i < attempts; i += 1) {
    const op = await lifeApi.operation(operationId)
    if (op?.status === 'completed' || op?.status === 'failed') return op
    await new Promise(resolve => setTimeout(resolve, delayMs))
  }
  return { status: 'processing', id: operationId }
}

async function watchPendingHabitDelete(id) {
  const entry = pendingHabitDeletes.value[id]
  if (!entry?.operationId) return
  try {
    const settled = await settleCloudOperation(
      { id: entry.operationId, status: 'processing', httpStatus: 202 },
      { poll: (operationId) => pollHabitDeleteUntilSettled(operationId) },
    )
    if (settled.status === 'failed') {
      clearPendingHabitDelete(id)
      error.value = settled.message || '删除失败，请稍后重试'
      await loadCloudHabits()
      return
    }
    await loadCloudHabits()
    if (settled.status === 'completed' || !cloudHasHabit(id)) {
      clearPendingHabitDelete(id)
      const nextDrafts = { ...normalizeHabitCheckDrafts(habitCheckDrafts.value) }
      delete nextDrafts[id]
      persistHabitCheckDrafts(nextDrafts)
    }
  } catch (problem) {
    error.value = describeLifeError(problem)
  }
}

function clearPendingOperation() {
  pendingOperationId.value = ''
  if (saveKind.value === 'processing' || saveKind.value === 'submitting') saveKind.value = 'idle'
}

async function checkPendingOperation() {
  if (!pendingOperationId.value || busy.value) return
  busy.value = true
  try {
    const op = await lifeApi.operation(pendingOperationId.value)
    if (op?.status === 'completed') {
      clearPendingOperation()
      await Promise.all([loadCloudHabits(), loadCloudPlans({ append: false })])
      if (habitEditing.value) closeHabit()
      uni.showToast({ title: '操作已确认', icon: 'success' })
      return
    }
    if (op?.status === 'failed') {
      error.value = op.message || '操作失败，请保留原操作 ID 后重试'
      saveKind.value = 'processing'
      return
    }
    error.value = '原操作仍在确认中，请稍后按原操作 ID 重试'
    saveKind.value = 'processing'
  } catch (problem) {
    error.value = describeLifeError(problem)
  } finally {
    busy.value = false
  }
}

const habits = computed(() => mergeHabitsPreferCloud(
  cloudHabits.value,
  localHabits.value.map(item => ({ ...item, source: item.source || 'local' })),
))
const localHabitShadowCount = computed(() => purgeLocalHabitShadows(
  cloudHabits.value,
  localHabits.value,
).removed.length)
const cloudHabitsLoadOk = ref(false)
let ensuringCloudHabitDefaults = false
const visibleHabits = computed(() => {
  const byId = new Map(habits.value.map(item => [item.id, item]))
  for (const pending of Object.values(pendingHabitDeletes.value)) {
    if (!byId.has(pending.id) && pending.snapshot) {
      byId.set(pending.id, { ...pending.snapshot, source: pending.snapshot.source || 'cloud' })
    }
  }
  return [...byId.values()]
})
const planListTitle = computed(() => `${Number(selectedDate.value.slice(5, 7))}月${Number(selectedDate.value.slice(8))}日今日事项`)
const monthLabel = computed(() => `${selectedDate.value.slice(0, 7).replace('-', '年')}月`)
const mood = ref('')
const moodRecords = ref([])
const moodQuery = ref('')
const moodPrivacy = ref(false)
const moodEditing = ref(false)
const moodDraft = ref({ id: '', date: today(), mood: 'good', note: '', credit: '' })
const moodSaveLocal = ref(false)
const moodReadError = ref('')
const moodCalendarOpen = ref(false)
const moodCalendarSelected = ref(today())
const moodReadOnly = computed(() => moodDraft.value.source === 'cloud' && !recentDates.value.includes(moodDraft.value.date))
const moodCalendarItems = ref([])
const moodCalendarLoading = ref(false)
const moodCalendarError = ref('')
const cloudMoodStreakDays = ref(0)
const moodVisibleCount = ref(MOOD_PAGE_SIZE)
const moodListLoading = ref(false)
const moodHistoryExhausted = ref(false)
const moodRecordedDays = ref([])
let moodCalendarRequest = 0
let moodCalendarRange = { period: 'month', anchor: today() }
const categoryFilter = ref('全部')
const moodOptions = moodOptionList
const pageTitle = computed(() => ({ plan: '每日生活计划', habit: '健康习惯打卡', mood: '心情记录本' })[mode.value])
const plans = computed(() => mergeById(
  cloudPlanPage.items,
  localPlans.value.filter(item => item.date === selectedDate.value).map(item => ({ ...item, source: item.source || 'local' })),
))
const planMarkedDates = computed(() => collectPlanMarkedDates({
  localPlans: localPlans.value,
  cloudPlans: calendarCloudPlans.value,
  selectedDayPlans: cloudPlanPage.items,
}))
const dailyPlans = computed(() => plans.value)
const visiblePlans = computed(() => dailyPlans.value.filter(item => categoryFilter.value === '全部' || item.category === categoryFilter.value))
const moodPool = computed(() => filterMoodPool(moodRecords.value, {
  anchor: moodCalendarSelected.value || today(),
  query: moodQuery.value,
  matchText: item => [item.date, moodOption(item.mood)?.label || '', item.note, item.credit].join(' '),
}))
const visibleMoods = computed(() => sliceMoodPage(moodPool.value, moodVisibleCount.value))
const moodCanLoadMore = computed(() => {
  if (moodPool.value.length > moodVisibleCount.value) return true
  return hasSession() && !moodHistoryExhausted.value
})

function rememberMoodRecordedDays(items = []) {
  const next = new Set(moodRecordedDays.value)
  for (const item of items) {
    const day = item?.day || item?.date
    if (day && /^\d{4}-\d{2}-\d{2}$/.test(day) && (item?.value || item?.mood)) next.add(day)
  }
  for (const [day, entry] of Object.entries(cloudMoodByDay.value || {})) {
    if (entry?.value || entry?.mood) next.add(day)
  }
  for (const item of moodRecords.value) {
    if (item?.date) next.add(item.date)
  }
  moodRecordedDays.value = [...next].sort((a, b) => b.localeCompare(a))
}

function persistCloudMoodCache(map = cloudMoodByDay.value) {
  writeMoodCloudCache(map)
}

function applyCloudMoodEntries(entries = []) {
  const merged = mergeMoodCloudCache(cloudMoodByDay.value, entries)
  cloudMoodByDay.value = merged
  rememberMoodRecordedDays(entries)
  persistCloudMoodCache(merged)
}
function moodForDay(day) {
  const cloud = cloudMoodByDay.value[day]?.value
  if (cloud) return cloud
  const record = moodRecords.value.find(item => item.date === day)
  if (record) return record.mood
  return day === today() ? mood.value : ''
}
const moodMarkers = computed(() => {
  const map = {}
  for (const item of moodRecords.value) {
    if (item?.date && item?.mood) map[item.date] = item.mood
  }
  for (const [day, entry] of Object.entries(cloudMoodByDay.value || {})) {
    if (entry?.value) map[day] = entry.value
  }
  for (const entry of moodCalendarItems.value) {
    if (entry?.day && entry?.value) map[entry.day] = entry.value
  }
  if (mood.value) map[today()] = map[today()] || mood.value
  return map
})
const moodStreakDays = computed(() => {
  if (hasSession()) return cloudMoodStreakDays.value
  return streakDays({ logs: moodRecords.value.filter(item => item?.mood).map(item => item.date) })
})
async function loadMoodCalendar({ period, anchor }) {
  moodCalendarRange = { period, anchor }
  if (!hasSession()) return
  const requestId = ++moodCalendarRequest
  moodCalendarItems.value = []
  moodCalendarLoading.value = true
  moodCalendarError.value = ''
  try {
    const result = await lifeApi.listMoodCalendar(period, anchor)
    if (requestId === moodCalendarRequest && moodCalendarOpen.value) {
      moodCalendarItems.value = Array.isArray(result?.items) ? result.items : []
      rememberMoodRecordedDays(moodCalendarItems.value)
    }
  } catch (problem) {
    if (requestId === moodCalendarRequest) moodCalendarError.value = describeLifeError(problem)
  } finally {
    if (requestId === moodCalendarRequest) moodCalendarLoading.value = false
  }
}
function toggleMoodCalendar() {
  moodCalendarOpen.value = !moodCalendarOpen.value
  if (moodCalendarOpen.value) {
    const anchor = moodCalendarSelected.value || today()
    loadMoodCalendar({ period: 'month', anchor })
  } else {
    moodCalendarRequest += 1
    moodCalendarItems.value = []
  }
}
/** Month calendar: close panel and jump the week strip to the chosen day. */
function selectMoodCalendarDay(day) {
  if (!day || day > today()) return
  moodCalendarSelected.value = day
  moodCalendarOpen.value = false
  moodCalendarRequest += 1
  moodCalendarItems.value = []
  resetMoodListPaging()
}
function goMoodToday() {
  moodCalendarSelected.value = today()
  moodCalendarOpen.value = false
  moodCalendarRequest += 1
  moodCalendarItems.value = []
  resetMoodListPaging()
}
/** Week strip / explicit record entry: open the mood editor for that day. */
async function openMoodForDay(day) {
  if (!day || day > today()) return
  moodCalendarSelected.value = day
  moodCalendarOpen.value = false
  const cloudMarker = cloudMoodByDay.value[day]?.value || moodCalendarItems.value.some(item => item.day === day && item.value)
  if (hasSession() && (cloudMarker || !recentDates.value.includes(day))) {
    try {
      const cloud = await lifeApi.getMood(day)
      if (cloud?.value) {
        const mapped = mapMoodFromCloud(cloud, day)
        openMood({
          id: mapped.id,
          date: day,
          mood: mapped.mood,
          note: mapped.note,
          credit: mapped.credit,
          version: mapped.version,
          created_at: mapped.created_at,
          source: 'cloud',
        })
        return
      }
    } catch (problem) {
      if (cloudMarker) {
        error.value = describeLifeError(problem)
        return
      }
    }
  }
  const existing = moodRecords.value.find(item => item.date === day)
  if (existing) {
    openMood(existing)
    return
  }
  openMood({
    id: '',
    date: day,
    mood: moodForDay(day) || 'good',
    note: '',
    credit: '',
    source: hasSession() && recentDates.value.includes(day) ? 'cloud' : 'local',
  })
}
function rebuildMoodRecords(localRecords = null) {
  const locals = Array.isArray(localRecords) ? localRecords : (readMoodJournal().records || [])
  const byDate = new Map()
  for (const item of locals) {
    byDate.set(item.date, { ...item, source: item.source || 'local' })
  }
  for (const [day, cloud] of Object.entries(cloudMoodByDay.value || {})) {
    if (!cloud?.value) continue
    byDate.set(day, {
      id: cloud.id || `cloud:${day}`,
      date: day,
      mood: cloud.value,
      note: cloud.note || '',
      credit: cloud.credit || '',
      version: cloud.version,
      source: 'cloud',
    })
  }
  moodRecords.value = [...byDate.values()].sort((a, b) => String(b.date).localeCompare(String(a.date)))
}
const weekDates = computed(() => {
  const current = new Date(`${selectedDate.value}T12:00:00`)
  const monday = new Date(current)
  monday.setDate(current.getDate() - (current.getDay() + 6) % 7)
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday)
    date.setDate(monday.getDate() + index)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  })
})
const recentDates = computed(() => Array.from({ length: 7 }, (_, index) => {
  const date = new Date(`${today()}T12:00:00`)
  date.setDate(date.getDate() - 6 + index)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}))
const moodPreviewDates = computed(() => {
  const anchor = moodCalendarSelected.value || today()
  const current = new Date(`${anchor}T12:00:00`)
  const monday = new Date(current)
  monday.setDate(current.getDate() - (current.getDay() + 6) % 7)
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday)
    date.setDate(monday.getDate() + index)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  })
})
const checkedToday = computed(() => habits.value.filter(item => habitCheckedDays(item).includes(today())).length)
const pendingHabitCheckCount = computed(() => countPendingHabitChecks(habitCheckDrafts.value))
const habitCalendarOpenId = ref('')
const habitHistoryDays = ref([])
const habitHistoryError = ref('')
const habitHistoryLoading = ref(false)
let habitHistoryRequest = 0
let habitHistoryRange = { period: 'week', anchor: today() }

function habitCheckedDays(item) {
  return effectiveHabitLogs(item, habitCheckDrafts.value)
}

function habitCalendarCheckedDays(item) {
  if (item?.source !== 'cloud') return habitLogs(item)
  return applyHabitCheckDraft(habitHistoryDays.value, habitCheckDrafts.value[item.id])
}

function persistHabitCheckDrafts(next) {
  const drafts = normalizeHabitCheckDrafts(next)
  const problem = writeHabitCheckDrafts(drafts)
  if (problem) {
    error.value = problem
    return false
  }
  habitCheckDrafts.value = drafts
  return true
}

function queueHabitCheckOffline(item, day, currentlyChecked) {
  if (!item?.id) return false
  const result = toggleHabitCheckDraft(habitCheckDrafts.value, item.id, day, currentlyChecked)
  if (!result.changed) return false
  if (!persistHabitCheckDrafts(result.drafts)) return false
  uni.showToast({ title: '已先记在本机，联网后同步', icon: 'none' })
  return true
}

function clearHabitCheckDraftDay(habitId, day) {
  let next = clearSyncedHabitCheck(habitCheckDrafts.value, habitId, day, 'check')
  next = clearSyncedHabitCheck(next, habitId, day, 'uncheck')
  return persistHabitCheckDrafts(next)
}

async function syncPendingHabitChecks() {
  if (!hasSession()) return
  let drafts = normalizeHabitCheckDrafts(habitCheckDrafts.value)
  if (!countPendingHabitChecks(drafts)) return
  if (!cloudHabits.value.length) await loadCloudHabits()
  const actions = listHabitCheckSyncActions(drafts, cloudHabits.value)
  for (const action of actions) {
    const habit = cloudHabits.value.find(row => row.id === action.habitId)
    if (!habit) continue
    try {
      if (action.type === 'check') await lifeApi.checkHabit(habit.id, action.day, habit.version)
      else await lifeApi.uncheckHabit(habit.id, action.day, habit.version)
      drafts = clearSyncedHabitCheck(drafts, action.habitId, action.day, action.type)
      persistHabitCheckDrafts(drafts)
      await loadCloudHabits()
    } catch (problem) {
      if (isFeatureDisabled(problem) || isLikelyOfflineHabitError(problem)) return
      error.value = describeLifeError(problem)
      await loadCloudHabits()
      return
    }
  }
}

async function absorbAndSyncHabitChecks() {
  if (!hasSession()) return
  const absorbed = absorbLocalHabitLogsIntoDrafts(cloudHabits.value, localHabits.value, habitCheckDrafts.value)
  const draftsChanged = JSON.stringify(absorbed.drafts) !== JSON.stringify(normalizeHabitCheckDrafts(habitCheckDrafts.value))
  const localChanged = absorbed.localHabits.length !== localHabits.value.length
    || absorbed.localHabits.some((item, index) => item.id !== localHabits.value[index]?.id)
  if (draftsChanged) persistHabitCheckDrafts(absorbed.drafts)
  if (localChanged) saveLocalLife(localPlans.value, absorbed.localHabits)
  await syncPendingHabitChecks()
}

async function loadHabitHistory(item, { period, anchor }) {
  habitHistoryRange = { period, anchor }
  if (item?.source !== 'cloud') return
  const requestId = ++habitHistoryRequest
  habitHistoryLoading.value = true
  habitHistoryError.value = ''
  habitHistoryDays.value = []
  try {
    const result = await lifeApi.listHabitChecks(item.id, period, anchor)
    if (requestId === habitHistoryRequest && habitCalendarOpenId.value === item.id) {
      habitHistoryDays.value = Array.isArray(result?.checked_days) ? result.checked_days : []
    }
  } catch (problem) {
    if (requestId === habitHistoryRequest) habitHistoryError.value = describeLifeError(problem)
  } finally {
    if (requestId === habitHistoryRequest) habitHistoryLoading.value = false
  }
}

function toggleHabitCalendar(item) {
  if (!item?.id || isDeletingHabit(item)) return
  habitCalendarOpenId.value = habitCalendarOpenId.value === item.id ? '' : item.id
  habitHistoryRequest += 1
  habitHistoryDays.value = []
  habitHistoryError.value = ''
  if (habitCalendarOpenId.value) loadHabitHistory(item, { period: 'week', anchor: today() })
}

function displayHabitStreak(item) {
  if (item?.source === 'cloud') {
    const draft = habitCheckDrafts.value[item.id]
    if (draft && (draft.add?.length || draft.remove?.length)) {
      return streakDays({ logs: habitCheckedDays(item) })
    }
    if (Number.isInteger(item.streak_days)) return item.streak_days
  }
  return streakDays(item)
}


const weekCalendarOpen = ref(false)

function closeWeekCalendar() {
  weekCalendarOpen.value = false
}

function toggleWeekCalendar() {
  weekCalendarOpen.value = !weekCalendarOpen.value
}

/** 周历卡片留白：收起时展开月历；展开时点空白收起，回到所选日期的周条。 */
function onWeekPanelBlankTap() {
  weekCalendarOpen.value = !weekCalendarOpen.value
}

function onWeekPickerOpenChange(isOpen) {
  if (!isOpen) weekCalendarOpen.value = false
}

function selectWeekDay(day) {
  if (!day) return
  selectedDate.value = day
  closeWeekCalendar()
}

function shiftWeek(days) {
  const date = new Date(`${selectedDate.value}T12:00:00`)
  date.setDate(date.getDate() + days)
  selectedDate.value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  closeWeekCalendar()
}

async function loadCloudHabits() {
  if (!hasSession()) {
    cloudHabits.value = []
    cloudHabitsLoadOk.value = false
    return false
  }
  try {
    const page = await lifeApi.listHabits()
    const items = Array.isArray(page?.items) ? page.items : Array.isArray(page) ? page : []
    cloudHabits.value = items.map(item => {
      const mapped = mapHabitFromCloud(item)
      const template = habitTemplates.find(row => row.templateId === mapped.templateId || row.title === mapped.title)
      const localMatch = localHabits.value.find(row => row.id === mapped.id)
      return {
        ...mapped,
        icon: toHabitIcon(
          mapped.icon
          || habitIconById.value[mapped.id]
          || localMatch?.icon
          || template?.icon
          || 'ToolHeart',
        ),
      }
    })
    cloudHabitsLoadOk.value = true
    return true
  } catch (problem) {
    cloudHabitsLoadOk.value = false
    error.value = describeLifeError(problem)
    return false
  }
}

async function ensureCloudHabitDefaults() {
  if (!hasSession() || ensuringCloudHabitDefaults || !cloudHabitsLoadOk.value) return
  const saved = readLifeTools()
  if (saved.error || saved.cloudHabitDefaultsEnsured) return
  const missing = missingHabitTemplates(habitTemplates, cloudHabits.value)
  ensuringCloudHabitDefaults = true
  try {
    for (const template of missing) {
      try {
        const created = await lifeApi.createHabit(toHabitCloudBody({
          title: template.title,
          goal: template.goal,
          icon: template.icon,
          templateId: template.templateId,
        }))
        const createdId = created?.id || created?.result?.id
        if (createdId) rememberHabitIcon(createdId, template.icon)
      } catch (problem) {
        if (isHabitTitleConflict(problem)) continue
        if (isFeatureDisabled(problem)) {
          featureDisabled.value = true
          break
        }
        error.value = describeLifeError(problem)
        return
      }
    }
    if (missing.length) await loadCloudHabits()
    writeLifeTools({
      plans: localPlans.value,
      habits: localHabits.value,
      habitsInitialized: true,
      cloudHabitDefaultsEnsured: true,
    })
  } finally {
    ensuringCloudHabitDefaults = false
  }
}

async function loadCloudPlans({ append = false } = {}) {
  if (!hasSession()) {
    resetPagedList(cloudPlanPage)
    cloudPlanPage.exhausted = true
    return
  }
  try {
    await loadMorePaged(
      cloudPlanPage,
      (cursor, limit) => lifeApi.listLifePlans({ day: selectedDate.value, cursor, limit }),
      { append, mapItem: planFromCloud },
    )
  } catch (problem) {
    error.value = describeLifeError(problem)
  }
}

async function loadCalendarCloudPlans() {
  const generation = ++calendarPlansGeneration
  const session = reminderSessionKey()
  calendarPlansSession = session
  calendarCloudPlans.value = []
  calendarMarksError.value = ''
  if (!hasSession() || mode.value !== 'plan') return
  try {
    const collected = []
    let cursor
    do {
      const page = await lifeApi.listLifePlans({ limit: 50, cursor })
      if (generation !== calendarPlansGeneration || session !== reminderSessionKey()) return
      collected.push(...(page?.items || []).map(planFromCloud))
      cursor = page?.next_cursor
    } while (cursor)
    calendarCloudPlans.value = collected
  } catch {
    if (generation === calendarPlansGeneration && session === reminderSessionKey()) calendarMarksError.value = '云端日期标记暂未读全，请重试'
  }
}

async function loadCloudMoods() {
  if (!hasSession()) {
    cloudMoodByDay.value = {}
    cloudMoodVersion.value = null
    cloudMoodStreakDays.value = 0
    moodHistoryExhausted.value = true
    return
  }
  const cached = readMoodCloudCache()
  if (cached.byDay && Object.keys(cached.byDay).length) {
    cloudMoodByDay.value = { ...cached.byDay }
    rememberMoodRecordedDays(Object.values(cached.byDay))
  }
  try {
    const page = await lifeApi.listMoods()
    cloudMoodStreakDays.value = Number.isInteger(page?.streak_days) ? page.streak_days : 0
    const fresh = []
    for (const item of page?.items || []) {
      const mapped = mapMoodFromCloud(item)
      if (!mapped?.day || !mapped.value) continue
      fresh.push(mapped)
    }
    applyCloudMoodEntries(fresh)
    const todayEntry = cloudMoodByDay.value[today()]
    if (todayEntry?.value) {
      mood.value = todayEntry.value
      cloudMoodVersion.value = toMoodWriteVersion(todayEntry) ?? null
    } else {
      try {
        const cloud = await lifeApi.getMood(today())
        cloudMoodVersion.value = toMoodWriteVersion(cloud) ?? null
        if (cloud?.value) {
          const mapped = mapMoodFromCloud(cloud, today())
          mood.value = mapped.value
          applyCloudMoodEntries([mapped])
        }
      } catch {
        /* keep local mood */
      }
    }
  } catch (problem) {
    if (isFeatureDisabled(problem)) featureDisabled.value = true
  }
}

async function discoverOlderMoodDays(beforeDay, need) {
  const already = new Set(moodRecords.value.map(item => item.date).filter(Boolean))
  for (const day of Object.keys(cloudMoodByDay.value || {})) already.add(day)
  let found = pickOlderMoodDays(moodRecordedDays.value, { beforeDay, already, limit: need })
  if (found.length >= need) return found

  let anchor = beforeDay
  for (let guard = 0; guard < 36 && found.length < need; guard += 1) {
    anchor = previousMonthAnchor(anchor)
    if (!anchor || anchor < '2000-01-01') break
    try {
      const result = await lifeApi.listMoodCalendar('month', anchor)
      rememberMoodRecordedDays(result?.items || [])
    } catch (problem) {
      if (isFeatureDisabled(problem)) featureDisabled.value = true
      break
    }
    found = pickOlderMoodDays(moodRecordedDays.value, { beforeDay, already, limit: need })
  }
  return found
}

async function fetchOlderCloudMoods(limit = MOOD_PAGE_SIZE) {
  if (!hasSession()) return 0
  const beforeDay = moodPool.value[moodPool.value.length - 1]?.date || moodCalendarSelected.value || today()
  const days = await discoverOlderMoodDays(beforeDay, limit)
  if (!days.length) return 0
  const fetched = []
  await Promise.all(days.map(async day => {
    try {
      const cloud = await lifeApi.getMood(day)
      const mapped = mapMoodFromCloud(cloud, day)
      if (mapped?.value) fetched.push(mapped)
    } catch {
      /* skip missing / failed days */
    }
  }))
  if (fetched.length) {
    applyCloudMoodEntries(fetched)
    rebuildMoodRecords()
  }
  return fetched.length
}

async function loadMoreMoods() {
  if (moodListLoading.value) return
  if (moodPool.value.length > moodVisibleCount.value) {
    moodVisibleCount.value += MOOD_PAGE_SIZE
    return
  }
  if (!hasSession() || moodHistoryExhausted.value) {
    moodHistoryExhausted.value = true
    return
  }
  moodListLoading.value = true
  try {
    const added = await fetchOlderCloudMoods(MOOD_PAGE_SIZE)
    if (!added) {
      moodHistoryExhausted.value = true
      return
    }
    moodVisibleCount.value += MOOD_PAGE_SIZE
  } catch (problem) {
    error.value = describeLifeError(problem)
  } finally {
    moodListLoading.value = false
  }
}

async function saveCloudPlan(draft, operationId) {
  const withSchedule = lifeCapabilities.planSchedule !== false
  const body = planToCloudBody(draft, { includeSchedule: withSchedule })
  const run = async payload => {
    if (draft.source === 'cloud' && draft.id) {
      return lifeApi.updateLifePlan(draft.id, draft.version, payload, operationId)
    }
    return lifeApi.createLifePlan(payload, operationId)
  }
  try {
    const saved = await run(body)
    if (isProcessingResult(saved)) {
      throw Object.assign(new Error(saved.message || '提交结果确认中，请保留原操作 ID 查询或重试'), {
        code: 'OPERATION_PROCESSING',
        operationId: saved.operation_id || saved.id,
      })
    }
    if (withSchedule) lifeCapabilities.planSchedule = true
    return { saved, schedulePersisted: withSchedule && planScheduleEchoed(saved, draft) }
  } catch (problem) {
    if (withSchedule && !operationId && isUnknownPlanFieldError(problem)) {
      lifeCapabilities.planSchedule = false
      const saved = await run(planToCloudBody(draft, { includeSchedule: false }))
      if (isProcessingResult(saved)) {
        throw Object.assign(new Error(saved.message || '提交结果确认中，请保留原操作 ID 查询或重试'), {
          code: 'OPERATION_PROCESSING',
          operationId: saved.operation_id || saved.id,
        })
      }
      return { saved, schedulePersisted: false }
    }
    throw problem
  }
}

const planBottomGate = createBottomLoadGate(() => {
  if (!cloudPlanPage.exhausted && !cloudPlanPage.loading) loadCloudPlans({ append: true })
})

const moodBottomGate = createBottomLoadGate(() => {
  if (moodCanLoadMore.value && !moodListLoading.value) loadMoreMoods()
})

function resetMoodListPaging() {
  moodVisibleCount.value = MOOD_PAGE_SIZE
  moodHistoryExhausted.value = !hasSession()
  moodBottomGate.reset()
}

watch(selectedDate, () => {
  if (mode.value === 'plan') loadCloudPlans({ append: false })
})

watch([moodCalendarSelected, moodQuery], () => {
  if (mode.value === 'mood') resetMoodListPaging()
})

onLoad(options => {
  mode.value = ['plan', 'habit', 'mood'].includes(options?.tool) ? options.tool : 'plan'
  uni.setNavigationBarTitle({ title: pageTitle.value })
})
onShow(async () => {
  if (calendarPlansSession !== reminderSessionKey()) {
    ++calendarPlansGeneration
    calendarCloudPlans.value = []
    calendarMarksError.value = ''
    resetPagedList(cloudPlanPage)
  }
  if (planReminderPending.value?.sessionKey !== reminderSessionKey()) planReminderPending.value = null
  if (dailyReminderPending.value?.sessionKey !== reminderSessionKey()) dailyReminderPending.value = null
  planReminderState.value = null
  if (mode.value === 'plan' && hasSession()) {
    try { planReminderState.value = await reminderApi.get() }
    catch { /* Plan saving remains available when reminders are unavailable. */ }
  }
  loadHabitIconMap()
  const saved = readLifeTools()
  localPlans.value = saved.plans
  localHabits.value = saved.habits.map(item => ({ ...item, icon: toHabitIcon(item.icon), source: 'local' }))
  error.value = saved.error
  storageReadError.value = saved.error
  const draftSaved = readHabitCheckDrafts()
  habitCheckDrafts.value = normalizeHabitCheckDrafts(draftSaved.drafts)
  if (draftSaved.error) error.value = draftSaved.error
  // 已登录：本机不再自动种四套基础习惯，避免与云端影子重复。未登录才允许本机默认播种。
  if (
    (mode.value === 'habit' || mode.value === 'plan')
    && shouldSeedLocalHabitDefaults({
      hasSession: hasSession(),
      habitsInitialized: saved.habitsInitialized,
      storageError: Boolean(saved.error),
    })
  ) {
    const defaults = buildLocalHabitDefaults(habitTemplates, saved.habits, makeId)
      .map(item => ({ ...item, icon: toHabitIcon(item.icon) }))
    const nextHabits = [...saved.habits.map(item => ({ ...item, icon: toHabitIcon(item.icon), source: 'local' })), ...defaults]
    const problem = writeLifeTools({ plans: saved.plans, habits: nextHabits, habitsInitialized: true })
    if (problem) error.value = problem
    else localHabits.value = nextHabits
  }
  await loadCloudHabits()
  if ((mode.value === 'habit' || mode.value === 'plan') && hasSession()) {
    await ensureCloudHabitDefaults()
    await absorbAndSyncHabitChecks()
  }
  for (const pending of Object.values(pendingHabitDeletes.value)) {
    if (pending.operationId) watchPendingHabitDelete(pending.id)
  }
  if (mode.value === 'plan') {
    await loadCloudPlans({ append: false })
    loadCalendarCloudPlans()
  }
  if (mode.value === 'mood') {
    const current = readTodayMood(today())
    mood.value = current.value
    const journal = readMoodJournal()
    moodReadError.value = journal.error
    const privacy = readMoodPrivacy()
    moodPrivacy.value = privacy.value
    error.value = journal.error || current.error || privacy.error || ''
    featureDisabled.value = false
    resetMoodListPaging()
    await loadCloudMoods()
    rebuildMoodRecords(journal.records || [])
    rememberMoodRecordedDays()
  }
})
onHide(() => { ++calendarPlansGeneration; calendarCloudPlans.value = []; calendarMarksError.value = '' })

function saveLocalLife(nextPlans, nextHabits) {
  if (storageReadError.value) { error.value = '本机记录未能读取，暂不能保存新内容，以免覆盖原记录。'; return false }
  const problem = writeLifeTools({ plans: nextPlans, habits: nextHabits })
  error.value = problem
  if (problem) return false
  localPlans.value = nextPlans
  localHabits.value = nextHabits.map(item => ({ ...item, source: 'local' }))
  return true
}

function cleanupLocalHabitShadows() {
  const { kept, removed } = purgeLocalHabitShadows(cloudHabits.value, localHabits.value)
  if (!removed.length) {
    uni.showToast({ title: '没有可清理的本机重复习惯', icon: 'none' })
    return
  }
  uni.showModal({
    title: '清理本机重复习惯？',
    content: `将删除 ${removed.length} 条与云端重复（或本机互相重复）的习惯，只影响本机，不会改云端记录。`,
    confirmText: '清理',
    success(result) {
      if (!result.confirm) return
      if (!saveLocalLife(localPlans.value, kept)) return
      uni.showToast({ title: `已清理 ${removed.length} 条`, icon: 'none' })
    },
  })
}

function openPlan(item = null) {
  planReminderPending.value = null
  planReminderMessage.value = ''
  editingPlanReminderState.value = null
  planDraft.value = item
    ? { id: item.id, title: item.title || '', category: item.category || '生活', date: item.date || selectedDate.value, time: item.time || '', important: Boolean(item.important), done: Boolean(item.done), version: item.version, source: item.source }
    : { id: '', title: '', category: '生活', date: selectedDate.value, time: '', important: false, done: false }
  planSaveLocal.value = item?.source === 'local'
  planCategoryOpen.value = false
  featureDisabled.value = false
  error.value = storageReadError.value
  planEditing.value = true
  if (item?.source === 'cloud' && item.id && hasSession()) {
    reminderApi.get(item.id).then(state => {
      if (planEditing.value && planDraft.value.id === item.id) editingPlanReminderState.value = state
    }).catch(() => { /* 提醒状态不可用时仍可编辑和保存事项 */ })
  }
}
function closePlan() {
  planTimePicking.value = false
  if (!planReminderPending.value?.planId) planReminderPending.value = null
  planCategoryOpen.value = false
  planEditing.value = false
  error.value = storageReadError.value
}
async function retryPlanReminderBinding() {
  const pending = planReminderPending.value
  if (!pending?.planId || busy.value) return
  if (!hasSession() || pending.sessionKey !== reminderSessionKey()) { planReminderPending.value = null; return }
  busy.value = true
  try {
    if (!pending.subscriptionId && pending.registration) {
      const result = await askAndRegisterReminder('before_start', pending.registration.templateId, pending.registration)
      pending.subscriptionId = result.subscriptionId
      pending.registration = null
    }
    await reminderApi.bind(pending.subscriptionId, pending.planId, pending.bindOperationId)
    planReminderPending.value = null
    planReminderMessage.value = '提醒已设置'
  } catch (problem) { planReminderMessage.value = reminderErrorText(problem) }
  finally { busy.value = false }
}
async function retryDailyReminderRegistration() {
  const pending = dailyReminderPending.value
  if (!pending || busy.value) return
  if (!hasSession() || pending.sessionKey !== reminderSessionKey()) { dailyReminderPending.value = null; return }
  busy.value = true
  try {
    if (!pending.subscriptionId && pending.registration) {
      const result = await askAndRegisterReminder('daily', pending.registration.templateId, pending.registration)
      pending.subscriptionId = result.subscriptionId
      pending.registration = null
    }
    await reminderApi.bind(pending.subscriptionId, pending.planId, pending.bindOperationId)
    dailyReminderPending.value = null
    planReminderMessage.value = '提醒已设置'
  } catch (problem) {
    if (problem.code === 'DAILY_WINDOW_PASSED') dailyReminderPending.value = null
    planReminderMessage.value = reminderErrorText(problem)
  }
  finally { busy.value = false }
}
function togglePlanCategory() {
  planCategoryOpen.value = !planCategoryOpen.value
}
function choosePlanCategory(category) {
  planDraft.value.category = category
  planCategoryOpen.value = false
}
async function savePlan(reminderKind = reminderKindOnPlanSave(planDraft.value, {
  saveLocal: planSaveLocal.value, state: editingPlanReminderState.value, miniProgram: isMiniProgram,
})) {
  if (busy.value) return
  const withReminder = reminderKind === 'before_start'
  if (!withReminder) planReminderPending.value = null
  const title = planDraft.value.title?.trim() || ''
  const date = planDraft.value.date
  const category = planDraft.value.category || '生活'
  const time = planDraft.value.time || ''
  const important = Boolean(planDraft.value.important)
  if (!title || title.length > 80) { error.value = '请填写不超过80字的想完成的事情'; return }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { error.value = '请选择计划日期'; return }
  if (important && (planSaveLocal.value || planDraft.value.source === 'local')) {
    const count = localPlans.value.filter(item => item.date === date && item.important && item.id !== planDraft.value.id).length
    if (count >= 3) { error.value = '一天先安排三件重要的事就好，可以取消勾选后保存'; return }
  }
  const gate = requireCloudOrLocal({ saveLocal: planSaveLocal.value })
  if (!gate.ok) { error.value = gate.message; return }
  if (withReminder && (gate.mode === 'local' || planDraft.value.source === 'local' || !hasFutureReminderStart(date, time) || !isMiniProgram)) {
    error.value = '请使用微信小程序保存云端计划，并设置尚未开始的时间'
    return
  }
  if (withReminder && planDraft.value.source === 'cloud' && planDraft.value.id && !['not_subscribed', 'needs_subscription'].includes(editingPlanReminderState.value?.plan_status)) {
    error.value = '请先确认这项计划的提醒状态'
    return
  }

  if (gate.mode === 'local' || planDraft.value.source === 'local') {
    const previous = localPlans.value.find(item => item.id === planDraft.value.id)
    const entry = previous
      ? { ...previous, title, category, date, time, important, source: 'local' }
      : { id: makeId(), title, category, date, time, important, done: false, source: 'local' }
    const next = previous
      ? localPlans.value.map(item => item.id === entry.id ? entry : item)
      : [entry, ...localPlans.value]
    if (saveLocalLife(next, localHabits.value)) {
      selectedDate.value = date
      closePlan()
      uni.showToast({ title: '事项已保存', icon: 'success' })
    }
    return
  }

  busy.value = true
  error.value = ''
  featureDisabled.value = false
  try {
    const draftKey = JSON.stringify([planDraft.value.id, title, date, time, category, important])
    if (planReminderPending.value?.draftKey !== draftKey) planReminderPending.value = null
    if (dailyReminderPending.value?.draftKey !== draftKey) dailyReminderPending.value = null
    planReminderMessage.value = ''
    if (reminderKind === 'daily' && !dailyReminderPending.value?.subscriptionId && !dailyReminderPending.value?.registration) {
      try {
        const permission = await askAndRegisterReminder('daily', planReminderState.value?.template_id)
        if (permission.accepted) dailyReminderPending.value = { draftKey, subscriptionId: permission.subscriptionId, saveOperationId: createOperationId(), bindOperationId: createOperationId(), sessionKey: reminderSessionKey() }
      } catch (problem) {
        if (problem.reminderPending) dailyReminderPending.value = { draftKey, registration: problem.reminderPending, saveOperationId: createOperationId(), bindOperationId: createOperationId(), sessionKey: reminderSessionKey() }
      }
    }
    if (withReminder && !planReminderPending.value?.subscriptionId) {
      try {
        const permission = await askAndRegisterReminder('before_start', planReminderState.value?.template_id, planReminderPending.value?.registration || {})
        if (permission.accepted) {
          const previous = planReminderPending.value
          planReminderPending.value = {
            draftKey, subscriptionId: permission.subscriptionId, saveOperationId: previous?.saveOperationId || createOperationId(), bindOperationId: previous?.bindOperationId || createOperationId(), sessionKey: reminderSessionKey(),
          }
        }
      } catch (problem) {
        if (problem.reminderPending) planReminderPending.value = {
          draftKey, registration: problem.reminderPending, saveOperationId: planReminderPending.value?.saveOperationId || createOperationId(), bindOperationId: planReminderPending.value?.bindOperationId || createOperationId(), sessionKey: reminderSessionKey(),
        }
      }
    }
    const result = await saveCloudPlan({
      ...planDraft.value,
      day: date,
      date,
      title,
      category,
      time,
      important,
      done: Boolean(planDraft.value.done),
    }, planReminderPending.value?.saveOperationId || dailyReminderPending.value?.saveOperationId)
    if (reminderKind === 'daily' && dailyReminderPending.value) {
      const planId = result.saved?.id || result.saved?.value?.id || planDraft.value.id
      dailyReminderPending.value.planId = planId
      if (dailyReminderPending.value.subscriptionId && planId) {
        try {
          await reminderApi.bind(dailyReminderPending.value.subscriptionId, planId, dailyReminderPending.value.bindOperationId)
          dailyReminderPending.value = null
        } catch (problem) {
          if (problem.code === 'DAILY_WINDOW_PASSED') dailyReminderPending.value = null
        }
      }
    }
    if (planReminderPending.value?.subscriptionId) {
      const planId = result.saved?.id || result.saved?.value?.id || planDraft.value.id
      if (planId) {
        try {
          await reminderApi.bind(planReminderPending.value.subscriptionId, planId, planReminderPending.value.bindOperationId)
          planReminderPending.value = null
        } catch (problem) {
          planReminderPending.value.planId = planId
        }
      } else planReminderPending.value = null
    }
    if (planReminderPending.value?.registration) {
      planReminderPending.value.planId = result.saved?.id || result.saved?.value?.id || planDraft.value.id
    }
    selectedDate.value = date
    await loadCloudPlans({ append: false })
    loadCalendarCloudPlans()
    closePlan()
    const toast = result.schedulePersisted || (!time && !important)
      ? '事项已保存'
      : '事项已保存（时间/重要暂仅本机）'
    uni.showToast({ title: toast, icon: result.schedulePersisted || (!time && !important) ? 'success' : 'none' })
  } catch (problem) {
    if (isFeatureDisabled(problem)) featureDisabled.value = true
    error.value = describeLifeError(problem)
  } finally {
    busy.value = false
  }
}

function openHabit(item = null, event = null) {
  if (item && isDeletingHabit(item)) return
  habitReturnFocus = event?.currentTarget?.focus ? event.currentTarget : null
  habitEditId.value = item?.id || ''
  habitEditSource.value = item?.source || ''
  habitEditVersion.value = item?.version ?? null
  habitEditTemplateId.value = item?.templateId || item?.template_id || ''
  habitTitle.value = item?.title || ''
  habitGoal.value = item?.goal || ''
  habitIcon.value = toHabitIcon(item?.icon || 'ToolHeart')
  habitSaveLocal.value = item?.source === 'local'
  featureDisabled.value = false
  error.value = storageReadError.value
  habitEditing.value = true
}
function closeHabit() {
  habitEditing.value = false
  habitEditId.value = ''
  habitEditSource.value = ''
  habitEditVersion.value = null
  habitEditTemplateId.value = ''
  habitTitle.value = ''
  habitGoal.value = ''
  habitIcon.value = 'ToolHeart'
  error.value = storageReadError.value
  nextTick(() => habitReturnFocus?.focus?.())
}
async function saveHabit() {
  if (busy.value) return
  try {
    await commitHabit()
  } catch (problem) {
    error.value = describeLifeError(problem) || '保存失败，请稍后重试'
    busy.value = false
    if (saveKind.value === 'submitting') saveKind.value = 'idle'
  }
}
async function commitHabit() {
  const title = habitTitle.value.trim()
  const goal = habitGoal.value.trim()
  const icon = toHabitIcon(habitIcon.value)
  const templateId = habitEditTemplateId.value
  const problem = checkHabitFields(title, goal)
    || validateHabitTitleUnique(title, habits.value, { excludeId: habitEditId.value })
  if (problem) { error.value = problem; return }
  let gate = requireCloudOrLocal({ saveLocal: habitSaveLocal.value })
  if (!gate.ok && !hasSession()) {
    error.value = gate.message
    busy.value = true
    try {
      const choice = await promptHabitSaveDestination()
      if (choice === 'login') { uni.navigateTo({ url: '/pages/login/index' }); return }
      if (choice !== 'local') return
      habitSaveLocal.value = true
      error.value = ''
      gate = requireCloudOrLocal({ saveLocal: true })
    } finally { busy.value = false }
  }
  if (!gate.ok) { error.value = gate.message; return }

  if (gate.mode === 'local' || habitEditSource.value === 'local') {
    const nextHabits = habitEditId.value
      ? localHabits.value.map(item => item.id === habitEditId.value ? { ...item, title, goal, icon, templateId, source: 'local' } : item)
      : [...localHabits.value, { id: makeId(), title, goal, icon, templateId, logs: [], lastChecked: '', source: 'local' }]
    if (saveLocalLife(localPlans.value, nextHabits)) {
      closeHabit()
      uni.showToast({ title: '习惯已保存', icon: 'success' })
    }
    return
  }

  busy.value = true
  error.value = ''
  featureDisabled.value = false
  saveKind.value = 'submitting'
  try {
    // Always include template_id: backend PATCH clears it when omitted.
    const body = toHabitCloudBody({ title, goal, icon, templateId })
    let saved
    if (habitEditSource.value === 'cloud' && habitEditId.value) {
      saved = await lifeApi.updateHabit(habitEditId.value, habitEditVersion.value, body)
    } else {
      saved = await lifeApi.createHabit(body)
    }
    const settled = await settleCloudOperation(saved)
    if (settled.status === 'failed') {
      error.value = settled.message || '保存失败，请稍后重试'
      return
    }
    if (settled.status === 'processing') {
      pendingOperationId.value = settled.operationId
      saveKind.value = 'processing'
      error.value = settled.message || '保存结果尚未确认，请稍后查询原提交状态'
      return
    }
    const savedId = settled.result?.id || settled.result?.value?.id || habitEditId.value
    if (savedId) rememberHabitIcon(savedId, body.icon)
    closeHabit()
    uni.showToast({ title: '习惯已保存', icon: 'success' })
    if (!await loadCloudHabits()) error.value = '习惯已保存，但列表暂未刷新；请稍后重新进入页面查看。'
  } catch (problem) {
    if (isHabitTitleConflict(problem)) await loadCloudHabits()
    if (isFeatureDisabled(problem)) featureDisabled.value = true
    error.value = describeLifeError(problem)
  } finally {
    busy.value = false
    if (saveKind.value === 'submitting') saveKind.value = 'idle'
  }
}

async function togglePlan(item) {
  if (busy.value) return
  if (item.source !== 'cloud') {
    saveLocalLife(localPlans.value.map(value => value.id === item.id ? { ...value, done: !value.done } : value), localHabits.value)
    return
  }
  busy.value = true
  error.value = ''
  try {
    await lifeApi.updateLifePlan(item.id, item.version, {
      day: item.date || item.day,
      title: item.title,
      category: item.category || '生活',
      done: !item.done,
    })
    await loadCloudPlans({ append: false })
  } catch (problem) {
    error.value = describeLifeError(problem)
  } finally {
    busy.value = false
  }
}
async function toggleHabit(item) {
  if (busy.value || isDeletingHabit(item)) return
  if (item.source !== 'cloud') {
    saveLocalLife(localPlans.value, localHabits.value.map(value => value.id === item.id ? toggleHabitDate(value, today()) : value))
    return
  }
  const day = today()
  const checked = habitCheckedDays(item).includes(day)
  if (!hasSession()) {
    queueHabitCheckOffline(item, day, checked)
    return
  }
  busy.value = true
  error.value = ''
  try {
    if (checked) await lifeApi.uncheckHabit(item.id, day, item.version)
    else await lifeApi.checkHabit(item.id, day, item.version)
    clearHabitCheckDraftDay(item.id, day)
    await loadCloudHabits()
    if (habitCalendarOpenId.value === item.id) await loadHabitHistory(item, habitHistoryRange)
  } catch (problem) {
    if (isFeatureDisabled(problem) || isLikelyOfflineHabitError(problem)) {
      if (isFeatureDisabled(problem)) featureDisabled.value = true
      queueHabitCheckOffline(item, day, checked)
    } else {
      error.value = describeLifeError(problem)
    }
  } finally {
    busy.value = false
  }
}
function removeHabit() {
  const item = habits.value.find(value => value.id === habitEditId.value)
  if (!item || isDeletingHabit(item)) return
  uni.showModal({
    title: '删除习惯？',
    content: `“${item.title}”及其打卡记录会一并删除，无法恢复。`,
    success(result) {
      if (result.confirm) confirmRemoveHabit(item)
    },
  })
}

async function confirmRemoveHabit(item) {
  if (busy.value || !item?.id) return
  const target = { ...item }
  // Close dialog first; pending state moves onto the list card.
  clearPendingOperation()
  closeHabit()
  error.value = ''

  if (target.source !== 'cloud') {
    saveLocalLife(localPlans.value, localHabits.value.filter(value => value.id !== target.id))
    return
  }

  markPendingHabitDelete(target)
  busy.value = true
  try {
    // Soft-delete is applied before the 202 response. UI success follows the list,
    // not the slower independent-event confirmation.
    const result = await lifeApi.deleteHabit(target.id, target.version)
    const operationId = result?.id || result?.operation_id || ''
    await loadCloudHabits()
    if (!cloudHasHabit(target.id)) {
      clearPendingHabitDelete(target.id)
      const nextDrafts = { ...normalizeHabitCheckDrafts(habitCheckDrafts.value) }
      delete nextDrafts[target.id]
      persistHabitCheckDrafts(nextDrafts)
      return
    }
    markPendingHabitDelete(target, operationId)
    if (operationId) watchPendingHabitDelete(target.id)
  } catch (problem) {
    clearPendingHabitDelete(target.id)
    await loadCloudHabits()
    error.value = describeLifeError(problem)
  } finally {
    busy.value = false
  }
}
function confirmRemove(kind, item) {
  uni.showModal({ title: '删除这条记录？', content: '删除后无法恢复。', async success(result) {
    if (!result.confirm) return
    if (kind === 'plan') {
      if (item.source !== 'cloud') {
        saveLocalLife(localPlans.value.filter(value => value.id !== item.id), localHabits.value)
        return
      }
      busy.value = true
      saveKind.value = 'submitting'
      error.value = ''
      try {
        const op = await lifeApi.deleteLifePlan(item.id, item.version)
        const settled = await settleCloudOperation(op)
        if (settled.status !== 'completed') {
          pendingOperationId.value = settled.operationId
          saveKind.value = 'processing'
          error.value = settled.message
          return
        }
        clearPendingOperation()
        await loadCloudPlans({ append: false })
        loadCalendarCloudPlans()
      } catch (problem) {
        error.value = describeLifeError(problem)
        saveKind.value = pendingOperationId.value ? 'processing' : 'idle'
      } finally {
        busy.value = false
      }
    } else {
      confirmRemoveHabit(item)
    }
  } })
}
function openMood(item = null) {
  moodDraft.value = item
    ? { ...item }
    : { id: '', date: today(), mood: mood.value || 'good', note: '', credit: '' }
  moodSaveLocal.value = item?.source === 'local' || !hasSession()
  featureDisabled.value = false
  error.value = moodReadError.value
  moodEditing.value = true
}
function closeMood() {
  moodEditing.value = false
  error.value = moodReadError.value
}
function toggleMoodPrivacy() {
  const next = !moodPrivacy.value
  const problem = writeMoodPrivacy(next)
  error.value = problem
  if (!problem) moodPrivacy.value = next
}
function persistMoodJournal(next) {
  if (moodReadError.value) { error.value = '本机心情日记未能读取，暂不能修改，以免覆盖原记录。'; return false }
  const problem = writeMoodJournal(next)
  error.value = problem
  if (problem) return false
  moodRecords.value = next
  const todayRecord = next.find(item => item.date === today())
  const sync = writeTodayMood(today(), todayRecord?.mood || '')
  if (sync) error.value = sync
  else mood.value = todayRecord?.mood || ''
  return true
}
async function syncCloudMood(day, { value, note, credit } = {}) {
  if (!hasSession()) return { ok: false, skipped: true }
  if (!recentDates.value.includes(day)) return { ok: false, skipped: true, reason: 'out-of-window' }
  const known = cloudMoodByDay.value[day]
    || (day === today() && cloudMoodVersion.value
      ? { version: cloudMoodVersion.value, created_at: true }
      : null)
  const version = toMoodWriteVersion(known)
  try {
    if (value) {
      const body = { value }
      if (note !== undefined) body.note = note
      if (credit !== undefined) body.credit = credit
      const saved = await lifeApi.setMood(day, body, version)
      if (isProcessingResult(saved)) {
        return { ok: false, error: describeLifeError({ code: 'OPERATION_PROCESSING', message: saved.message }) }
      }
      const mapped = mapMoodFromCloud(saved, day) || {
        id: `cloud:${day}`,
        day,
        value: saved?.value || value,
        note: saved?.note ?? note ?? '',
        credit: saved?.credit ?? credit ?? '',
        version: saved?.version ?? version,
        created_at: saved?.created_at || true,
        source: 'cloud',
      }
      applyCloudMoodEntries([mapped])
      if (day === today()) {
        mood.value = mapped.value || value
        cloudMoodVersion.value = toMoodWriteVersion(mapped) ?? mapped.version ?? cloudMoodVersion.value
        writeTodayMood(today(), mood.value)
      }
    } else if (version) {
      const cleared = await lifeApi.clearMood(day, version)
      if (isProcessingResult(cleared)) {
        return { ok: false, error: describeLifeError({ code: 'OPERATION_PROCESSING', message: cleared.message }) }
      }
      const next = { ...cloudMoodByDay.value }
      delete next[day]
      cloudMoodByDay.value = next
      persistCloudMoodCache(next)
      if (day === today()) {
        mood.value = ''
        cloudMoodVersion.value = toMoodWriteVersion(cleared) ?? null
        writeTodayMood(today(), '')
      }
    } else {
      return { ok: false, error: '云端心情版本无效，请刷新后重试' }
    }
    await loadCloudMoods()
    return { ok: true }
  } catch (problem) {
    if (isFeatureDisabled(problem)) featureDisabled.value = true
    return { ok: false, error: describeLifeError(problem) }
  }
}
async function saveMood() {
  if (busy.value) return
  const entry = {
    ...moodDraft.value,
    note: moodDraft.value.note?.trim() || '',
    credit: moodDraft.value.credit?.trim() || '',
  }
  if (!entry.note) entry.note = defaultMoodNote(entry.mood)
  const problem = checkMoodEntry(entry, moodRecords.value)
  if (problem) { error.value = problem; return }

  if (moodSaveLocal.value || !hasSession()) {
    if (!entry.id || String(entry.id).startsWith('cloud:')) entry.id = makeId()
    entry.source = 'local'
    const locals = (readMoodJournal().records || []).filter(item => item.date !== entry.date)
    const nextMoods = [entry, ...locals]
    if (!persistMoodJournal(nextMoods)) return
    rebuildMoodRecords(nextMoods)
    closeMood()
    uni.showToast({ title: '已保存在本机', icon: 'success' })
    return
  }

  if (!recentDates.value.includes(entry.date)) {
    error.value = '云端仅支持近 7 日。请改日期，或打开「保存在本机」。'
    return
  }

  busy.value = true
  featureDisabled.value = false
  try {
    const sync = await syncCloudMood(entry.date, {
      value: entry.mood,
      note: entry.note,
      credit: entry.credit,
    })
    if (sync.ok) {
      const locals = (readMoodJournal().records || []).filter(item => item.date !== entry.date)
      writeMoodJournal(locals)
      rebuildMoodRecords(locals)
      closeMood()
      uni.showToast({ title: '已保存到云端', icon: 'success' })
      return
    }
    if (sync.skipped && sync.reason === 'out-of-window') {
      error.value = '云端仅支持近 7 日。请改日期，或打开「保存在本机」。'
      return
    }
    error.value = sync.error || '云端保存失败'
  } finally {
    busy.value = false
  }
}
function removeMood(item) {
  uni.showModal({
    title: '删除这条记录？',
    content: item.source === 'cloud'
      ? '删除后无法恢复。将清除该日云端心情与日记文字。'
      : '删除后无法恢复。仅删除本机日记；若该日另有云端记录请另行清除。',
    async success(asyncResult) {
      if (!asyncResult.confirm) return
      if (item.source === 'cloud') {
        busy.value = true
        try {
          const sync = await syncCloudMood(item.date, { value: '' })
          if (!sync.ok && sync.error) {
            error.value = sync.error
            return
          }
          rebuildMoodRecords()
          uni.showToast({ title: '记录已删除', icon: 'success' })
        } finally {
          busy.value = false
        }
        return
      }
      const locals = (readMoodJournal().records || []).filter(record => record.id !== item.id)
      if (persistMoodJournal(locals)) {
        rebuildMoodRecords(locals)
        uni.showToast({ title: '记录已删除', icon: 'success' })
      }
    },
  })
}
</script>

<template src="../../themes/shared/pages/life.html"></template>

<style scoped src="../../themes/default/v1/pages/life.css"></style>
<style scoped src="../../themes/moon/v1/pages/life.css"></style>
<style scoped src="../../themes/sunny/v1/pages/life.css"></style>
<style scoped src="../../themes/sea/v1/pages/life.css"></style>
