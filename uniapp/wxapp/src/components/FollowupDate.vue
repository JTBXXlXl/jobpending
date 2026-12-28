<script setup>
import { themeClass } from '../themes/runtime.js'
import { computed } from 'vue'
import { formatDisplayDateTime } from '../lib/datetime-display.js'

defineOptions({ virtualHost: true, options: { virtualHost: true, styleIsolation: 'shared' } })
const props = defineProps({ dueOn: { type: String, default: '' }, disabled: { type: Boolean, default: false } })
const emit = defineEmits(['edit'])
const dateLabel = computed(() => /^\d{4}-\d{2}-\d{2}$/.test(props.dueOn) ? formatDisplayDateTime(props.dueOn, { withTime: false }) : '日期暂不可用')
function edit() { if (!props.disabled) emit('edit') }
</script>

<template src="../themes/shared/components/FollowupDate.html"></template>

<style scoped src="../themes/default/v1/components/FollowupDate.css"></style>
<style scoped src="../themes/moon/v1/components/FollowupDate.css"></style>
<style scoped src="../themes/sunny/v1/components/FollowupDate.css"></style>
<style scoped src="../themes/sea/v1/components/FollowupDate.css"></style>
