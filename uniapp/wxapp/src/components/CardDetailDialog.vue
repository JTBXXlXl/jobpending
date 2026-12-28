<script setup>
import { themeClass } from '../themes/runtime.js'
import { computed, ref, watch } from 'vue'
import { coreApi } from '../lib/core-api.js'
import { m3, createOperationId } from '../lib/request.js'
import { isTerminalStatus } from '../lib/action-form.js'
import { formatDisplayDateTime, progressKindLabel } from '../lib/datetime-display.js'
import { statusClassIndex, statusLabel } from '../lib/status-labels.js'
import Icon from './Icon.vue'

const props = defineProps({
  cardId: { type: String, required: true },
  summary: { type: Object, default: null },
})
const emit = defineEmits(['close', 'edit', 'deleted'])

const card = ref(null)
const timeline = ref([])
const statusEvents = ref([])
const actionHistory = ref([])
const preview = ref(null)
const operation = ref(null)
const deleteOperationId = ref('')
const error = ref('')
const busy = ref(false)
const loading = ref(true)

const display = computed(() => card.value || props.summary || null)

async function load() {
  if (!props.cardId) return
  loading.value = true
  error.value = ''
  try {
    const [nextCard, nextTimeline, nextStatusEvents, nextActionHistory] = await Promise.all([
      coreApi.card(props.cardId),
      coreApi.progress(props.cardId),
      coreApi.statusEvents(props.cardId),
      coreApi.actionHistory(props.cardId),
    ])
    card.value = nextCard && typeof nextCard === 'object' ? nextCard : null
    if (!card.value) throw new Error('未读取到投递卡内容')
    timeline.value = Array.isArray(nextTimeline) ? nextTimeline : nextTimeline?.items || []
    statusEvents.value = Array.isArray(nextStatusEvents) ? nextStatusEvents : nextStatusEvents?.items || []
    actionHistory.value = Array.isArray(nextActionHistory) ? nextActionHistory : nextActionHistory?.items || []
  } catch (problem) {
    error.value = problem.message || '加载失败'
    if (!card.value && props.summary) card.value = { ...props.summary }
  } finally {
    loading.value = false
  }
}

watch(() => props.cardId, () => {
  card.value = props.summary ? { ...props.summary } : null
  timeline.value = []
  statusEvents.value = []
  actionHistory.value = []
  preview.value = null
  operation.value = null
  deleteOperationId.value = ''
  load()
}, { immediate: true })

function close() {
  if (busy.value) return
  emit('close')
}

function go(page) {
  uni.navigateTo({ url: `/pages/${page}/index?id=${props.cardId}` })
}

function openEdit() {
  emit('edit', props.cardId)
}

async function inspect() {
  try {
    preview.value = await m3.previewDeletion(props.cardId)
    deleteOperationId.value = createOperationId()
  } catch (problem) {
    error.value = problem.message
  }
}

async function remove() {
  if (!preview.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    deleteOperationId.value ||= createOperationId()
    await m3.deleteCard(props.cardId, preview.value.card_version, deleteOperationId.value)
    preview.value = null
    operation.value = null
    deleteOperationId.value = ''
    // 服务端可能先返回 processing；确认后直接关闭详情回到列表，不展示“删除确认中”
    emit('deleted', props.cardId)
  } catch (problem) {
    if (problem?.code === 'VERSION_CONFLICT') {
      preview.value = null
      deleteOperationId.value = ''
    }
    error.value = problem.message
    uni.showToast({ title: problem.message || '删除失败', icon: 'none' })
  } finally {
    busy.value = false
  }
}

defineExpose({ reload: load })
</script>

<template src="../themes/shared/components/CardDetailDialog.html"></template>

<style scoped src="../themes/default/v1/components/CardDetailDialog.css"></style>
<style scoped src="../themes/moon/v1/components/CardDetailDialog.css"></style>
<style scoped src="../themes/sunny/v1/components/CardDetailDialog.css"></style>
<style scoped src="../themes/sea/v1/components/CardDetailDialog.css"></style>
