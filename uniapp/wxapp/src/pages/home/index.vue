<script setup>
import GuideOverlay from '../../components/GuideOverlay.vue'
import { useGuide, showDemo, startGuide } from '../../lib/guide.js'
const { current: guideStep, target: guideTarget, above: guideAbove } = useGuide('home')
import { themeClass, moonActive } from '../../themes/runtime.js'
import BottomNav from '../../components/BottomNav.vue'
import { onShow as onBottomNavShow } from '@dcloudio/uni-app'
import { arriveAt } from '../../themes/sea/v1/rail.js'
onBottomNavShow(() => {
  uni.hideTabBar({ animation: false })
  arriveAt('home')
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
import { onShow, onHide } from '@dcloudio/uni-app'
import { coreApi } from '../../lib/core-api.js'
import { createOperationId, hasSession, getSession } from '../../lib/request.js'
import { FILTER_HANDOFF_KEY, filtersForHomeMetric } from '../../lib/cards-filter.js'
import { makeId } from '../../platform.js'
import { readTodayMood, writeTodayMood, readMoodJournal, writeMoodJournal, readLifeTools } from '../../store.js'
import { greetingForShanghaiHour, moodChoices, defaultMoodNote } from '../../domain.js'
import { lifeApi, describeLifeError, isFeatureDisabled, moodWriteVersion, planFromCloud } from '../../lib/life-api.js'
import { listLifePlansForDay, mergeById } from '../../lib/life-sync.js'
import Icon from '../../components/Icon.vue'
import FeatureDisabledBanner from '../../components/FeatureDisabledBanner.vue'

function isAutoMoodNote(note) {
  const text = String(note || '').trim()
  if (!text) return true
  return moodChoices.some(value => defaultMoodNote(value) === text)
}

/** 首页未写文案时补默认日记；已有手写内容则保留。 */
function resolveHomeMoodNote(day, moodValue, existingNote = '') {
  const current = String(existingNote || '').trim()
  if (!current || isAutoMoodNote(current)) return defaultMoodNote(moodValue)
  return current
}

function persistLocalMoodJournal(day, moodValue, note) {
  const { records, error: readError } = readMoodJournal()
  if (readError) return readError
  const rest = records.filter(item => item.date !== day)
  if (!moodValue) return writeMoodJournal(rest)
  const previous = records.find(item => item.date === day)
  const next = {
    id: previous?.id && !String(previous.id).startsWith('cloud:') ? previous.id : makeId(),
    date: day,
    mood: moodValue,
    note: note || defaultMoodNote(moodValue),
    credit: previous?.credit || '',
    source: 'local',
  }
  return writeMoodJournal([next, ...rest])
}

function chinaToday() {
  const now = new Date()
  const shifted = new Date(now.getTime() + 8 * 3600 * 1000)
  return shifted.toISOString().slice(0, 10)
}

const showGuide = ref(false)
watch(guideStep, n => { if (n < 0) checkGuide() })
function checkGuide() {
  try { showGuide.value = !uni.getStorageSync('gap_guide_seen') }
  catch { showGuide.value = true }
}

const dashboard = ref(null)
const weekly = ref(null)
const pending = ref([])
const dayPlans = ref([])
const error = ref('')
const today = ref(chinaToday())
const shanghaiHour = () => (new Date().getUTCHours() + 8) % 24
const greeting = ref(greetingForShanghaiHour(shanghaiHour()))
const greetingIconPath = computed(() => ({
  sun: '/static/icons/sun-home.png',
  sunset: '/static/icons/sunset-home.png',
  moon: '/static/icons/moon-home.png',
})[greeting.value.icon])
let clockTimer = null
const busyId = ref('')
const pendingOperations = new Map()
const dayParts = computed(() => {
  const date = new Date(`${today.value}T12:00:00+08:00`)
  return {
    date: `${Number(today.value.slice(5, 7))}月${Number(today.value.slice(8))}日`,
    weekday: `星期${'日一二三四五六'[date.getUTCDay()]}`,
  }
})
/** 未完成的投递动作：今天到期或已逾期。 */
const unfinishedActions = computed(() => (
  pending.value.filter(action => action.status === 'pending' && action.due_on <= today.value)
))
/** 当天未完成的生活事项（云端 + 本机）。 */
const unfinishedDayPlans = computed(() => (
  dayPlans.value.filter(item => item?.date === today.value && !item.done)
))
/** 今日计划卡片：动作 + 当天所有未完成事项。 */
const todayPlanCount = computed(() => unfinishedActions.value.length + unfinishedDayPlans.value.length)
const todayActions = computed(() => unfinishedActions.value.slice(0, 4))
const pendingCount = computed(() => todayPlanCount.value)
const overviewLoading = ref(true)
const overviewNumbers = ref([0, 0, 0, 0])
let overviewTimer = null
let loadGeneration = 0
let homeVisible = false
function stopOverviewAnimation() {
  if (overviewTimer) clearInterval(overviewTimer)
  overviewTimer = null
}
watch(() => [overviewLoading.value, dashboard.value, todayPlanCount.value], () => {
  stopOverviewAnimation()
  overviewNumbers.value = [0, 0, 0, 0]
  if (!homeVisible || overviewLoading.value || !dashboard.value) return
  const targets = [todayPlanCount.value, dashboard.value.active_cards, dashboard.value.new_this_week, dashboard.value.updated_this_week]
    .map(value => Math.max(0, Math.floor(Number(value) || 0)))
  // H5 respects reduced-motion preferences; native platforms use the same short animation.
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    overviewNumbers.value = targets
    return
  }
  const started = Date.now()
  overviewTimer = setInterval(() => {
    const progress = Math.min(1, (Date.now() - started) / 800)
    const eased = 1 - Math.pow(1 - progress, 3)
    overviewNumbers.value = targets.map(value => Math.floor(value * eased))
    if (progress === 1) stopOverviewAnimation()
  }, 32)
})
const moodOptions = [
  { value: 'happy', icon: '/static/icons/mood-happy.png', label: '开心' },
  { value: 'good', icon: '/static/icons/mood-good.png', label: '不错' },
  { value: 'calm', icon: '/static/icons/mood-calm.png', label: '平静' },
  { value: 'low', icon: '/static/icons/mood-low.png', label: '低落' },
  { value: 'tired', icon: '/static/icons/mood-tired.png', label: '疲惫' },
]
const mood = ref('')
const moodNote = ref('')
const moodError = ref('')
const moodFeatureDisabled = ref(false)
const moodVersion = ref(null)
const moodBusy = ref(false)

async function loadMood() {
  const day = today.value
  const saved = readTodayMood(day)
  mood.value = saved.value
  moodError.value = saved.error
  const localEntry = (readMoodJournal().records || []).find(item => item.date === day)
  moodNote.value = localEntry?.note || ''
  if (!hasSession()) {
    moodVersion.value = null
    return
  }
  try {
    const cloud = await lifeApi.getMood(day)
    // Placeholder GET (no DB row) returns version 1 without created_at — do not send If-Match.
    moodVersion.value = moodWriteVersion(cloud) ?? null
    if (cloud?.value) mood.value = cloud.value
    if (typeof cloud?.note === 'string') moodNote.value = cloud.note
  } catch {
    /* keep local */
  }
}

async function chooseMood(value) {
  if (moodBusy.value) return
  const day = today.value
  const next = mood.value === value ? '' : value
  const note = next ? resolveHomeMoodNote(day, next, moodNote.value) : ''

  const localError = writeTodayMood(day, next) || persistLocalMoodJournal(day, next, note)
  moodError.value = localError
  if (localError) return
  mood.value = next
  moodNote.value = note
  if (!hasSession()) return
  moodBusy.value = true
  moodFeatureDisabled.value = false
  try {
    if (next) {
      const saved = await lifeApi.setMood(day, { value: next, note }, moodVersion.value || undefined)
      moodVersion.value = moodWriteVersion(saved) ?? saved?.version ?? moodVersion.value
      if (typeof saved?.note === 'string') moodNote.value = saved.note
    } else if (moodVersion.value) {
      const cleared = await lifeApi.clearMood(day, moodVersion.value)
      moodVersion.value = moodWriteVersion(cleared) ?? null
      moodNote.value = ''
    }
  } catch (problem) {
    if (isFeatureDisabled(problem)) moodFeatureDisabled.value = true
    moodError.value = describeLifeError(problem)
  } finally {
    moodBusy.value = false
  }
}

async function loadDayPlans() {
  const day = today.value
  const local = (readLifeTools().plans || [])
    .filter(item => item?.date === day)
    .map(item => ({ ...item, source: item.source || 'local' }))
  if (!hasSession()) {
    dayPlans.value = local
    return
  }
  try {
    const cloud = (await listLifePlansForDay(day)).map(planFromCloud)
    dayPlans.value = mergeById(cloud, local)
  } catch {
    dayPlans.value = local
  }
}

async function load() {
  const generation = ++loadGeneration
  const identity = getSession()?.user_id || getSession()?.access_token
  const isCurrent = () => generation === loadGeneration && homeVisible
    && identity === (getSession()?.user_id || getSession()?.access_token)
  overviewLoading.value = true
  stopOverviewAnimation()
  overviewNumbers.value = [0, 0, 0, 0]
  error.value = ''
  today.value = chinaToday()
  if (!hasSession()) {
    dashboard.value = null
    weekly.value = null
    pending.value = []
    await loadDayPlans()
    if (!isCurrent()) return
    error.value = '请先登录'
    overviewLoading.value = false
    return
  }
  try {
    const [summary, review, actions] = await Promise.all([
      coreApi.dashboard(),
      coreApi.weeklyReview(),
      coreApi.actions('all'),
      loadDayPlans(),
    ])
    if (!isCurrent()) return
    dashboard.value = summary
    weekly.value = review
    pending.value = Array.isArray(actions) ? actions : (actions?.items || [])
  } catch (problem) {
    if (!isCurrent()) return
    dashboard.value = null
    error.value = problem.message
    await loadDayPlans()
  } finally {
    if (isCurrent()) overviewLoading.value = false
  }
}

function refreshClock(reloadOnDayChange = true) {
  const nextDay = chinaToday()
  const dayChanged = nextDay !== today.value
  today.value = nextDay
  greeting.value = greetingForShanghaiHour(shanghaiHour())
  if (dayChanged && reloadOnDayChange) {
    loadMood()
    load()
  }
}

function scheduleClockTick() {
  const delay = 60_000 - Date.now() % 60_000 + 50
  clockTimer = setTimeout(() => {
    refreshClock()
    scheduleClockTick()
  }, delay)
}

onShow(() => {
  checkGuide()
  homeVisible = true
  dashboard.value = null
  weekly.value = null
  pending.value = []
  dayPlans.value = []
  refreshClock(false)
  load()
  loadMood()
  if (clockTimer) clearTimeout(clockTimer)
  scheduleClockTick()
})
onHide(() => {
  homeVisible = false
  loadGeneration += 1
  stopOverviewAnimation()
  if (clockTimer) clearTimeout(clockTimer)
  clockTimer = null
  dashboard.value = null
  weekly.value = null
  pending.value = []
  dayPlans.value = []
})

function goTab(path) {
  if (path === 'cards') uni.navigateTo({ url: '/pages/cards/index' })
  else uni.switchTab({ url: `/pages/${path}/index` })
}

function openCards(metric) {
  const next = filtersForHomeMetric(metric, weekly.value)
  try { uni.setStorageSync(FILTER_HANDOFF_KEY, next) }
  catch { uni.showToast({ title: '筛选条件未保存，请在列表中筛选', icon: 'none' }) }
  goTab('cards')
}

function openFollowups() {
  goTab('followups')
}

function openNotices() {
  uni.navigateTo({ url: '/pages/recovery/index' })
}

function scrollToMood() {
  uni.pageScrollTo({ selector: '#home-mood', duration: 300 })
}

function openAction(action) {
  uni.navigateTo({ url: `/pages/cards/index?id=${action.card_id}` })
}

function createCard() {
  uni.navigateTo({ url: '/pages/cards/index?create=1' })
}

async function completeAction(action) {
  if (busyId.value) return
  busyId.value = action.id
  error.value = ''
  try {
    const operation = pendingOperations.get(action.id) || { id: createOperationId(), cardVersion: (await coreApi.card(action.card_id)).version }
    pendingOperations.set(action.id, operation)
    await coreApi.completeAction(action.id, operation.cardVersion, operation.id)
    pendingOperations.delete(action.id)
    await load()
  } catch (problem) {
    if (problem?.code === 'VERSION_CONFLICT') pendingOperations.delete(action.id)
    error.value = problem?.message || '完成失败，请稍后重试'
  } finally {
    busyId.value = ''
  }
}

function goLogin() {
  uni.navigateTo({ url: '/pages/login/index' })
}

</script>

<template src="../../themes/shared/pages/home.html"></template>

<style scoped src="../../themes/default/v1/pages/home.css"></style>
<style scoped src="../../themes/moon/v1/pages/home.css"></style>
<style scoped src="../../themes/sunny/v1/pages/home.css"></style>
<style scoped src="../../themes/sea/v1/pages/home.css"></style>

<style scoped src="../../themes/default/v1/pages/home-2.css"></style>
<style scoped src="../../themes/moon/v1/pages/home-2.css"></style>
<style scoped src="../../themes/sunny/v1/pages/home-2.css"></style>
<style scoped src="../../themes/sea/v1/pages/home-2.css"></style>
