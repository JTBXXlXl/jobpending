<script setup>
import { themeClass } from '../themes/runtime.js'
import { computed, ref } from 'vue'

defineOptions({
  virtualHost: true,
  options: {
    virtualHost: true,
    styleIsolation: 'shared',
  },
})

const props = defineProps({
  modelValue: { type: String, default: '' },
  options: { type: Array, required: true },
  ariaLabel: { type: String, default: '请选择' },
  placeholder: { type: String, default: '请选择' },
})
const emit = defineEmits(['update:modelValue'])
const open = ref(false)
const label = computed(() => {
  const found = props.options.find(item => item[0] === props.modelValue)
  return found ? found[1] : props.placeholder
})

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

<template src="../themes/shared/components/OptionSelect.html"></template>

<style scoped src="../themes/default/v1/components/OptionSelect.css"></style>
<style scoped src="../themes/moon/v1/components/OptionSelect.css"></style>
<style scoped src="../themes/sunny/v1/components/OptionSelect.css"></style>
<style scoped src="../themes/sea/v1/components/OptionSelect.css"></style>
