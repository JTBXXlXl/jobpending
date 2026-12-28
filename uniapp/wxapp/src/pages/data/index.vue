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

import { ref } from 'vue'
import { onShow, onHide } from '@dcloudio/uni-app'
import { m3, createOperationId, hasSession } from '../../lib/request.js'
import { formatDisplayDateTime } from '../../lib/datetime-display.js'
import { lifeApi, describeLifeError } from '../../lib/life-api.js'
import { buildLifeImportBody, collectConflictDecisions, pollOperation } from '../../lib/life-sync.js'
import { readLifeTools, readWeeklyLearning, readCareerStories, readSkillGoals } from '../../store.js'
import Icon from '../../components/Icon.vue'

const busy = ref(false)
const error = ref('')
const ticket = ref(null)
const deletedCount = ref(0)
const exportOperationId = ref('')
const loggedIn = ref(false)
const lifeTicket = ref(null)
const lifeExportOperationId = ref('')
const importOpen = ref(false)
const importPreview = ref(null)
const importBusy = ref(false)
const importStats = ref(null)
const importError = ref('')
const importBatchId = ref('')
const importSnapshot = ref('')
const importCommitOperationId = ref('')
const importDecisions = ref([])

function message(problem) {
  error.value = problem?.message || '请求失败，请稍后重试'
}

function formatDeadline(value) {
  const label = formatDisplayDateTime(value, { withTime: true })
  return label || '即将到期'
}

async function loadDeletedCount() {
  if (!hasSession()) {
    deletedCount.value = 0
    return
  }
  try {
    const list = await m3.deletedCards()
    deletedCount.value = Array.isArray(list) ? list.length : 0
  } catch {
    deletedCount.value = 0
  }
}

function openTrash() {
  uni.navigateTo({ url: '/pages/trash/index' })
}

async function prepareExport() {
  if (busy.value) return
  if (!hasSession()) {
    error.value = '请先登录'
    return
  }
  busy.value = true
  error.value = ''
  try {
    exportOperationId.value ||= createOperationId()
    ticket.value = await m3.requestExport(exportOperationId.value)
    exportOperationId.value = ''
  } catch (problem) {
    message(problem)
  } finally {
    busy.value = false
  }
}

async function saveBytes(bytes, filename) {
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 60000)
    return
  }
  const fs = uni.getFileSystemManager()
  const path = `${uni.env.USER_DATA_PATH}/${filename}`
  fs.writeFileSync(path, bytes)
  uni.openDocument({ filePath: path, showMenu: true, fail: message })
}

async function download() {
  if (!ticket.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const bytes = await m3.downloadExport(ticket.value)
    await saveBytes(bytes, `投递记录备份-${Date.now()}.xlsx`)
  } catch (problem) {
    message(problem)
  } finally {
    busy.value = false
  }
}

async function prepareLifeExport() {
  if (busy.value) return
  if (!hasSession()) {
    error.value = '请先登录'
    return
  }
  busy.value = true
  error.value = ''
  try {
    lifeExportOperationId.value ||= createOperationId()
    const result = await lifeApi.requestLifeExport(lifeExportOperationId.value)
    if (result?.httpStatus === 202 || result?.status === 'processing') {
      const op = await pollOperation(result.id || result.operation_id || lifeExportOperationId.value)
      lifeTicket.value = op?.result || result
    } else {
      lifeTicket.value = result
    }
    lifeExportOperationId.value = ''
  } catch (problem) {
    error.value = describeLifeError(problem)
  } finally {
    busy.value = false
  }
}

async function downloadLife() {
  if (!lifeTicket.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const bytes = await lifeApi.downloadExport(lifeTicket.value)
    await saveBytes(bytes, `生活记录备份-${Date.now()}.xlsx`)
  } catch (problem) {
    error.value = describeLifeError(problem)
  } finally {
    busy.value = false
  }
}

function openImport() {
  importOpen.value = true
  importPreview.value = null
  importStats.value = null
  importError.value = ''
  importBatchId.value = ''
  importSnapshot.value = ''
  importCommitOperationId.value = ''
  importDecisions.value = []
}
function closeImport() {
  importOpen.value = false
  importPreview.value = null
  importError.value = ''
  importDecisions.value = []
}
function buildImportPayload(batchId = importBatchId.value || createOperationId()) {
  const life = readLifeTools()
  const weekly = readWeeklyLearning()
  const stories = readCareerStories()
  const skills = readSkillGoals()
  return buildLifeImportBody({
    plans: life.plans || [],
    habits: life.habits || [],
    weeklyLearning: weekly.value,
    stories: stories.records || [],
    skills: skills.records || [],
  }, batchId)
}
function askConflict(options) {
  return new Promise(resolve => {
    uni.showModal({
      title: options.title,
      content: options.content,
      confirmText: options.confirmText || '覆盖',
      cancelText: options.cancelText || '跳过',
      success: result => resolve(Boolean(result.confirm)),
      fail: () => resolve(false),
    })
  })
}

async function previewImport() {
  if (importBusy.value) return
  importBusy.value = true
  importError.value = ''
  importDecisions.value = []
  try {
    importBatchId.value = createOperationId()
    importCommitOperationId.value = ''
    const body = buildImportPayload(importBatchId.value)
    importSnapshot.value = JSON.stringify(body)
    importPreview.value = await lifeApi.previewLifeImport(body)
    // 预览后立刻询问：id 不同但标题相同时是否覆盖
    if ((importPreview.value?.conflict || 0) > 0) {
      importDecisions.value = await collectConflictDecisions(importPreview.value.details, askConflict)
    }
  } catch (problem) {
    importError.value = describeLifeError(problem)
  } finally {
    importBusy.value = false
  }
}

async function commitImport() {
  if (importBusy.value || !importPreview.value) return
  importBusy.value = true
  importError.value = ''
  try {
    const body = buildImportPayload(importBatchId.value)
    if (JSON.stringify(body) !== importSnapshot.value) {
      importPreview.value = null
      importDecisions.value = []
      importError.value = '本机记录已变化，请重新预览后再导入'
      return
    }
    const conflictCount = importPreview.value.details?.filter(detail => detail.status === 'conflict').length || 0
    if (conflictCount > 0 && importDecisions.value.length !== conflictCount) {
      importDecisions.value = await collectConflictDecisions(importPreview.value.details, askConflict)
    }
    if (conflictCount > 0 && importDecisions.value.length !== conflictCount) {
      importError.value = '仍有标题冲突未确认是否覆盖，请重新预览'
      return
    }
    const decisions = importDecisions.value
    const commitBody = decisions.length ? { ...body, decisions } : body
    importCommitOperationId.value ||= createOperationId()
    const result = await lifeApi.commitLifeImport(commitBody, importCommitOperationId.value)
    if (result?.httpStatus === 202 || result?.status === 'processing') {
      const op = await pollOperation(result.id || result.operation_id)
      if (op?.status !== 'completed') {
        importError.value = op?.status === 'failed' ? '导入失败，请检查后重新预览' : '导入还在处理，请稍后再试'
        return
      }
      importStats.value = op.result || importPreview.value
    } else {
      importStats.value = result || importPreview.value
    }
    importOpen.value = false
    importCommitOperationId.value = ''
    importDecisions.value = []
    uni.showToast({ title: '导入已完成', icon: 'success' })
  } catch (problem) {
    importError.value = describeLifeError(problem)
  } finally {
    importBusy.value = false
  }
}

function formatPreview(stats) {
  if (!stats) return ''
  const accepted = stats.accepted || 0
  const synced = stats.synced || 0
  const conflict = stats.conflict || 0
  const duplicate = stats.duplicate || 0
  const rejected = stats.rejected || 0
  const skipped = stats.skipped || 0
  return `可新增 ${accepted} 条；可同步更新 ${synced} 条；标题冲突待确认 ${conflict} 条；已有相同记录 ${duplicate} 条；无法导入 ${rejected} 条；跳过 ${skipped} 条`
}

onShow(() => {
  loggedIn.value = hasSession()
  ticket.value = null
  lifeTicket.value = null
  deletedCount.value = 0
  error.value = ''
  importStats.value = null
  if (!loggedIn.value) {
    error.value = '请先登录'
    return
  }
  loadDeletedCount()
})

onHide(() => {
  ticket.value = null
  lifeTicket.value = null
  deletedCount.value = 0
})
</script>

<template src="../../themes/shared/pages/data.html"></template>

<style scoped src="../../themes/default/v1/pages/data.css"></style>
<style scoped src="../../themes/moon/v1/pages/data.css"></style>
<style scoped src="../../themes/sunny/v1/pages/data.css"></style>
<style scoped src="../../themes/sea/v1/pages/data.css"></style>
