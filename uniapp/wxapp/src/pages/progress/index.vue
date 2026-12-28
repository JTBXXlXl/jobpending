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

import { computed, ref, watch } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { coreApi } from '../../lib/core-api.js'
import { createOperationId } from '../../lib/request.js'
import { DRAFT_KEYS, clearDraft, readDraft, resolveFormSaveState, writeDraft } from '../../lib/save-state.js'
import { chinaToday, defaultUpdateCurrentStatus, isFutureProgressDate } from '../../lib/progress-form.js'
import DatePickerField from '../../components/DatePickerField.vue'
import OptionSelect from '../../components/OptionSelect.vue'
import SaveStateHint from '../../components/SaveStateHint.vue'
import StatusSelect from '../../components/StatusSelect.vue'
import { STATUS_OPTIONS } from '../../lib/status-labels.js'

const id = ref('')
const cardVersion = ref(0)
const draft = ref({
  occurred_on: chinaToday(),
  kind: 'other',
  stage: 'pending_application',
  note: '',
  update_current_status: defaultUpdateCurrentStatus(chinaToday()),
})
const error = ref('')
const busy = ref(false)
const operationId = ref('')
const submittedBody = ref('')
const hasLocalDraft = ref(false)
const sessionExpired = ref(false)
const futureDateMessage = '进展日期不能晚于今天；未来安排请记为下一动作'
const kinds = [['applied', '投递'], ['contact', '沟通'], ['interview', '面试'], ['feedback', '反馈'], ['closed', '结果记录'], ['other', '其他']]
const stages = STATUS_OPTIONS
const saveKind = computed(() => resolveFormSaveState({
  hasDraft: hasLocalDraft.value,
  busy: busy.value,
  operationId: operationId.value,
  sessionExpired: sessionExpired.value,
}))

onLoad(async options => {
  id.value = options?.id || ''
  const saved = readDraft(DRAFT_KEYS.progress)
  if (saved?.card_id === id.value) {
    draft.value = { ...draft.value, ...saved.data }
    hasLocalDraft.value = Boolean(saved.data?.note)
  }
  try {
    const card = await coreApi.card(id.value)
    cardVersion.value = card.version
    if (!saved?.data) draft.value.stage = card.status
  } catch (problem) {
    error.value = problem.message
    sessionExpired.value = problem?.status === 401 || problem.message === '请先登录'
  }
})

watch(draft, value => {
  if (!id.value) return
  writeDraft(DRAFT_KEYS.progress, { card_id: id.value, data: value })
  hasLocalDraft.value = Boolean(value.note?.trim())
}, { deep: true })

function setOccurred(date) {
  draft.value.occurred_on = date
  draft.value.update_current_status = defaultUpdateCurrentStatus(date)
  if (error.value === futureDateMessage && !isFutureProgressDate(date)) error.value = ''
}

async function save() {
  if (!STATUS_OPTIONS.some(([code]) => code === draft.value.stage)) { error.value = '请选择具体状态；历史结束记录不会自动推测原因'; return }
  if (busy.value) return
  if (!draft.value.occurred_on || !draft.value.note.trim()) { error.value = '请填写日期和进展内容'; return }
  if (isFutureProgressDate(draft.value.occurred_on)) { error.value = futureDateMessage; return }
  busy.value = true
  error.value = ''
  const body = { ...draft.value, note: draft.value.note.trim() }
  if (operationId.value && submittedBody.value !== JSON.stringify(body)) {
    busy.value = false
    error.value = '上一次提交结果未确认，请恢复原输入并重试，或查询原操作状态'
    return
  }
  try {
    operationId.value ||= createOperationId()
    submittedBody.value = JSON.stringify(body)
    await coreApi.addProgress(id.value, cardVersion.value, body, operationId.value)
    operationId.value = ''
    submittedBody.value = ''
    sessionExpired.value = false
    clearDraft(DRAFT_KEYS.progress)
    hasLocalDraft.value = false
    uni.navigateBack()
  } catch (problem) {
    if (problem?.status === 422) {
      operationId.value = ''
      submittedBody.value = ''
    }
    sessionExpired.value = problem?.status === 401
    error.value = problem?.status === 401
      ? '登录已过期，请重新登录；当前输入已保留'
      : problem?.status === 422 && problem?.message === 'Progress date cannot be in the future'
        ? futureDateMessage
      : problem?.code === 'VERSION_CONFLICT'
        ? '卡片版本已变化，请保留内容并核对最新状态'
        : problem.message
  } finally {
    busy.value = false
  }
}

async function checkOperation() {
  if (!operationId.value) return
  try {
    const result = await coreApi.operation(operationId.value)
    if (result.status === 'completed') {
      clearDraft(DRAFT_KEYS.progress)
      hasLocalDraft.value = false
      uni.navigateBack()
    } else {
      error.value = '原操作仍在确认中，请稍后按原操作 ID 重试'
    }
  } catch (problem) {
    error.value = problem.message
  }
}
</script>

<template src="../../themes/shared/pages/progress.html"></template>

<style scoped src="../../themes/default/v1/pages/progress.css"></style>
<style scoped src="../../themes/moon/v1/pages/progress.css"></style>
<style scoped src="../../themes/sunny/v1/pages/progress.css"></style>
<style scoped src="../../themes/sea/v1/pages/progress.css"></style>
