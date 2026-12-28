<script setup>
import { themeClass } from '../themes/runtime.js'
import { computed, ref, watch } from 'vue'
import { coreApi } from '../lib/core-api.js'
import { createOperationId } from '../lib/request.js'
import { resolveFormSaveState } from '../lib/save-state.js'
import { isValidSalaryInput, sanitizeSalaryInput } from '../lib/salary-input.js'
import SaveStateHint from './SaveStateHint.vue'
import DatePickerField from './DatePickerField.vue'
import StatusSelect from './StatusSelect.vue'
import Icon from './Icon.vue'
import ApplicationChannelField from './ApplicationChannelField.vue'
import { applicationTitle } from '../domain.js'

const props = defineProps({
  cardId: { type: String, required: true },
})
const emit = defineEmits(['close', 'saved'])

const empty = { title: '', source: '', company: '', role: '', url: '', discovered_on: '', applied_on: '', location: '', salary: '', resume_version: '', material: '', status: 'pending_application', note: '' }
const version = ref(0)
const draft = ref({ ...empty })
const titleCustomized = ref(false)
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
const loading = ref(true)
const operationId = ref('')
const submittedBody = ref('')
const sessionExpired = ref(false)
const salaryKey = ref(0)
const saveKind = computed(() => resolveFormSaveState({
  hasDraft: false,
  busy: busy.value,
  operationId: operationId.value,
  sessionExpired: sessionExpired.value,
}))

async function load() {
  loading.value = true
  error.value = ''
  try {
    const card = await coreApi.card(props.cardId)
    version.value = card.version
    draft.value = { ...empty }
    for (const key of Object.keys(empty)) draft.value[key] = card[key] ?? ''
    titleEditing.value = false
    titleCustomized.value = Boolean(card.title && card.title !== applicationTitle(card))
    draft.value.salary = sanitizeSalaryInput(draft.value.salary)
  } catch (problem) {
    error.value = problem.message
    sessionExpired.value = problem?.status === 401 || problem.message === '请先登录'
  } finally {
    loading.value = false
  }
}

watch(() => props.cardId, () => { if (props.cardId) load() }, { immediate: true })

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
  if (busy.value || !props.cardId || !version.value) return
  if (!draft.value.company.trim()) { error.value = '请填写公司'; return }
  if (!draft.value.role.trim()) { error.value = '请填写岗位'; return }
  if (!generatedTitle.value.trim()) { error.value = '请填写标题'; return }
  if ([...generatedTitle.value.trim()].length > 120) { error.value = '公司和岗位合成的标题不能超过120个字符，请缩短后保存'; return }
  if (draft.value.url.trim() && !/^https?:\/\//i.test(draft.value.url.trim())) { error.value = '岗位链接只支持 HTTP 或 HTTPS'; return }
  if (!isValidSalaryInput(draft.value.salary)) { error.value = '薪资范围只能填写数字和符号“-”“k”'; return }
  const body = {
    title: generatedTitle.value.trim(),
    source: draft.value.source.trim(),
    company: draft.value.company.trim() || null,
    role: draft.value.role.trim(),
    location: draft.value.location.trim() || null,
    salary: draft.value.salary.trim() || null,
    resume_version: draft.value.resume_version.trim() || null,
    material: draft.value.material.trim() || null,
    url: draft.value.url.trim() || null,
    applied_on: draft.value.applied_on || null,
    note: draft.value.note || null,
    ...(draft.value.status === 'closed' ? {} : { status: draft.value.status }),
    ...(draft.value.discovered_on ? { discovered_on: draft.value.discovered_on } : {}),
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
    await coreApi.editCard(props.cardId, version.value, body, operationId.value)
    operationId.value = ''
    submittedBody.value = ''
    sessionExpired.value = false
    emit('saved')
  } catch (problem) {
    sessionExpired.value = problem?.status === 401
    error.value = problem?.status === 401
      ? '登录已过期，请重新登录；当前输入已保留'
      : problem?.code === 'VERSION_CONFLICT'
        ? '卡片已在别处修改，请保留输入并核对最新内容'
        : problem.message
  } finally {
    busy.value = false
  }
}

async function checkOperation() {
  if (!operationId.value || busy.value) return
  busy.value = true
  try {
    const result = await coreApi.operation(operationId.value)
    if (result.status === 'completed') {
      operationId.value = ''
      submittedBody.value = ''
      emit('saved')
    } else {
      error.value = '原操作仍在确认中，请稍后按原操作 ID 重试'
    }
  } catch (problem) {
    error.value = problem.message
  } finally {
    busy.value = false
  }
}
</script>

<template src="../themes/shared/components/CardEditDialog.html"></template>

<style scoped src="../themes/default/v1/components/CardEditDialog.css"></style>
<style scoped src="../themes/moon/v1/components/CardEditDialog.css"></style>
<style scoped src="../themes/sunny/v1/components/CardEditDialog.css"></style>
<style scoped src="../themes/sea/v1/components/CardEditDialog.css"></style>
