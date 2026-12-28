<script setup>
import { themeClass, moonActive } from '../themes/runtime.js'
import { journey } from '../themes/sea/v1/rail.js'
import { computed, ref } from 'vue'
import { showMessage } from '../platform.js'
import { ensureLoggedIn } from '../lib/auth-guard.js'
const props = defineProps({ active: { type: String, required: true } })
const navigating = ref(false)
const tabs = [
  { id: 'home', label: '首页', icon: 'home' },
  { id: 'toolbox', label: '工具箱', icon: 'toolbox' },
  { id: 'add', label: '新增投递记录' },
  { id: 'followups', label: '计划', icon: 'calendar' },
  { id: 'me', label: '我的', icon: 'user' },
]
const trainStyle = computed(() => {
  const stop = id => tabs.findIndex(tab => tab.id === id)
  const to = stop(props.active)
  const from = journey.value?.to === props.active ? stop(journey.value.from) : to
  return {
    left: ((to + 0.5) * 100 / tabs.length) + '%',
    '--departure': ((from - to) * 100) + '%',
    animationDuration: from === to ? '0ms' : (320 + Math.abs(to - from) * 95) + 'ms',
  }
})
async function open(tab) {
  if (navigating.value) return
  if (tab.id === 'add' && !await ensureLoggedIn()) return
  navigating.value = true
  const options = {
    url: tab.id === 'add' ? '/pages/cards/index?create=1' : `/pages/${tab.id}/index`,
    fail: () => showMessage('页面打开失败，请重试'),
    complete: () => { navigating.value = false },
  }
  if (tab.id === 'add') uni.navigateTo(options)
  else uni.switchTab(options)
}
</script>

<template src="../themes/shared/components/BottomNav.html"></template>

<style scoped src="../themes/default/v1/components/BottomNav.css"></style>
<style scoped src="../themes/moon/v1/components/BottomNav.css"></style>
<style scoped src="../themes/sunny/v1/components/BottomNav.css"></style>
<style scoped src="../themes/sea/v1/components/BottomNav.css"></style>
