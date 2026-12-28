<script setup>
import { themeClass, moonActive } from '../themes/runtime.js'
const props = defineProps({
  modelValue: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  label: { type: String, default: '保存在本机' },
  showHint: { type: Boolean, default: true },
  hintOn: { type: String, default: '仅当前设备可见，不上传云端' },
  hintOff: { type: String, default: '默认保存到云端（需登录）' },
  compact: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue'])
</script>

<template src="../themes/shared/components/LocalSaveSwitch.html"></template>

<style scoped src="../themes/default/v1/components/LocalSaveSwitch.css"></style>
<style scoped src="../themes/moon/v1/components/LocalSaveSwitch.css"></style>
<style scoped src="../themes/sunny/v1/components/LocalSaveSwitch.css"></style>
<style scoped src="../themes/sea/v1/components/LocalSaveSwitch.css"></style>
