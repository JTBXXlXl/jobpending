<script setup>
import { themeClass } from '../themes/runtime.js'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import Icon from './Icon.vue'
import { hasSession } from '../lib/request.js'
import { isMiniProgram } from '../platform.js'
import { askAndRegisterReminder, reminderApi, reminderErrorText, reminderSessionKey, reminderStatusText } from '../lib/reminder-api.js'

const props = defineProps({ loggedIn: { type: Boolean, default: false } })
const emit = defineEmits(['close'])
const loading = ref(false)
const busy = ref(false)
const reminderState = ref(null)
const message = ref('')
const loadError = ref('')
const registrationPending = ref(null)
const statusText = computed(() => reminderState.value ? reminderStatusText(reminderState.value.daily_status) : '提醒状态暂不可用')
const canSubscribe = computed(() => props.loggedIn && isMiniProgram && reminderState.value?.template_id)

async function load() {
  if (registrationPending.value?.sessionKey !== reminderSessionKey()) registrationPending.value = null
  reminderState.value = null
  loadError.value = ''
  if (!hasSession()) return
  loading.value = true
  try { reminderState.value = await reminderApi.get() }
  catch (problem) { loadError.value = reminderErrorText(problem) }
  finally { loading.value = false }
}

function onKeyDown(event) {
  if (event.key !== 'Escape') return
  event.preventDefault()
  emit('close')
}

onMounted(() => {
  load()
  if (typeof document !== 'undefined') {
    document.addEventListener('keydown', onKeyDown)
    nextTick(() => document.querySelector('.reminder-close')?.focus())
  }
})
onUnmounted(() => {
  if (typeof document !== 'undefined') document.removeEventListener('keydown', onKeyDown)
})
watch(() => props.loggedIn, () => { message.value = ''; load() })

async function subscribeDaily() {
  if (busy.value || !canSubscribe.value) return
  busy.value = true
  message.value = ''
  try {
    const result = await askAndRegisterReminder('daily', reminderState.value.template_id, registrationPending.value || {})
    registrationPending.value = null
    message.value = result.accepted ? '已允许一次事项提醒' : '已取消'
    await load()
  } catch (problem) {
    if (problem.reminderPending) registrationPending.value = { ...problem.reminderPending, sessionKey: reminderSessionKey() }
    message.value = reminderErrorText(problem)
  } finally { busy.value = false }
}

</script>

<template src="../themes/shared/components/ReminderDialog.html"></template>

<style scoped src="../themes/default/v1/components/ReminderDialog.css"></style>
<style scoped src="../themes/moon/v1/components/ReminderDialog.css"></style>
<style scoped src="../themes/sunny/v1/components/ReminderDialog.css"></style>
<style scoped src="../themes/sea/v1/components/ReminderDialog.css"></style>

