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
import Icon from '../../components/Icon.vue'
import { m3, createOperationId, hasSession } from '../../lib/request.js'
import {
  canSubmitDispute,
  canSubmitSupportingMaterial,
  disputeBlockedReason,
  disputeErrorMessage,
  disputeStatusBanner,
  isDisputeProcessing,
  normalizeNotices,
  shouldClearDisputeOperationId,
  validateDisputeReason,
  validateSupportingMaterial,
} from '../../lib/recovery-ui.js'

const notices = ref([])
const currentCase = ref(null)
const reason = ref('')
const error = ref('')
const busy = ref(false)
const loggedIn = ref(false)
const operation = ref(null)
const disputeOperationId = ref('')
const submittedReason = ref('')
const supportContent = ref('')
const supportOperationId = ref('')
const submittedSupport = ref('')
const supportOperation = ref(null)

function message(problem) {
  error.value = disputeErrorMessage(problem)
}

async function load() {
  if (!hasSession()) {
    loggedIn.value = false
    notices.value = []
    currentCase.value = null
    error.value = '请先登录'
    return
  }
  loggedIn.value = true
  error.value = ''
  try {
    notices.value = normalizeNotices(await m3.notices())
  } catch (problem) {
    notices.value = []
    currentCase.value = null
    message(problem)
  }
}

async function openCase(caseId) {
  if (!hasSession()) {
    error.value = '请先登录'
    return
  }
  error.value = ''
  currentCase.value = null
  operation.value = null
  reason.value = ''
  disputeOperationId.value = ''
  submittedReason.value = ''
  supportContent.value = ''
  supportOperationId.value = ''
  submittedSupport.value = ''
  supportOperation.value = null
  try {
    currentCase.value = await m3.recoveryCase(caseId)
  } catch (problem) {
    message(problem)
  }
}

function disputeAllowed(item) {
  return canSubmitDispute(item, { pendingOperationId: disputeOperationId.value })
}

async function submit() {
  if (!currentCase.value || busy.value) return
  const checked = validateDisputeReason(reason.value)
  if (!checked.ok) {
    error.value = checked.error
    return
  }
  if (disputeOperationId.value && submittedReason.value !== checked.reason) {
    error.value = '上次提交仍待确认，请保留原理由并查询原操作状态'
    return
  }
  if (!disputeOperationId.value && !canSubmitDispute(currentCase.value)) {
    error.value = disputeBlockedReason(currentCase.value) || error.value
    return
  }
  busy.value = true
  error.value = ''
  try {
    disputeOperationId.value ||= createOperationId()
    submittedReason.value = checked.reason
    const result = await m3.submitDispute(currentCase.value.id, checked.reason, disputeOperationId.value)
    if (result.httpStatus === 202 || isDisputeProcessing(result.status)) {
      // 202 processing is not approval; keep Operation-Id and poll.
      operation.value = result
      currentCase.value = await m3.recoveryCase(currentCase.value.id)
    } else {
      currentCase.value = result
      operation.value = { id: disputeOperationId.value, status: 'completed' }
      disputeOperationId.value = ''
      submittedReason.value = ''
      reason.value = ''
    }
  } catch (problem) {
    if (shouldClearDisputeOperationId(problem?.code)) {
      disputeOperationId.value = ''
      submittedReason.value = ''
    }
    message(problem)
  } finally {
    busy.value = false
  }
}

async function refreshOperation() {
  if (!disputeOperationId.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    operation.value = await m3.operation(disputeOperationId.value)
    if (operation.value.status === 'completed') {
      currentCase.value = operation.value.result || await m3.recoveryCase(currentCase.value.id)
      disputeOperationId.value = ''
      submittedReason.value = ''
      reason.value = ''
    } else if (operation.value.status === 'recovery_blocked') {
      error.value = disputeStatusBanner('recovery_blocked')
    }
  } catch (problem) {
    message(problem)
  } finally {
    busy.value = false
  }
}

async function submitSupport() {
  if (!currentCase.value || busy.value) return
  const checked = validateSupportingMaterial(supportContent.value)
  if (!checked.ok) { error.value = checked.error; return }
  if (supportOperationId.value && submittedSupport.value !== checked.content) {
    error.value = '上次提交仍待确认，请保留原内容并查询原操作状态'
    return
  }
  if (!supportOperationId.value && !canSubmitSupportingMaterial(currentCase.value)) return
  busy.value = true
  error.value = ''
  try {
    supportOperationId.value ||= createOperationId()
    submittedSupport.value = checked.content
    const result = await m3.submitSupportingMaterial(currentCase.value.id, checked.content, supportOperationId.value)
    if (result.httpStatus === 202 || isDisputeProcessing(result.status)) {
      supportOperation.value = result
      currentCase.value = await m3.recoveryCase(currentCase.value.id)
    } else {
      currentCase.value = result
      supportOperation.value = { id: supportOperationId.value, status: 'completed' }
      supportOperationId.value = ''
      submittedSupport.value = ''
      supportContent.value = ''
    }
  } catch (problem) {
    if (shouldClearDisputeOperationId(problem?.code)) {
      supportOperationId.value = ''
      submittedSupport.value = ''
    }
    message(problem)
  } finally { busy.value = false }
}

async function refreshSupportOperation() {
  if (!supportOperationId.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    supportOperation.value = await m3.operation(supportOperationId.value)
    if (supportOperation.value.status === 'completed') {
      currentCase.value = await m3.recoveryCase(currentCase.value.id)
      supportOperationId.value = ''
      submittedSupport.value = ''
      supportContent.value = ''
    }
  } catch (problem) { message(problem) }
  finally { busy.value = false }
}

onShow(load)

onHide(() => {
  notices.value = []
  currentCase.value = null
  operation.value = null
  supportOperation.value = null
  error.value = ''
})
</script>

<template src="../../themes/shared/pages/recovery.html"></template>

<style scoped src="../../themes/default/v1/pages/recovery.css"></style>
<style scoped src="../../themes/moon/v1/pages/recovery.css"></style>
<style scoped src="../../themes/sunny/v1/pages/recovery.css"></style>
<style scoped src="../../themes/sea/v1/pages/recovery.css"></style>
