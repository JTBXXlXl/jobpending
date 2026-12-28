<script setup>
import { themeClass } from '../themes/runtime.js'
import { computed, ref, watch } from 'vue'
import { today } from '../domain.js'

defineOptions({
  virtualHost: true,
  options: {
    virtualHost: true,
    styleIsolation: 'shared',
  },
})

const props = defineProps({
  checkedDays: { type: Array, default: () => [] },
  selected: { type: String, default: '' },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
})
const emit = defineEmits(['range-change'])

const shanghaiToday = today()

const shownYear = ref(Number(shanghaiToday.slice(0, 4)))
const shownMonth = ref(Number(shanghaiToday.slice(5, 7)))
const shownDay = ref(shanghaiToday)
const period = ref('week')
const dateText = value => value.toISOString().slice(0, 10)
const weekStart = value => {
  const day = new Date(`${value}T12:00:00Z`)
  day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7)
  return day
}
const monthLabel = computed(() => period.value === 'month'
  ? `${shownYear.value} 年 ${shownMonth.value} 月`
  : `${dateText(weekStart(shownDay.value))} 起一周`)
const checkedSet = computed(() => new Set(
  (Array.isArray(props.checkedDays) ? props.checkedDays : []).filter(value => /^\d{4}-\d{2}-\d{2}$/.test(value)),
))

const cells = computed(() => {
  if (period.value === 'week') {
    const monday = weekStart(shownDay.value)
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(monday)
      date.setUTCDate(monday.getUTCDate() + index)
      const text = dateText(date)
      return { day: Number(text.slice(-2)), date: text, checked: checkedSet.value.has(text), isToday: text === shanghaiToday, isSelected: text === props.selected, isFuture: text > shanghaiToday }
    })
  }
  const firstWeekday = new Date(shownYear.value, shownMonth.value - 1, 1).getDay()
  const leading = (firstWeekday + 6) % 7
  const count = new Date(shownYear.value, shownMonth.value, 0).getDate()
  const monthPrefix = `${shownYear.value}-${String(shownMonth.value).padStart(2, '0')}`
  return [
    ...Array.from({ length: leading }, () => null),
    ...Array.from({ length: count }, (_, index) => {
      const day = index + 1
      const date = `${monthPrefix}-${String(day).padStart(2, '0')}`
      const checked = checkedSet.value.has(date)
      return {
        day,
        date,
        checked,
        isToday: date === shanghaiToday,
        isSelected: date === props.selected,
        isFuture: date > shanghaiToday,
      }
    }),
  ]
})

const checkedCount = computed(() => cells.value.filter(cell => cell?.checked).length)

watch(() => props.selected, value => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return
  shownDay.value = value
  shownYear.value = Number(value.slice(0, 4))
  shownMonth.value = Number(value.slice(5, 7))
}, { immediate: true })

const canMoveForward = computed(() => {
  if (period.value === 'week') return shownDay.value < shanghaiToday
  const current = `${shownYear.value}-${String(shownMonth.value).padStart(2, '0')}`
  return current < shanghaiToday.slice(0, 7)
})

function moveMonth(amount) {
  if (amount > 0 && !canMoveForward.value) return
  if (period.value === 'week') {
    const next = new Date(`${shownDay.value}T12:00:00Z`)
    next.setUTCDate(next.getUTCDate() + 7 * amount)
    const nextText = dateText(next)
    if (amount > 0 && nextText > shanghaiToday) {
      shownDay.value = shanghaiToday
    } else {
      shownDay.value = nextText
    }
    shownYear.value = Number(shownDay.value.slice(0, 4))
    shownMonth.value = Number(shownDay.value.slice(5, 7))
    emit('range-change', { period: period.value, anchor: shownDay.value })
    return
  }
  const next = new Date(shownYear.value, shownMonth.value - 1 + amount, 1)
  shownYear.value = next.getFullYear()
  shownMonth.value = next.getMonth() + 1
  shownDay.value = `${shownYear.value}-${String(shownMonth.value).padStart(2, '0')}-01`
  emit('range-change', { period: period.value, anchor: shownDay.value })
}

function setPeriod(value) {
  period.value = value
  emit('range-change', { period: period.value, anchor: shownDay.value })
}

function goToday() {
  shownDay.value = shanghaiToday
  shownYear.value = Number(shanghaiToday.slice(0, 4))
  shownMonth.value = Number(shanghaiToday.slice(5, 7))
  emit('range-change', { period: period.value, anchor: shownDay.value })
}
</script>

<template src="../themes/shared/components/HabitCalendar.html"></template>

<style scoped src="../themes/default/v1/components/HabitCalendar.css"></style>
<style scoped src="../themes/moon/v1/components/HabitCalendar.css"></style>
<style scoped src="../themes/sunny/v1/components/HabitCalendar.css"></style>
<style scoped src="../themes/sea/v1/components/HabitCalendar.css"></style>
