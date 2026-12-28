<script setup>
import { themeClass } from '../themes/runtime.js'
import { ref, watch } from 'vue'
import { nowTime } from '../domain.js'

const props = defineProps({ value: { type: String, default: '' } })
const emit = defineEmits(['confirm', 'close'])
const hours = Array.from({ length: 24 }, (_, i) => i)
const minutes = Array.from({ length: 60 }, (_, i) => i)
const wheelValue = ref([0, 0])

watch(() => props.value, value => {
  const [hour, minute] = (value || nowTime()).split(':').map(Number)
  wheelValue.value = [hour || 0, minute || 0]
}, { immediate: true })

function onChange(event) {
  const value = event?.detail?.value
  if (Array.isArray(value) && value.length === 2) wheelValue.value = value
}

function confirm() {
  emit('confirm', wheelValue.value.map(value => String(value).padStart(2, '0')).join(':'))
}
</script>

<template src="../themes/shared/components/TimePickerSheet.html"></template>

<style scoped src="../themes/default/v1/components/TimePickerSheet.css"></style>
<style scoped src="../themes/moon/v1/components/TimePickerSheet.css"></style>
<style scoped src="../themes/sunny/v1/components/TimePickerSheet.css"></style>
<style scoped src="../themes/sea/v1/components/TimePickerSheet.css"></style>
