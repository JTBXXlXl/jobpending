<script setup>
import { themeClass } from '../themes/runtime.js'
import { computed, ref, watch } from 'vue'
import Icon from './Icon.vue'
import { today as shanghaiToday } from '../domain.js'
import { formatDisplayDateTime } from '../lib/datetime-display.js'

defineOptions({
  virtualHost: true,
  options: {
    virtualHost: true,
    styleIsolation: 'shared',
  },
})

const props = defineProps({
  from: { type: String, default: '' },
  to: { type: String, default: '' },
})
const emit = defineEmits(['update:from', 'update:to'])

const today = shanghaiToday()
const open = ref(false)
const active = ref('from')
const shownYear = ref(Number(today.slice(0, 4)))
const shownMonth = ref(Number(today.slice(5, 7)))
const monthLabel = computed(() => `${shownYear.value} 年 ${shownMonth.value} 月`)
const days = computed(() => {
  const firstWeekday = new Date(shownYear.value, shownMonth.value - 1, 1).getDay()
  const leading = (firstWeekday + 6) % 7
  const count = new Date(shownYear.value, shownMonth.value, 0).getDate()
  return [...Array(leading).fill(null), ...Array.from({ length: count }, (_, index) => index + 1)]
})
const panelHint = computed(() => (active.value === 'from' ? '选择起始日期（可只选一边）' : '选择结束日期（可只选一边）'))
const fromDisplay = computed(() => (props.from ? formatDisplayDateTime(props.from, { withTime: false }) : ''))
const toDisplay = computed(() => (props.to ? formatDisplayDateTime(props.to, { withTime: false }) : ''))

watch(() => [props.from, props.to], ([fromValue, toValue]) => {
  const focus = active.value === 'to' ? (toValue || fromValue) : (fromValue || toValue)
  if (!focus) return
  shownYear.value = Number(focus.slice(0, 4))
  shownMonth.value = Number(focus.slice(5, 7))
})

function dayText(day) {
  return `${shownYear.value}-${String(shownMonth.value).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function openFor(side) {
  active.value = side
  const focus = side === 'to' ? (props.to || props.from || today) : (props.from || props.to || today)
  shownYear.value = Number(focus.slice(0, 4))
  shownMonth.value = Number(focus.slice(5, 7))
  open.value = true
}

function close() {
  open.value = false
}

function moveMonth(amount) {
  const month = new Date(shownYear.value, shownMonth.value - 1 + amount, 1)
  shownYear.value = month.getFullYear()
  shownMonth.value = month.getMonth() + 1
}

function clearSide(side) {
  if (side === 'from') emit('update:from', '')
  else emit('update:to', '')
}

function choose(day) {
  if (!day) return
  const value = dayText(day)
  if (active.value === 'from') {
    emit('update:from', value)
    if (props.to && value > props.to) emit('update:to', '')
  } else {
    emit('update:to', value)
    if (props.from && value < props.from) emit('update:from', '')
  }
  open.value = false
}

function dayClass(day) {
  if (!day) return {}
  const value = dayText(day)
  const selected = value === props.from || value === props.to
  const inRange = props.from && props.to && value > props.from && value < props.to
  return {
    selected,
    range: inRange,
    start: value === props.from,
    end: value === props.to,
    today: value === today,
  }
}
</script>

<template src="../themes/shared/components/DateRangePicker.html"></template>

<style scoped src="../themes/default/v1/components/DateRangePicker.css"></style>
<style scoped src="../themes/moon/v1/components/DateRangePicker.css"></style>
<style scoped src="../themes/sunny/v1/components/DateRangePicker.css"></style>
<style scoped src="../themes/sea/v1/components/DateRangePicker.css"></style>
