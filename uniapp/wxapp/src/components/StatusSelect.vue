<script setup>
import { themeClass } from '../themes/runtime.js'
import { computed, ref } from 'vue'
import { STATUS_OPTIONS, statusLabel } from '../lib/status-labels.js'

defineOptions({
  virtualHost: true,
  options: {
    virtualHost: true,
    styleIsolation: 'shared',
  },
})

const props = defineProps({
  modelValue: { type: String, default: 'pending_application' },
  options: { type: Array, default: () => STATUS_OPTIONS },
  ariaLabel: { type: String, default: '当前状态' },
})
const emit = defineEmits(['update:modelValue'])
const open = ref(false)
const label = computed(() => statusLabel(props.modelValue))

function toggle() {
  open.value = !open.value
}

function close() {
  open.value = false
}

function choose(code) {
  emit('update:modelValue', code)
  open.value = false
}
</script>

<template src="../themes/shared/components/StatusSelect.html"></template>

<style scoped src="../themes/default/v1/components/StatusSelect.css"></style>
<style scoped src="../themes/moon/v1/components/StatusSelect.css"></style>
<style scoped src="../themes/sunny/v1/components/StatusSelect.css"></style>
<style scoped src="../themes/sea/v1/components/StatusSelect.css"></style>
