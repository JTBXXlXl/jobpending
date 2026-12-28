<script setup>
import { themeClass, moonActive } from '../../themes/runtime.js'
import { nativePromptColors } from '../../themes/default/v1/native.js'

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
  canDiscardDeletedCard,
  canRestoreDeletedCard,
  discardBlockedReason,
  discardErrorMessage,
  isDiscardCompleted,
  isOperationCompleted,
  isOperationProcessing,
  processingBanner,
  restoreBlockedReason,
} from '../../lib/deletion-ui.js'
import { formatDisplayDateTime } from '../../lib/datetime-display.js'

const busy = ref(false)
const error = ref('')
const loggedIn = ref(false)
const deleted = ref([])
const operation = ref(null)
const restoreOperationIds = ref({})
const discardOperationIds = ref({})

function message(problem) {
  error.value = discardErrorMessage(problem)
}

function formatDeadline(value) {
  const label = formatDisplayDateTime(value, { withTime: true })
  return label || '即将到期'
}

function restoreDeadlineLabel(card) {
  if (!card?.restore_expires_at) return '恢复期限以系统记录为准'
  return `可恢复至 ${formatDeadline(card.restore_expires_at)}`
}

function restoreHint(card) {
  return restoreBlockedReason(card, operation.value)
}

function restoreAllowed(card) {
  return canRestoreDeletedCard(card, operation.value)
}

function discardAllowed(card) {
  return canDiscardDeletedCard(card, operation.value)
}

async function loadDeleted() {
  if (!hasSession()) {
    deleted.value = []
    return
  }
  try {
    const list = await m3.deletedCards()
    deleted.value = Array.isArray(list) ? list : []
  } catch (problem) {
    message(problem)
  }
}

async function pollDiscardOperation(operationId, { attempts = 12, delayMs = 300 } = {}) {
  let latest = null
  for (let i = 0; i < attempts; i += 1) {
    latest = await m3.operation(operationId)
    if (isDiscardCompleted(latest) || latest?.status === 'failed') return latest
    if (!isOperationProcessing(latest?.status) && isOperationCompleted(latest?.status)) return latest
    await new Promise(resolve => setTimeout(resolve, delayMs))
  }
  return latest || { id: operationId, status: 'processing' }
}

async function refreshOperation() {
  if (!operation.value?.id) return
  try {
    let next = await m3.operation(operation.value.id)
    if (isOperationProcessing(next?.status)) {
      next = await pollDiscardOperation(operation.value.id, { attempts: 4, delayMs: 250 })
    }
    operation.value = next
    clearFinishedOperationIds(next)
    await loadDeleted()
    if (isDiscardCompleted(next)) {
      uni.showToast({ title: '已彻底删除', icon: 'success' })
    }
  } catch (problem) {
    message(problem)
  }
}

function clearFinishedOperationIds(op) {
  if (!op?.id || !isOperationCompleted(op.status)) return
  const restoreNext = { ...restoreOperationIds.value }
  for (const [cardId, opId] of Object.entries(restoreNext)) {
    if (opId === op.id) delete restoreNext[cardId]
  }
  restoreOperationIds.value = restoreNext
  const discardNext = { ...discardOperationIds.value }
  for (const [cardId, opId] of Object.entries(discardNext)) {
    if (opId === op.id) delete discardNext[cardId]
  }
  discardOperationIds.value = discardNext
}

async function restore(card) {
  if (busy.value || !restoreAllowed(card)) {
    error.value = restoreBlockedReason(card, operation.value) || error.value
    return
  }
  busy.value = true
  error.value = ''
  try {
    if (!restoreOperationIds.value[card.id]) {
      restoreOperationIds.value = { ...restoreOperationIds.value, [card.id]: createOperationId() }
    }
    const opId = restoreOperationIds.value[card.id]
    operation.value = await m3.restoreCard(card.id, card.version, opId)
    if (isOperationCompleted(operation.value?.status)) {
      const next = { ...restoreOperationIds.value }
      delete next[card.id]
      restoreOperationIds.value = next
      uni.showToast({ title: '已恢复', icon: 'success' })
    }
    await loadDeleted()
  } catch (problem) {
    if (['VERSION_CONFLICT', 'RESTORE_EXPIRED', 'CARD_DISCARDED'].includes(problem?.code)) {
      const next = { ...restoreOperationIds.value }
      delete next[card.id]
      restoreOperationIds.value = next
      await loadDeleted()
    }
    message(problem)
  } finally {
    busy.value = false
  }
}

function confirmDiscard(card) {
  if (busy.value || !discardAllowed(card)) {
    error.value = discardBlockedReason(card, operation.value) || error.value
    return
  }
  uni.showModal({
    title: '彻底删除？',
    content: '删除后无法从回收站恢复。系统仍会按原清理期限处理底层数据。',
    confirmText: '彻底删除',
    confirmColor: nativePromptColors.discardCard,
    cancelText: '再想想',
    success: (result) => {
      if (result.confirm) discard(card)
    },
  })
}

async function discard(card) {
  if (busy.value || !discardAllowed(card)) {
    error.value = discardBlockedReason(card, operation.value) || error.value
    return
  }
  busy.value = true
  error.value = ''
  try {
    if (!discardOperationIds.value[card.id]) {
      discardOperationIds.value = { ...discardOperationIds.value, [card.id]: createOperationId() }
    }
    const opId = discardOperationIds.value[card.id]
    let op = await m3.discardCard(card.id, card.version, opId)
    if (!isDiscardCompleted(op) && isOperationProcessing(op?.status)) {
      op = await pollDiscardOperation(op.id || opId)
    }
    operation.value = op
    if (isDiscardCompleted(op)) {
      const next = { ...discardOperationIds.value }
      delete next[card.id]
      discardOperationIds.value = next
      uni.showToast({ title: '已彻底删除', icon: 'success' })
    }
    await loadDeleted()
  } catch (problem) {
    if (['VERSION_CONFLICT', 'CARD_ALREADY_DISCARDED', 'CARD_NOT_DELETED'].includes(problem?.code)) {
      const next = { ...discardOperationIds.value }
      delete next[card.id]
      discardOperationIds.value = next
      await loadDeleted()
    }
    message(problem)
  } finally {
    busy.value = false
  }
}

onShow(() => {
  loggedIn.value = hasSession()
  operation.value = null
  deleted.value = []
  error.value = ''
  if (!loggedIn.value) {
    error.value = '请先登录'
    return
  }
  loadDeleted()
})

onHide(() => {
  deleted.value = []
  operation.value = null
})
</script>

<template src="../../themes/shared/pages/trash.html"></template>

<style scoped src="../../themes/default/v1/pages/trash.css"></style>
<style scoped src="../../themes/moon/v1/pages/trash.css"></style>
<style scoped src="../../themes/sunny/v1/pages/trash.css"></style>
<style scoped src="../../themes/sea/v1/pages/trash.css"></style>
