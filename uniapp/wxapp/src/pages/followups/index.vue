<script setup>
import GuideOverlay from '../../components/GuideOverlay.vue'
import { useGuide, showDemo } from '../../lib/guide.js'
const { current: guideStep, target: guideTarget, above: guideAbove } = useGuide('followups')
import { themeClass, moonActive } from '../../themes/runtime.js'
import BottomNav from '../../components/BottomNav.vue'
import { onShow as onBottomNavShow } from '@dcloudio/uni-app'
import { arriveAt } from '../../themes/sea/v1/rail.js'
onBottomNavShow(() => {
  uni.hideTabBar({ animation: false })
  arriveAt('followups')
})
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

import { computed, ref, watch } from 'vue'
import { onLoad, onShow, onHide } from '@dcloudio/uni-app'
import { coreApi } from '../../lib/core-api.js'
import { createOperationId, hasSession } from '../../lib/request.js'
import { reminderApi, askAndRegisterReminder, reminderErrorText, reminderSessionKey } from '../../lib/reminder-api.js'
import { recordReminderPageQuery, pendingReminderPlanId, clearReminderPlanId } from '../../lib/reminder-landing.js'
import { hasFutureReminderStart, reminderKindOnPlanSave } from '../../lib/reminder-rules.js'
import { isMiniProgram } from '../../platform.js'
import { isTerminalStatus, terminalActionMessage } from '../../lib/action-form.js'
import { readLifeTools, writeLifeTools, readHabitCheckDrafts, writeHabitCheckDrafts, readWeeklyLearning, writeWeeklyLearning } from '../../store.js'
import { makeId } from '../../platform.js'
import { habitTemplates, normalizeHabitIcon, habitLogs, toggleHabitDate, nowTime } from '../../domain.js'
import {
  absorbLocalHabitLogsIntoDrafts,
  clearSyncedHabitCheck,
  effectiveHabitLogs,
  isLikelyOfflineHabitError,
  listHabitCheckSyncActions,
  normalizeHabitCheckDrafts,
  toggleHabitCheckDraft,
  countPendingHabitChecks,
} from '../../lib/life-habit-sync.js'
import {
  lifeApi,
  describeLifeError,
  isFeatureDisabled,
  isHabitTitleConflict,
  isUnknownPlanFieldError,
  isProcessingResult,
  habitFromCloud,
  habitToCloudBody,
  planFromCloud,
  planToCloudBody,
  planScheduleEchoed,
  lifeCapabilities,
} from '../../lib/life-api.js'
import { requireCloudOrLocal, mergeById, weeklyLearningFromCloud, listLifePlansForDay, promptHabitSaveDestination } from '../../lib/life-sync.js'
import { mergeHabitsPreferCloud, missingHabitTemplates } from '../../lib/life-habit-defaults.js'
import Icon from '../../components/Icon.vue'
import LocalSaveSwitch from '../../components/LocalSaveSwitch.vue'
import FeatureDisabledBanner from '../../components/FeatureDisabledBanner.vue'
import DatePickerField from '../../components/DatePickerField.vue'
import TimePickerSheet from '../../components/TimePickerSheet.vue'
import { collectPlanMarkedDates } from '../../lib/calendar-marks.js'
import { actionCalendarRange } from '../../lib/action-calendar.js'
import FollowupDate from '../../components/FollowupDate.vue'
import { formatDisplayDateTime } from '../../lib/datetime-display.js'

function chinaToday() {
  const now = new Date()
  const shifted = new Date(now.getTime() + 8 * 3600 * 1000)
  return shifted.toISOString().slice(0, 10)
}

function weekDays(anchor) {
  const date = new Date(`${anchor}T12:00:00`)
  const monday = new Date(date)
  monday.setDate(date.getDate() - (date.getDay() + 6) % 7)
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(monday)
    day.setDate(monday.getDate() + index)
    return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
  })
}

const actions = ref([])
const weekly = ref(null)
const error = ref('')
const busyId = ref('')
const pendingOperations = new Map()
const dueDraft = ref({})
const loggedIn = ref(hasSession())
const lastOperationId = ref('')
const today = ref(chinaToday())
const selectedDay = ref(chinaToday())
const weekCalendarOpen = ref(false)
const openDueActionId = ref('')
const weekdayLabels = ['一', '二', '三', '四', '五', '六', '日']

function closeWeekCalendar() {
  weekCalendarOpen.value = false
  if (calendarVisibleMonth.value !== selectedDay.value.slice(0, 7)) loadActionMarks(selectedDay.value.slice(0, 7))
}

function toggleWeekCalendar() {
  weekCalendarOpen.value = !weekCalendarOpen.value
  if (!weekCalendarOpen.value && calendarVisibleMonth.value !== selectedDay.value.slice(0, 7)) loadActionMarks(selectedDay.value.slice(0, 7))
}

/** 周条四周留白点按即可展开月历（日期按钮自行 stop）。 */
function onWeekPanelBlankTap() {
  weekCalendarOpen.value = !weekCalendarOpen.value
  if (!weekCalendarOpen.value && calendarVisibleMonth.value !== selectedDay.value.slice(0, 7)) loadActionMarks(selectedDay.value.slice(0, 7))
}

function onWeekPickerOpenChange(isOpen) {
  if (!isOpen) weekCalendarOpen.value = false
}

function selectWeekDay(day) {
  if (!day) return
  selectedDay.value = day
  closeWeekCalendar()
}

const rescheduleAction = ref(null)
const rescheduleDate = ref('')
function openReschedule(action) {
  if (busyId.value) return
  rescheduleAction.value = action
  rescheduleDate.value = action.due_on
}
function cancelReschedule() {
  if (busyId.value) return
  rescheduleAction.value = null
  rescheduleDate.value = ''
}
async function saveReschedule() {
  const action = rescheduleAction.value
  if (!action || !rescheduleDate.value || busyId.value) return
  dueDraft.value[action.id] = rescheduleDate.value
  if (await command(action, 'reschedule')) cancelReschedule()
}
const localPlans = ref([])
const localHabits = ref([])
const cloudHabits = ref([])
const cloudDayPlans = ref([])
const calendarCloudPlans = ref([])
const calendarMarksError = ref('')
const historyDates = ref([])
const historyActions = ref([])
const historyError = ref('')
const marksError = ref('')
const historyLoading = ref(false)
let historyGeneration = 0
let marksGeneration = 0
let calendarSession = ''
const calendarVisibleMonth = ref(selectedDay.value.slice(0, 7))
async function loadActionMarks(month = calendarVisibleMonth.value) {
  calendarVisibleMonth.value = month
  const generation = ++marksGeneration
  const session = reminderSessionKey()
  historyDates.value = []
  marksError.value = ''
  if (!hasSession()) return
  try {
    const result = await coreApi.actionCalendar({ ...actionCalendarRange(month), limit: 1 })
    if (generation === marksGeneration && session === reminderSessionKey()) historyDates.value = Array.isArray(result.dates) ? result.dates : []
  } catch (problem) {
    if (generation === marksGeneration && session === reminderSessionKey()) marksError.value = '求职动作日期暂未读到，请稍后重试'
  }
}
async function loadActionHistory(day = selectedDay.value) {
  const generation = ++historyGeneration
  const session = reminderSessionKey()
  historyActions.value = []
  historyError.value = ''
  historyLoading.value = hasSession()
  if (!hasSession()) return
  try {
    const items = []
    let offset = 0
    let hasMore
    do {
      const result = await coreApi.actionCalendar({ from: day, to: day, limit: 100, offset })
      if (generation !== historyGeneration || session !== reminderSessionKey()) return
      items.push(...(result.items || []))
      offset = items.length
      hasMore = result.has_more
      if (hasMore && !(result.items || []).length) throw new Error('分页未前进')
    } while (hasMore)
    historyActions.value = items
  } catch (problem) {
    if (generation === historyGeneration && session === reminderSessionKey()) historyError.value = '历史求职动作暂未读到，请稍后重试'
  } finally {
    if (generation === historyGeneration) historyLoading.value = false
  }
}
const habitCheckDrafts = ref({})
const habitIconById = ref({})
const habits = computed(() => mergeHabitsPreferCloud(
  cloudHabits.value,
  localHabits.value.map(item => ({ ...item, source: item.source || 'local' })),
))
const cloudHabitsLoadOk = ref(false)

function habitCheckedDays(item) {
  return effectiveHabitLogs(item, habitCheckDrafts.value)
}

function persistHabitCheckDrafts(next) {
  const drafts = normalizeHabitCheckDrafts(next)
  const problem = writeHabitCheckDrafts(drafts)
  if (problem) {
    localError.value = problem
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
  const actions = listHabitCheckSyncActions(drafts, cloudHabits.value)
  for (const action of actions) {
    const habit = cloudHabits.value.find(row => row.id === action.habitId)
    if (!habit) continue
    try {
      if (action.type === 'check') await lifeApi.checkHabit(habit.id, action.day, habit.version)
      else await lifeApi.uncheckHabit(habit.id, action.day, habit.version)
      drafts = clearSyncedHabitCheck(drafts, action.habitId, action.day, action.type)
      persistHabitCheckDrafts(drafts)
      await loadLifeCloud()
    } catch (problem) {
      if (isFeatureDisabled(problem) || isLikelyOfflineHabitError(problem)) return
      localError.value = describeLifeError(problem)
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
  if (localChanged) saveLocal(localPlans.value, absorbed.localHabits)
  await syncPendingHabitChecks()
}
let ensuringCloudHabitDefaults = false

function loadHabitIconMap() {
  try {
    const value = uni.getStorageSync('gap-habit-icons-v1')
    habitIconById.value = value && typeof value === 'object' ? value : {}
  } catch {
    habitIconById.value = {}
  }
}
const category = ref('全部')
const categories = ['全部', '求职', '学习', '生活', '运动']
const learning = ref(null)
const learningEditing = ref(false)
const learningDraft = ref({ title: '', detail: '', target: 4 })
const learningSaveLocal = ref(false)
const learningVersion = ref(null)
const localError = ref('')
const featureDisabled = ref(false)
const busyLife = ref(false)
const planEditing = ref(false)
const planTimePicking = ref(false)
const reminderState = ref(null)
const reminderBusy = ref(false)
const reminderMessage = ref('')
const planReminderPending = ref(null)
const dailyReminderPending = ref(null)
const editingPlanReminderState = ref(null)
const landingPlanId = ref('')
const landingPlan = ref(null)
const landingPlanSessionKey = ref('')
onLoad(options => {
  landingPlanId.value = recordReminderPageQuery(options)
})
async function locateLandingPlan() {
  const id = landingPlanId.value || pendingReminderPlanId()
  if (!id || !hasSession()) return
  landingPlanId.value = ''
  clearReminderPlanId()
  try {
    let cursor
    for (let page = 0; page < 40; page += 1) {
      const result = await lifeApi.listLifePlans({ limit: 50, cursor })
      const found = result?.items?.find(item => item.id === id)
      if (found) {
        landingPlan.value = planFromCloud(found)
        landingPlanSessionKey.value = reminderSessionKey()
        selectedDay.value = found.day
        category.value = '全部'
        await loadLifeCloud()
        reminderMessage.value = `已定位到 ${found.day} 的计划`
        return
      }
      cursor = result?.next_cursor
      if (!cursor) break
    }
    reminderMessage.value = '这项计划暂不可查看，已回到计划列表'
  } catch { reminderMessage.value = '暂未能读取目标计划，已回到计划列表' }
}
async function retryPlanReminderBinding() {
  const pending = planReminderPending.value
  if (!pending?.planId || reminderBusy.value) return
  if (!hasSession() || pending.sessionKey !== reminderSessionKey()) { planReminderPending.value = null; return }
  reminderBusy.value = true
  try {
    if (!pending.subscriptionId && pending.registration) {
      const result = await askAndRegisterReminder('before_start', pending.registration.templateId, pending.registration)
      pending.subscriptionId = result.subscriptionId
      pending.registration = null
    }
    await reminderApi.bind(pending.subscriptionId, pending.planId, pending.bindOperationId)
    planReminderPending.value = null
    reminderMessage.value = '提醒已设置'
  } catch (problem) { reminderMessage.value = reminderErrorText(problem) }
  finally { reminderBusy.value = false }
}
async function retryDailyReminderRegistration() {
  const pending = dailyReminderPending.value
  if (!pending || reminderBusy.value) return
  if (!hasSession() || pending.sessionKey !== reminderSessionKey()) { dailyReminderPending.value = null; return }
  reminderBusy.value = true
  try {
    if (!pending.subscriptionId && pending.registration) {
      const result = await askAndRegisterReminder('daily', pending.registration.templateId, pending.registration)
      pending.subscriptionId = result.subscriptionId
      pending.registration = null
    }
    await reminderApi.bind(pending.subscriptionId, pending.planId, pending.bindOperationId)
    dailyReminderPending.value = null
    reminderMessage.value = '提醒已设置'
  } catch (problem) {
    if (problem.code === 'DAILY_WINDOW_PASSED') dailyReminderPending.value = null
    reminderMessage.value = reminderErrorText(problem)
  }
  finally { reminderBusy.value = false }
}
const planSaveLocal = ref(false)
const planLoginError = '未登录，请登录或打开“保存在本机”。'
function onPlanSaveLocalChange(value) {
  planSaveLocal.value = value
  if (value && localError.value === planLoginError) localError.value = ''
}
const planCategoryOpen = ref(false)
const planDraft = ref({ id: '', title: '', category: '生活', date: chinaToday(), time: '', important: false })
const planCategories = computed(() => categories.slice(1))
const mergedDayPlans = computed(() => {
  const local = localPlans.value
    .filter(item => selectedDay.value === today.value ? item.date <= today.value : item.date === selectedDay.value)
    .map(item => ({ ...item, source: item.source || 'local' }))
  return mergeById(cloudDayPlans.value, local)
})
const filteredLocalPlans = computed(() => mergedDayPlans.value.filter(item => category.value === '全部' || (item.category || '生活') === category.value))
const filteredActions = computed(() => ['全部', '求职'].includes(category.value) ? selectedActions.value : [])
const learningProgress = computed(() => learning.value ? Math.min(100, Math.round((learning.value.completed || 0) / Math.max(1, learning.value.target) * 100)) : 0)

/** 完成 / 结束的动作都按已完成样式保留展示。 */
function isActionDone(action) {
  return action?.status === 'completed' || action?.status === 'ended'
}

function actionBelongsToSelectedDay(action) {
  if (!action?.due_on) return false
  if (selectedDay.value === today.value) return action.due_on <= today.value
  return action.due_on === selectedDay.value
}

/** 服务端完成/结束后可能不再返回该动作，本机暂存以便继续展示。 */
const retainedDoneActions = ref([])

const week = computed(() => weekDays(selectedDay.value))
const markedDates = computed(() => collectPlanMarkedDates({
  actions: actions.value,
  historyDates: historyDates.value,
  retainedActions: retainedDoneActions.value,
  localPlans: localPlans.value,
  cloudPlans: calendarCloudPlans.value,
  selectedDayPlans: cloudDayPlans.value,
}))
const selectedActions = computed(() => {
  return actions.value.filter(action => action.status === 'pending' && actionBelongsToSelectedDay(action))
    .sort((a, b) => String(a.due_on || '').localeCompare(String(b.due_on || '')) || String(a.id).localeCompare(String(b.id)))
})
const historicalActions = computed(() => {
  const byId = new Map()
  for (const action of [...actions.value, ...retainedDoneActions.value, ...historyActions.value]) {
    if (action?.id && isActionDone(action) && action.due_on === selectedDay.value) byId.set(action.id, action)
  }
  return [...byId.values()].sort((a, b) => String(a.id).localeCompare(String(b.id)))
})
const filteredHistoricalActions = computed(() => ['全部', '求职'].includes(category.value) ? historicalActions.value : [])
function historyOperationLabel(action) {
  const time = action.status === 'ended' ? action.ended_at : action.completed_at
  return `${action.status === 'ended' ? '已结束' : '已完成'}${time ? ` · ${formatDisplayDateTime(time)}` : ''}`
}
const upcomingActions = computed(() => actions.value.filter(action => action.due_on > today.value).slice(0, 4))
const overdueCount = computed(() => {
  if (weekly.value) return weekly.value.overdue_pending || 0
  return actions.value.filter(action => action.due_on < today.value).length
})
const dueCount = computed(() => {
  if (weekly.value) return weekly.value.pending_due_this_week || 0
  return actions.value.length
})
const progressWidth = computed(() => {
  if (!dueCount.value) return 100
  return Math.max(0, 100 - overdueCount.value / dueCount.value * 100)
})
const listTitle = computed(() => `${Number(selectedDay.value.slice(5, 7))}月${Number(selectedDay.value.slice(8))}日今日事项`)
const monthLabel = computed(() => `${selectedDay.value.slice(0, 7).replace('-', '年')}月`)
let actionLoadGeneration = 0
const actionsLoading = ref(true)
const lifePlansLoading = ref(true)
const dayItemsLoading = computed(() => actionsLoading.value || lifePlansLoading.value || historyLoading.value)
async function load() {
  const generation = ++actionLoadGeneration
  const session = reminderSessionKey()
  actionsLoading.value = hasSession()
  error.value = ''
  loggedIn.value = hasSession()
  today.value = chinaToday()
  if (!loggedIn.value) {
    actions.value = []
    weekly.value = null
    dueDraft.value = {}
    error.value = '请先登录'
    return
  }
  try {
    const [nextActions, review] = await Promise.all([
      coreApi.actions('all'),
      coreApi.weeklyReview(),
    ])
    if (generation !== actionLoadGeneration || session !== reminderSessionKey()) return
    actions.value = Array.isArray(nextActions) ? nextActions : (nextActions?.items || [])
    weekly.value = review
    dueDraft.value = Object.fromEntries(actions.value.map(action => [action.id, action.due_on]))
  } catch (problem) {
    if (generation === actionLoadGeneration && session === reminderSessionKey()) error.value = problem.message
  } finally {
    if (generation === actionLoadGeneration) actionsLoading.value = false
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
        await lifeApi.createHabit(habitToCloudBody({
          title: template.title,
          goal: template.goal,
          icon: template.icon,
          templateId: template.templateId,
        }))
      } catch (problem) {
        if (isHabitTitleConflict(problem)) continue
        if (isFeatureDisabled(problem)) {
          featureDisabled.value = true
          break
        }
        localError.value = describeLifeError(problem)
        return
      }
    }
    if (missing.length) {
      const page = await lifeApi.listHabits()
      const habitItems = Array.isArray(page?.items) ? page.items : Array.isArray(page) ? page : []
      cloudHabits.value = habitItems.map(item => {
        const mapped = habitFromCloud(item)
        const template = habitTemplates.find(row => row.templateId === mapped.templateId || row.title === mapped.title)
        return {
          ...mapped,
          icon: normalizeHabitIcon(mapped.icon || habitIconById.value[mapped.id] || template?.icon || 'ToolHeart'),
        }
      })
    }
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

let lifeLoadGeneration = 0
async function loadLifeCloud() {
  const generation = ++lifeLoadGeneration
  const session = reminderSessionKey()
  lifePlansLoading.value = hasSession()
  if (!hasSession()) {
    cloudHabits.value = []
    cloudDayPlans.value = []
    learningVersion.value = null
    cloudHabitsLoadOk.value = false
    return
  }
  try {
    const weekStart = weekDays(chinaToday())[0]
    const [habitPage, planItems, weekly] = await Promise.all([
      lifeApi.listHabits(),
      listLifePlansForDay(selectedDay.value),
      lifeApi.getWeeklyLearning(weekStart),
    ])
    if (generation !== lifeLoadGeneration || session !== reminderSessionKey()) return
    const habitItems = Array.isArray(habitPage?.items) ? habitPage.items : Array.isArray(habitPage) ? habitPage : []
    cloudHabits.value = habitItems.map(item => {
      const mapped = habitFromCloud(item)
      const template = habitTemplates.find(row => row.templateId === mapped.templateId || row.title === mapped.title)
      const localMatch = localHabits.value.find(row => row.id === mapped.id)
      return {
        ...mapped,
        icon: normalizeHabitIcon(
          mapped.icon
          || habitIconById.value[mapped.id]
          || localMatch?.icon
          || template?.icon
          || 'ToolHeart',
        ),
      }
    })
    cloudHabitsLoadOk.value = true
    cloudDayPlans.value = planItems.map(planFromCloud)
    const cloudLearning = weeklyLearningFromCloud(weekly, weekStart)
    if (cloudLearning) {
      learning.value = cloudLearning
      learningVersion.value = cloudLearning.version
      learningSaveLocal.value = false
    } else if (!learning.value || learning.value.source === 'cloud') {
      const saved = readWeeklyLearning()
      learning.value = saved.value?.weekStart === weekStart ? { ...saved.value, source: 'local' } : null
      learningVersion.value = null
    }
    await ensureCloudHabitDefaults()
  } catch (problem) {
    if (generation !== lifeLoadGeneration || session !== reminderSessionKey()) return
    cloudHabitsLoadOk.value = false
    localError.value = describeLifeError(problem)
  } finally {
    if (generation === lifeLoadGeneration) lifePlansLoading.value = false
  }
}

let calendarLoadGeneration = 0
async function loadCalendarCloudPlans() {
  const generation = ++calendarLoadGeneration
  const session = reminderSessionKey()
  calendarMarksError.value = ''
  if (!hasSession()) { calendarCloudPlans.value = []; return }
  calendarCloudPlans.value = []
  try {
    const collected = []
    let cursor
    do {
      const page = await lifeApi.listLifePlans({ limit: 50, cursor })
      if (generation !== calendarLoadGeneration || session !== reminderSessionKey()) return
      collected.push(...(page?.items || []).map(planFromCloud))
      cursor = page?.next_cursor
    } while (cursor)
    if (generation === calendarLoadGeneration && session === reminderSessionKey()) calendarCloudPlans.value = collected
  } catch {
    if (generation === calendarLoadGeneration && session === reminderSessionKey()) calendarMarksError.value = '云端日期标记暂未读全，请重试'
  }
}

onShow(async () => {
  actionsLoading.value = hasSession()
  lifePlansLoading.value = hasSession()
  const nextSession = reminderSessionKey()
  loggedIn.value = hasSession()
  error.value = loggedIn.value ? '' : '请先登录'
  ++calendarLoadGeneration
  calendarCloudPlans.value = []
  calendarMarksError.value = ''
  cloudDayPlans.value = []
  cloudHabits.value = []
  actions.value = []
  weekly.value = null
  retainedDoneActions.value = []
  if (calendarSession !== nextSession) {
    localPlans.value = []
    localHabits.value = []
  }
  calendarSession = nextSession
  calendarVisibleMonth.value = selectedDay.value.slice(0, 7)
  loadActionMarks()
  loadActionHistory()
  landingPlanId.value = pendingReminderPlanId() || landingPlanId.value
  if (landingPlanSessionKey.value !== reminderSessionKey()) landingPlan.value = null
  if (planReminderPending.value?.sessionKey !== reminderSessionKey()) planReminderPending.value = null
  if (dailyReminderPending.value?.sessionKey !== reminderSessionKey()) dailyReminderPending.value = null
  reminderMessage.value = ''
  reminderState.value = null
  if (hasSession()) {
    try { reminderState.value = await reminderApi.get() }
    catch { /* The reminder settings page explains service availability. */ }
  }
  if (nextSession !== reminderSessionKey()) return
  load()
  loadHabitIconMap()
  const local = readLifeTools()
  localPlans.value = local.plans
  localHabits.value = local.habits.map(item => ({ ...item, icon: normalizeHabitIcon(item.icon), source: 'local' }))
  localError.value = local.error
  const draftSaved = readHabitCheckDrafts()
  habitCheckDrafts.value = normalizeHabitCheckDrafts(draftSaved.drafts)
  if (draftSaved.error) localError.value = draftSaved.error
  const saved = readWeeklyLearning()
  learning.value = saved.value?.weekStart === weekDays(chinaToday())[0] ? { ...saved.value, source: 'local' } : null
  if (saved.error) localError.value = saved.error
  await loadLifeCloud()
  if (nextSession !== reminderSessionKey()) return
  loadCalendarCloudPlans()
  await locateLandingPlan()
  if (hasSession()) await absorbAndSyncHabitChecks()
})
onHide(() => { rescheduleAction.value = null; rescheduleDate.value = ''; actions.value = []; dueDraft.value = {}; landingPlan.value = null; historyDates.value = []; historyActions.value = []; calendarCloudPlans.value = []; calendarMarksError.value = ''; cloudDayPlans.value = []; retainedDoneActions.value = []; ++marksGeneration; ++historyGeneration; ++calendarLoadGeneration; ++actionLoadGeneration; ++lifeLoadGeneration })

function moveWeek(days) {
  const date = new Date(`${selectedDay.value}T12:00:00`)
  date.setDate(date.getDate() + days)
  selectedDay.value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

watch(selectedDay, () => {
  loadLifeCloud()
  if (calendarSession !== reminderSessionKey()) { calendarSession = reminderSessionKey(); historyDates.value = []; historyActions.value = []; retainedDoneActions.value = [] }
  loadActionMarks(selectedDay.value.slice(0, 7))
  loadActionHistory()
})

function hasActionOn(day) {
  return markedDates.value.includes(day)
}

function openCard(action) {
  uni.navigateTo({ url: `/pages/cards/index?id=${action.card_id}` })
}

function createCard() {
  uni.navigateTo({ url: '/pages/cards/index?create=1' })
}

function openLocalPlan(item = null) {
  planReminderPending.value = null
  editingPlanReminderState.value = null
  planDraft.value = item
    ? { id: item.id, title: item.title || '', category: item.category || '生活', date: item.date || selectedDay.value, time: item.time || '', important: Boolean(item.important), done: Boolean(item.done), version: item.version, source: item.source }
    : { id: '', title: '', category: '生活', date: selectedDay.value, time: '', important: false, done: false }
  planSaveLocal.value = item?.source === 'local'
  planCategoryOpen.value = false
  featureDisabled.value = false
  localError.value = ''
  planEditing.value = true
  if (item?.source === 'cloud' && item.id && hasSession()) {
    reminderApi.get(item.id).then(state => {
      if (planEditing.value && planDraft.value.id === item.id) editingPlanReminderState.value = state
    }).catch(() => { /* 提醒状态不可用时仍可编辑和保存事项 */ })
  }
}
function closeLocalPlan() {
  planTimePicking.value = false
  if (!planReminderPending.value?.planId) planReminderPending.value = null
  planCategoryOpen.value = false
  planEditing.value = false
  localError.value = ''
}
function togglePlanCategory() {
  planCategoryOpen.value = !planCategoryOpen.value
}
function choosePlanCategory(value) {
  planDraft.value.category = value
  planCategoryOpen.value = false
}
async function saveLocalPlan(reminderKind = reminderKindOnPlanSave(planDraft.value, {
  saveLocal: planSaveLocal.value, state: editingPlanReminderState.value, miniProgram: isMiniProgram,
})) {
  if (busyLife.value) return
  const withReminder = reminderKind === 'before_start'
  if (!withReminder) planReminderPending.value = null
  const title = planDraft.value.title?.trim() || ''
  const date = planDraft.value.date
  const categoryValue = planDraft.value.category || '生活'
  const time = planDraft.value.time || ''
  const important = Boolean(planDraft.value.important)
  if (!title || title.length > 80) { localError.value = '请填写不超过80字的想完成的事情'; return }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { localError.value = '请选择计划日期'; return }
  const gate = requireCloudOrLocal({ saveLocal: planSaveLocal.value })
  if (!gate.ok) { localError.value = planLoginError; return }
  if (withReminder && (gate.mode === 'local' || planDraft.value.source === 'local' || !hasFutureReminderStart(date, time) || !isMiniProgram)) {
    localError.value = '请使用微信小程序保存云端计划，并设置尚未开始的时间'
    return
  }
  if (withReminder && planDraft.value.source === 'cloud' && planDraft.value.id && !['not_subscribed', 'needs_subscription'].includes(editingPlanReminderState.value?.plan_status)) {
    localError.value = '请先确认这项计划的提醒状态'
    return
  }
  if (gate.mode === 'local' || planDraft.value.source === 'local') {
    if (important) {
      const importantCount = localPlans.value.filter(item => item.date === date && item.important && item.id !== planDraft.value.id).length
      if (importantCount >= 3) { localError.value = '一天先安排三件重要的事就好，可以取消勾选后保存'; return }
    }
    const previous = localPlans.value.find(item => item.id === planDraft.value.id)
    const entry = previous
      ? { ...previous, title, category: categoryValue, date, time, important, source: 'local' }
      : { id: makeId(), title, category: categoryValue, date, time, important, done: false, source: 'local' }
    const next = previous
      ? localPlans.value.map(item => item.id === entry.id ? entry : item)
      : [entry, ...localPlans.value]
    if (saveLocal(next, localHabits.value)) {
      selectedDay.value = date
      closeLocalPlan()
      uni.showToast({ title: '事项已保存', icon: 'success' })
    }
    return
  }
  busyLife.value = true
  localError.value = ''
  featureDisabled.value = false
  try {
    const draftKey = JSON.stringify([planDraft.value.id, title, date, time, categoryValue, important])
    if (planReminderPending.value?.draftKey !== draftKey) planReminderPending.value = null
    if (dailyReminderPending.value?.draftKey !== draftKey) dailyReminderPending.value = null
    if (reminderKind === 'daily' && !dailyReminderPending.value?.subscriptionId && !dailyReminderPending.value?.registration) {
      try {
        const permission = await askAndRegisterReminder('daily', reminderState.value?.template_id)
        if (permission.accepted) dailyReminderPending.value = { draftKey, subscriptionId: permission.subscriptionId, saveOperationId: createOperationId(), bindOperationId: createOperationId(), sessionKey: reminderSessionKey() }
      } catch (problem) {
        if (problem.reminderPending) dailyReminderPending.value = { draftKey, registration: problem.reminderPending, saveOperationId: createOperationId(), bindOperationId: createOperationId(), sessionKey: reminderSessionKey() }
      }
    }
    if (withReminder && !planReminderPending.value?.subscriptionId) {
      try {
        const permission = await askAndRegisterReminder('before_start', reminderState.value?.template_id, planReminderPending.value?.registration || {})
        if (permission.accepted) {
          const previous = planReminderPending.value
          planReminderPending.value = { draftKey, subscriptionId: permission.subscriptionId, saveOperationId: previous?.saveOperationId || createOperationId(), bindOperationId: previous?.bindOperationId || createOperationId(), sessionKey: reminderSessionKey() }
        }
      } catch (problem) {
        if (problem.reminderPending) planReminderPending.value = {
          draftKey, registration: problem.reminderPending, saveOperationId: planReminderPending.value?.saveOperationId || createOperationId(), bindOperationId: planReminderPending.value?.bindOperationId || createOperationId(), sessionKey: reminderSessionKey(),
        }
      }
    }
    const draft = {
      ...planDraft.value,
      day: date,
      date,
      title,
      category: categoryValue,
      time,
      important,
      done: Boolean(planDraft.value.done),
    }
    const withSchedule = lifeCapabilities.planSchedule !== false
    const run = async payload => {
      if (draft.source === 'cloud' && draft.id) {
        return lifeApi.updateLifePlan(draft.id, draft.version, payload, planReminderPending.value?.saveOperationId || dailyReminderPending.value?.saveOperationId)
      }
      return lifeApi.createLifePlan(payload, planReminderPending.value?.saveOperationId || dailyReminderPending.value?.saveOperationId)
    }
    let saved
    let schedulePersisted = withSchedule
    try {
      saved = await run(planToCloudBody(draft, { includeSchedule: withSchedule }))
      if (withSchedule) lifeCapabilities.planSchedule = true
      schedulePersisted = withSchedule && planScheduleEchoed(saved, draft)
    } catch (problem) {
      if (withSchedule && !planReminderPending.value && !dailyReminderPending.value && isUnknownPlanFieldError(problem)) {
        lifeCapabilities.planSchedule = false
        schedulePersisted = false
        saved = await run(planToCloudBody(draft, { includeSchedule: false }))
      } else {
        throw problem
      }
    }
    if (isProcessingResult(saved)) {
      throw Object.assign(new Error(saved.message || '提交结果确认中，请保留原操作 ID 查询或重试'), {
        code: 'OPERATION_PROCESSING',
        operationId: saved.operation_id || saved.id,
      })
    }
    if (reminderKind === 'daily' && dailyReminderPending.value) {
      const planId = saved?.id || saved?.value?.id || draft.id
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
      const planId = saved?.id || saved?.value?.id || draft.id
      if (!planId) {
        planReminderPending.value = null
      } else {
        try {
          await reminderApi.bind(planReminderPending.value.subscriptionId, planId, planReminderPending.value.bindOperationId)
          planReminderPending.value = null
        } catch (problem) {
          planReminderPending.value.planId = planId
        }
      }
    }
    if (planReminderPending.value?.registration) {
      planReminderPending.value.planId = saved?.id || saved?.value?.id || draft.id
    }
    selectedDay.value = date
    await loadLifeCloud()
    loadCalendarCloudPlans()
    closeLocalPlan()
    const toast = schedulePersisted || (!time && !important)
      ? '事项已保存'
      : '事项已保存（时间/重要暂仅本机）'
    uni.showToast({ title: toast, icon: schedulePersisted || (!time && !important) ? 'success' : 'none' })
  } catch (problem) {
    if (isFeatureDisabled(problem)) featureDisabled.value = true
    localError.value = describeLifeError(problem)
  } finally {
    busyLife.value = false
  }
}
function saveLocal(plans, habits) { const problem = writeLifeTools({ plans, habits }); localError.value = problem; if (!problem) { localPlans.value = plans; localHabits.value = habits.map(item => ({ ...item, source: 'local' })) }; return !problem }
async function finishLocal(item) {
  if (item.source === 'cloud') {
    busyLife.value = true
    try {
      await lifeApi.updateLifePlan(item.id, item.version, {
        day: item.date || item.day,
        title: item.title,
        category: item.category || '生活',
        done: !item.done,
      })
      await loadLifeCloud()
    } catch (problem) {
      localError.value = describeLifeError(problem)
    } finally {
      busyLife.value = false
    }
    return
  }
  saveLocal(localPlans.value.map(plan => plan.id === item.id ? { ...plan, done: !plan.done } : plan), localHabits.value)
}
async function toggleLocalHabit(item) {
  if (item.source === 'cloud') {
    const day = today.value
    const checked = habitCheckedDays(item).includes(day)
    if (!hasSession()) {
      queueHabitCheckOffline(item, day, checked)
      return
    }
    busyLife.value = true
    try {
      if (checked) await lifeApi.uncheckHabit(item.id, day, item.version)
      else await lifeApi.checkHabit(item.id, day, item.version)
      clearHabitCheckDraftDay(item.id, day)
      await loadLifeCloud()
    } catch (problem) {
      if (isFeatureDisabled(problem) || isLikelyOfflineHabitError(problem)) {
        if (isFeatureDisabled(problem)) featureDisabled.value = true
        queueHabitCheckOffline(item, day, checked)
      } else {
        localError.value = describeLifeError(problem)
      }
    } finally {
      busyLife.value = false
    }
    return
  }
  saveLocal(localPlans.value, localHabits.value.map(habit => habit.id === item.id ? toggleHabitDate(habit, today.value) : habit))
}
async function chooseHabitLocalSave(tile) {
  const choice = await promptHabitSaveDestination()
  if (choice === 'login') {
    uni.navigateTo({ url: '/pages/login/index' })
    return
  }
  if (choice !== 'local') return
  saveLocal(localPlans.value, [...localHabits.value, {
    id: makeId(),
    templateId: tile.id || tile.templateId,
    title: tile.title,
    goal: tile.goal,
    icon: normalizeHabitIcon(tile.icon),
    logs: [today.value],
    lastChecked: today.value,
    source: 'local',
  }])
}

async function toggleHabitTemplate(tile) {
  if (tile.record) {
    await toggleLocalHabit(tile.record)
    return
  }
  if (!hasSession()) {
    await chooseHabitLocalSave(tile)
    return
  }
  busyLife.value = true
  try {
    const templateId = tile.id || tile.templateId
    let existingId = ''
    try {
      await lifeApi.createHabit(habitToCloudBody({
        title: tile.title,
        goal: tile.goal,
        templateId,
        icon: tile.icon,
      }))
    } catch (problem) {
      if (!isHabitTitleConflict(problem)) throw problem
      existingId = problem.existingId || ''
    }
    await loadLifeCloud()
    const record = (existingId && cloudHabits.value.find(item => item.id === existingId))
      || cloudHabits.value.find(item => item.templateId === templateId || item.title === tile.title)
    if (!record) {
      localError.value = describeLifeError({ code: 'HABIT_TITLE_CONFLICT' })
      return
    }
    if (!habitLogs(record).includes(today.value)) {
      await lifeApi.checkHabit(record.id, today.value, record.version)
    }
    await loadLifeCloud()
  } catch (problem) {
    if (isFeatureDisabled(problem)) {
      featureDisabled.value = true
      await chooseHabitLocalSave(tile)
    }
    localError.value = describeLifeError(problem)
  } finally {
    busyLife.value = false
  }
}
function startLearning() {
  learningDraft.value = learning.value ? { ...learning.value } : { title: '', detail: '', target: 4, completed: 0 }
  learningSaveLocal.value = learning.value?.source === 'local'
  featureDisabled.value = false
  localError.value = ''
  learningEditing.value = true
}
function closeLearning() {
  learningEditing.value = false
  localError.value = ''
}
async function saveLearning() {
  if (busyLife.value) return
  const title = learningDraft.value.title?.trim()
  const target = Number(learningDraft.value.target)
  if (!title || !Number.isInteger(target) || target < 1 || target > 30) { localError.value = '请填写学习内容和 1 至 30 次的计划'; return }
  const weekStart = weekDays(chinaToday())[0]
  const gate = requireCloudOrLocal({ saveLocal: learningSaveLocal.value })
  if (!gate.ok) { localError.value = gate.message; return }
  if (gate.mode === 'local' || learning.value?.source === 'local') {
    const next = { weekStart, title: title.slice(0, 100), detail: (learningDraft.value.detail || '').trim().slice(0, 200), target, completed: Math.min(target, learningDraft.value.completed || 0), source: 'local' }
    const problem = writeWeeklyLearning(next)
    localError.value = problem
    if (!problem) { learning.value = next; learningEditing.value = false }
    return
  }
  busyLife.value = true
  localError.value = ''
  featureDisabled.value = false
  try {
    const saved = await lifeApi.saveWeeklyLearning(weekStart, {
      title: title.slice(0, 100),
      detail: (learningDraft.value.detail || '').trim().slice(0, 200) || null,
      target,
    }, learningVersion.value || undefined)
    const cloudLearning = weeklyLearningFromCloud(saved, weekStart)
    if (!cloudLearning) throw new Error('学习计划已提交，但返回内容无法解析，请下拉刷新后查看')
    learning.value = cloudLearning
    learningVersion.value = cloudLearning.version
    learningEditing.value = false
  } catch (problem) {
    if (isFeatureDisabled(problem)) featureDisabled.value = true
    localError.value = describeLifeError(problem)
  } finally {
    busyLife.value = false
  }
}
async function finishLearning() {
  if (!learning.value || learning.value.completed >= learning.value.target || busyLife.value) return
  if (learning.value.source !== 'cloud') {
    const next = { ...learning.value, completed: learning.value.completed + 1 }
    const problem = writeWeeklyLearning(next)
    localError.value = problem
    if (!problem) learning.value = next
    return
  }
  busyLife.value = true
  try {
    const saved = await lifeApi.completeWeeklyLearning(learning.value.weekStart, learningVersion.value)
    const cloudLearning = weeklyLearningFromCloud(saved, learning.value.weekStart)
    if (!cloudLearning) throw new Error('完成次数已提交，但返回内容无法解析，请下拉刷新后查看')
    learning.value = cloudLearning
    learningVersion.value = cloudLearning.version
  } catch (problem) {
    localError.value = describeLifeError(problem)
  } finally {
    busyLife.value = false
  }
}

function rememberDoneAction(action, status) {
  if (!action?.id) return
  const done = { ...action, status }
  retainedDoneActions.value = [
    ...retainedDoneActions.value.filter(item => item.id !== action.id),
    done,
  ]
  actions.value = actions.value.map(item => (item.id === action.id ? done : item))
}

async function command(action, kind) {
  if (busyId.value) return
  busyId.value = action.id
  error.value = ''
  try {
    const key = `${action.id}:${kind}`
    if (!pendingOperations.has(key)) {
      const card = await coreApi.card(action.card_id)
      if (isTerminalStatus(card.status) && kind === 'reschedule') {
        error.value = terminalActionMessage('ACTION_NOT_ALLOWED_IN_TERMINAL')
        busyId.value = ''
        return
      }
      pendingOperations.set(key, {
        id: createOperationId(),
        cardVersion: card.version,
        actionVersion: action.version,
        dueOn: dueDraft.value[action.id],
      })
    }
    const pending = pendingOperations.get(key)
    lastOperationId.value = pending.id
    if (kind === 'complete') await coreApi.completeAction(action.id, pending.cardVersion, pending.id)
    else if (kind === 'end') await coreApi.endAction(action.id, pending.cardVersion, '用户结束', pending.id)
    else await coreApi.reschedule(action.id, pending.cardVersion, pending.actionVersion, pending.dueOn, pending.id)
    pendingOperations.delete(key)
    lastOperationId.value = ''
    if (kind === 'complete' || kind === 'end') {
      rememberDoneAction(action, kind === 'end' ? 'ended' : 'completed')
      openDueActionId.value = openDueActionId.value === action.id ? '' : openDueActionId.value
    }
    await load()
    return true
  } catch (problem) {
    if (problem?.code === 'VERSION_CONFLICT') pendingOperations.delete(`${action.id}:${kind}`)
    if (problem?.code === 'ACTION_NOT_ALLOWED_IN_TERMINAL') error.value = terminalActionMessage(problem.code)
    else if (problem?.code === 'VERSION_CONFLICT') error.value = '动作已变化，请核对最新内容后重试；输入仍保留'
    else if (problem?.code === 'OPERATION_PROCESSING') error.value = problem.message
    else error.value = problem.message
  } finally {
    busyId.value = ''
  }
}

async function refreshLastOperation() {
  if (!lastOperationId.value) return
  try {
    const result = await coreApi.operation(lastOperationId.value)
    if (result.status === 'completed') {
      lastOperationId.value = ''
      await load()
    } else {
      error.value = '原操作仍在确认中，请稍后用原操作 ID 重试'
    }
  } catch (problem) {
    error.value = problem.message
  }
}
</script>

<template src="../../themes/shared/pages/followups.html"></template>

<style scoped src="../../themes/default/v1/pages/followups.css"></style>
<style scoped src="../../themes/moon/v1/pages/followups.css"></style>
<style scoped src="../../themes/sunny/v1/pages/followups.css"></style>
<style scoped src="../../themes/sea/v1/pages/followups.css"></style>
