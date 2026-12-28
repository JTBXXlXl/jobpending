<script setup>
import { themeClass } from '../themes/runtime.js'
import { computed, ref, watch } from 'vue'
import Icon from './Icon.vue'
import { today as shanghaiToday, nowTime as shanghaiNowTime } from '../domain.js'
import { formatDisplayDateTime } from '../lib/datetime-display.js'

defineOptions({
  virtualHost: true,
  options: {
    virtualHost: true,
    styleIsolation: 'shared',
  },
})

const props = defineProps({
  label: { type: String, default: '日期' },
  modelValue: { type: String, default: '' },
  timeValue: { type: String, default: '' },
  placeholder: { type: String, default: '请选择日期' },
  inline: { type: Boolean, default: false },
  compact: { type: Boolean, default: false },
  clearable: { type: Boolean, default: true },
  hideLabel: { type: Boolean, default: false },
  /** Hide the value row; useful when a parent card toggles the calendar. */
  hideTrigger: { type: Boolean, default: false },
  /** Float the calendar above page content at the field's full width. */
  floating: { type: Boolean, default: false },
  /** Open the calendar when the field mounts / becomes visible. */
  defaultOpen: { type: Boolean, default: false },
  embedded: { type: Boolean, default: false },
  showTime: { type: Boolean, default: false },
  timeOptional: { type: Boolean, default: false },
  /** 为 true 时禁止选择今天之后的日期（如心情记录）；计划/下一动作等场景保持可预约未来。 */
  disableFuture: { type: Boolean, default: false },
  markedDates: { type: Array, default: () => [] },
})
const emit = defineEmits(['update:modelValue', 'update:timeValue', 'open-change', 'timeopen', 'month-change'])
const today = ref(shanghaiToday())
function refreshToday() { today.value = shanghaiToday() }
function visibleDate(value = props.modelValue) {
  const date = value && (!props.disableFuture || value <= today.value) ? value : today.value
  return date
}
const open = ref(Boolean(props.defaultOpen))
const shownYear = ref(Number(today.value.slice(0, 4)))
const shownMonth = ref(Number(today.value.slice(5, 7)))
const hourIndex = ref(0)
const minuteIndex = ref(0)
const hours = Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0'))
const minutes = Array.from({ length: 60 }, (_, index) => String(index).padStart(2, '0'))
const monthLabel = computed(() => `${shownYear.value} 年 ${shownMonth.value} 月`)
const displayValue = computed(() => {
  if (!props.modelValue) return ''
  const dateText = formatDisplayDateTime(props.modelValue, { withTime: false })
  if (!props.showTime) return dateText
  return `${dateText} · ${props.timeValue || '--:--'}`
})
const days = computed(() => {
  const firstWeekday = new Date(shownYear.value, shownMonth.value - 1, 1).getDay()
  const leading = (firstWeekday + 6) % 7
  const count = new Date(shownYear.value, shownMonth.value, 0).getDate()
  return [...Array(leading).fill(null), ...Array.from({ length: count }, (_, index) => index + 1)]
})
const draftTime = computed(() => `${hours[hourIndex.value]}:${minutes[minuteIndex.value]}`)
const timeTriggerLabel = computed(() => (props.timeValue && /^\d{2}:\d{2}$/.test(props.timeValue) ? props.timeValue : '选择时间'))

watch(() => props.modelValue, value => {
  if (!value) return
  refreshToday()
  const visible = visibleDate(value)
  shownYear.value = Number(visible.slice(0, 4))
  shownMonth.value = Number(visible.slice(5, 7))
}, { immediate: true })

watch(() => props.timeValue, () => syncTimeIndices(false))
watch(() => props.defaultOpen, value => {
  if (value) {
    refreshToday()
    const current = visibleDate()
    shownYear.value = Number(current.slice(0, 4))
    shownMonth.value = Number(current.slice(5, 7))
    if (props.showTime) syncTimeIndices(false)
    open.value = true
    return
  }
  open.value = false
})
watch(open, value => {
  if (value && props.showTime) syncTimeIndices(false)
  emit('open-change', value)
})

/** @param {boolean} preferNow 无已选时间时用上海当前时刻 */
function syncTimeIndices(preferNow = true) {
  const fallback = preferNow || !props.timeValue ? shanghaiNowTime() : '12:00'
  const raw = props.timeValue && /^\d{2}:\d{2}$/.test(props.timeValue) ? props.timeValue : fallback
  const [hour, minute] = raw.split(':').map(Number)
  hourIndex.value = Number.isFinite(hour) ? Math.min(23, Math.max(0, hour)) : 0
  minuteIndex.value = Number.isFinite(minute) ? Math.min(59, Math.max(0, minute)) : 0
}

function commitTime() {
  emit('update:timeValue', `${hours[hourIndex.value]}:${minutes[minuteIndex.value]}`)
}

function toggle() {
  if (!open.value) {
    refreshToday()
    const value = visibleDate()
    shownYear.value = Number(value.slice(0, 4))
    shownMonth.value = Number(value.slice(5, 7))
    if (props.showTime) syncTimeIndices()
  }
  open.value = !open.value
}

defineExpose({ toggle, open })

function canMoveForward(amount) {
  if (!props.disableFuture) return true
  const target = new Date(shownYear.value, shownMonth.value - 1 + amount, 1)
  const targetMonth = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}`
  return targetMonth <= shanghaiToday().slice(0, 7)
}

function dayText(day) {
  return `${shownYear.value}-${String(shownMonth.value).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function isFutureDay(day) {
  if (!day || !props.disableFuture) return false
  return dayText(day) > today.value
}

function moveMonth(amount) {
  refreshToday()
  if (amount > 0 && !canMoveForward(amount)) return
  const month = new Date(shownYear.value, shownMonth.value - 1 + amount, 1)
  shownYear.value = month.getFullYear()
  shownMonth.value = month.getMonth() + 1
  emit('month-change', `${shownYear.value}-${String(shownMonth.value).padStart(2, '0')}`)
}

function choose(day) {
  refreshToday()
  if (!day || isFutureDay(day)) return
  emit('update:modelValue', dayText(day))
  if (!props.showTime && !props.embedded) open.value = false
}

function clearTime() {
  emit('update:timeValue', '')
  syncTimeIndices(true)
}

function clearAll() {
  emit('update:modelValue', '')
  if (props.showTime) emit('update:timeValue', '')
}

function confirm() {
  refreshToday()
  if (!props.modelValue) emit('update:modelValue', today.value)
  if (props.showTime && !props.timeOptional && !props.timeValue) {
    syncTimeIndices(true)
    commitTime()
  }
  open.value = false
}
</script>

<template src="../themes/shared/components/DatePickerField.html"></template>

<style scoped src="../themes/default/v1/components/DatePickerField.css"></style>
<style scoped src="../themes/moon/v1/components/DatePickerField.css"></style>
<style scoped src="../themes/sunny/v1/components/DatePickerField.css"></style>
<style scoped src="../themes/sea/v1/components/DatePickerField.css"></style>
