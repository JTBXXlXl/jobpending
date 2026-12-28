<script setup>
import { themeClass, moonActive } from '../themes/runtime.js'
import { computed, ref, watch } from 'vue'
import { moodOption, today } from '../domain.js'

defineOptions({
  virtualHost: true,
  options: {
    virtualHost: true,
    styleIsolation: 'shared',
  },
})

const props = defineProps({
  markers: { type: Object, default: () => ({}) },
  privacy: { type: Boolean, default: false },
  selected: { type: String, default: '' },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
})
const emit = defineEmits(['select', 'range-change'])

const shanghaiToday = today()

const shownYear = ref(Number(shanghaiToday.slice(0, 4)))
const shownMonth = ref(Number(shanghaiToday.slice(5, 7)))
const shownDay = ref(shanghaiToday)
const dateText = value => value.toISOString().slice(0, 10)
const monthLabel = computed(() => `${shownYear.value} 年 ${shownMonth.value} 月`)

function moodCell(date) {
  const mood = props.markers?.[date] || ''
  return {
    day: Number(date.slice(-2)),
    date,
    mood,
    icon: mood ? moodOption(mood)?.icon || '' : '',
    label: mood ? moodOption(mood)?.shortLabel || '已记录' : '未记录',
    isToday: date === shanghaiToday,
    isSelected: date === props.selected,
    isFuture: date > shanghaiToday,
  }
}

const cells = computed(() => {
  const firstWeekday = new Date(shownYear.value, shownMonth.value - 1, 1).getDay()
  const leading = (firstWeekday + 6) % 7
  const count = new Date(shownYear.value, shownMonth.value, 0).getDate()
  const monthPrefix = `${shownYear.value}-${String(shownMonth.value).padStart(2, '0')}`
  return [
    ...Array.from({ length: leading }, () => null),
    ...Array.from({ length: count }, (_, index) => {
      const day = index + 1
      const date = `${monthPrefix}-${String(day).padStart(2, '0')}`
      return moodCell(date)
    }),
  ]
})

const recordedCount = computed(() => cells.value.filter(cell => cell?.mood).length)

watch(() => props.selected, value => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return
  shownDay.value = value
  shownYear.value = Number(value.slice(0, 4))
  shownMonth.value = Number(value.slice(5, 7))
}, { immediate: true })

function emitRange() {
  emit('range-change', { period: 'month', anchor: shownDay.value })
}

const canMoveForward = computed(() => {
  const current = `${shownYear.value}-${String(shownMonth.value).padStart(2, '0')}`
  return current < shanghaiToday.slice(0, 7)
})

function moveMonth(amount) {
  if (amount > 0 && !canMoveForward.value) return
  const next = new Date(shownYear.value, shownMonth.value - 1 + amount, 1)
  shownYear.value = next.getFullYear()
  shownMonth.value = next.getMonth() + 1
  shownDay.value = `${shownYear.value}-${String(shownMonth.value).padStart(2, '0')}-01`
  emitRange()
}

function choose(cell) {
  if (!cell || cell.isFuture) return
  emit('select', cell.date)
}

function goToday() {
  shownDay.value = shanghaiToday
  shownYear.value = Number(shanghaiToday.slice(0, 4))
  shownMonth.value = Number(shanghaiToday.slice(5, 7))
  emit('select', shanghaiToday)
  emitRange()
}
</script>

<template src="../themes/shared/components/MoodCalendar.html"></template>

<style scoped src="../themes/default/v1/components/MoodCalendar.css"></style>
<style scoped src="../themes/moon/v1/components/MoodCalendar.css"></style>
<style scoped src="../themes/sunny/v1/components/MoodCalendar.css"></style>
<style scoped src="../themes/sea/v1/components/MoodCalendar.css"></style>
