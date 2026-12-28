<script setup>
import { themeClass } from '../themes/runtime.js'
import { ref } from 'vue'

defineOptions({ virtualHost: true, options: { virtualHost: true, styleIsolation: 'shared' } })
defineProps({ modelValue: { type: String, default: '' } })
const emit = defineEmits(['update:modelValue'])
const options = ['Boss直聘', '智联招聘', '前程无忧', '58同城']
const open = ref(false)

function choose(value) {
  emit('update:modelValue', value)
  open.value = false
}
function input(event) {
  emit('update:modelValue', event.detail?.value ?? '')
  open.value = false
}
</script>

<template src="../themes/shared/components/ApplicationChannelField.html"></template>

<style scoped src="../themes/default/v1/components/ApplicationChannelField.css"></style>
<style scoped src="../themes/moon/v1/components/ApplicationChannelField.css"></style>
<style scoped src="../themes/sunny/v1/components/ApplicationChannelField.css"></style>
<style scoped src="../themes/sea/v1/components/ApplicationChannelField.css"></style>
