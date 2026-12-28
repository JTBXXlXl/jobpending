<script setup>
import { themeClass } from '../themes/runtime.js'
import { computed, ref, watch } from 'vue'
import { coreApi } from '../lib/core-api.js'
import { createOperationId } from '../lib/request.js'
import { DRAFT_KEYS, clearDraft, readDraft, resolveFormSaveState, writeDraft } from '../lib/save-state.js'
import { isValidSalaryInput, sanitizeSalaryInput } from '../lib/salary-input.js'
import SaveStateHint from './SaveStateHint.vue'
import DatePickerField from './DatePickerField.vue'
import StatusSelect from './StatusSelect.vue'
import Icon from './Icon.vue'
import ApplicationChannelField from './ApplicationChannelField.vue'
import { applicationTitle, today } from '../domain.js'

const emit = defineEmits(['close', 'saved'])
const empty = { title: '', source: '', company: '', role: '', url: '', applied_on: today(), location: '', salary: '', resume_version: '', material: '', status: 'pending_application', note: '' }
const savedDraft = readDraft(DRAFT_KEYS.card)
const draft = ref({
  ...empty,
  ...savedDraft,
  salary: sanitizeSalaryInput(savedDraft?.salary || ''),
})
delete draft.value.discovered_on
const titleCustomized = ref(Boolean(savedDraft?.title_customized))
const titleEditing = ref(false)
const generatedTitle = computed(() => titleCustomized.value ? draft.value.title : (draft.value.company.trim() && draft.value.role.trim() ? applicationTitle(draft.value) : ''))

function resetTitle() {
  titleCustomized.value = false
  draft.value.title_customized = false
  draft.value.title = generatedTitle.value
  titleEditing.value = false
}

function editTitle() {
  draft.value.title = generatedTitle.value
  titleCustomized.value = true
  draft.value.title_customized = true
  titleEditing.value = true
}
const error = ref('')
const busy = ref(false)
const operationId = ref('')
const submittedBody = ref('')
const sessionExpired = ref(false)
const hasLocalDraft = ref(Boolean(savedDraft))
const saveKind = computed(() => resolveFormSaveState({ hasDraft: hasLocalDraft.value, busy: busy.value, operationId: operationId.value, sessionExpired: sessionExpired.value }))
const salaryKey = ref(0)

watch(draft, value => {
  hasLocalDraft.value = Boolean(value.title || value.role || value.source || value.company || value.note)
  try { writeDraft(DRAFT_KEYS.card, { ...value, title: generatedTitle.value, title_customized: titleCustomized.value }) } catch { error.value = '本机草稿保存失败，请先不要关闭弹窗' }
}, { deep: true })

function close() {
  if (busy.value) return
  if (operationId.value) { error.value = '提交结果尚未确认，请先查询原提交状态'; return }
  emit('close')
}

function onSalaryInput(event) {
  const next = sanitizeSalaryInput(event.detail?.value ?? '')
  if (next !== draft.value.salary) draft.value.salary = next
  else if (String(event.detail?.value ?? '') !== next) salaryKey.value += 1
}

async function save() {
  if (busy.value) return
  if (!draft.value.company.trim()) { error.value = '请填写公司'; return }
  if (!draft.value.role.trim()) { error.value = '请填写岗位'; return }
  if (!generatedTitle.value.trim()) { error.value = '请填写标题'; return }
  if ([...generatedTitle.value.trim()].length > 120) { error.value = '公司和岗位合成的标题不能超过120个字符，请缩短后保存'; return }
  if (draft.value.url.trim() && !/^https?:\/\//i.test(draft.value.url.trim())) { error.value = '岗位链接只支持 HTTP 或 HTTPS'; return }
  if (!isValidSalaryInput(draft.value.salary)) { error.value = '薪资范围只能填写数字和符号“-”“k”'; return }
  const body = {
    title: generatedTitle.value.trim(), source: draft.value.source.trim(),
    company: draft.value.company.trim() || null, role: draft.value.role.trim(),
    location: draft.value.location.trim() || null, salary: draft.value.salary.trim() || null,
    resume_version: draft.value.resume_version.trim() || null, material: draft.value.material.trim() || null,
    url: draft.value.url.trim() || null, applied_on: draft.value.applied_on || null,
    note: draft.value.note || null, status: draft.value.status,
  }
  if (operationId.value && submittedBody.value !== JSON.stringify(body)) {
    error.value = '上一次提交结果未确认，请恢复原输入并重试，或查询原操作状态'
    return
  }
  busy.value = true
  error.value = ''
  try {
    operationId.value ||= createOperationId()
    submittedBody.value = JSON.stringify(body)
    await coreApi.createCard(body, operationId.value)
    operationId.value = ''
    submittedBody.value = ''
    clearDraft(DRAFT_KEYS.card)
    emit('saved')
  } catch (problem) {
    sessionExpired.value = problem?.status === 401
    error.value = sessionExpired.value ? '登录已过期，请重新登录；当前输入已保留' : problem?.message || '保存失败，请稍后重试'
  } finally { busy.value = false }
}

async function checkOperation() {
  if (!operationId.value || busy.value) return
  busy.value = true
  try {
    const result = await coreApi.operation(operationId.value)
    if (result.status === 'completed') {
      operationId.value = ''
      clearDraft(DRAFT_KEYS.card)
      emit('saved')
    } else error.value = '原操作仍在确认中，请稍后按原操作 ID 重试'
  } catch (problem) { error.value = problem?.message || '查询失败，请稍后重试' }
  finally { busy.value = false }
}
</script>

<template src="../themes/shared/components/CardCreateDialog.html"></template>

<style scoped src="../themes/default/v1/components/CardCreateDialog.css"></style>
<style scoped src="../themes/moon/v1/components/CardCreateDialog.css"></style>
<style scoped src="../themes/sunny/v1/components/CardCreateDialog.css"></style>
<style scoped src="../themes/sea/v1/components/CardCreateDialog.css"></style>
