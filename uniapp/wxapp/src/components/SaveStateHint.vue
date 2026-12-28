<script setup>
import { themeClass } from '../themes/runtime.js'
import { computed } from 'vue'
import { describeSaveState } from '../lib/save-state.js'

const props = defineProps({
  kind: { type: String, default: 'idle' },
  operationId: { type: String, default: '' },
})

const text = computed(() => describeSaveState(props.kind))
</script>

<template src="../themes/shared/components/SaveStateHint.html"></template>

<style scoped src="../themes/default/v1/components/SaveStateHint.css"></style>
<style scoped src="../themes/moon/v1/components/SaveStateHint.css"></style>
<style scoped src="../themes/sunny/v1/components/SaveStateHint.css"></style>
<style scoped src="../themes/sea/v1/components/SaveStateHint.css"></style>
