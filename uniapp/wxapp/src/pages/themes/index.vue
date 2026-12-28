<script setup>
import { themeClass, moonActive } from '../../themes/runtime.js'
import { ref, computed, nextTick, watch } from 'vue'
import { onShow } from '@dcloudio/uni-app'
// #ifdef MP-WEIXIN
import { onLoad as onShareEntryLoad, onShow as onShareMenuShow, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { appMessageShare, timelineShare } from '../../lib/app-share.js'
import { showAppShareMenu, openTimelineEntry } from '../../platform.js'
onShareEntryLoad(openTimelineEntry)
onShareMenuShow(showAppShareMenu)
onShareAppMessage(appMessageShare)
onShareTimeline(timelineShare)
// #endif
import { themeController, themeState, resumeTheme } from '../../themes/runtime.js'
import { saveDeviceTheme } from '../../themes/device.js'

import { releases, themeKey } from '../../themes/registry.js'
import { promptLogin } from '../../lib/auth-guard.js'
import { showMessage, focusThemeControl } from '../../platform.js'

const preview = ref(null)
watch(() => themeState.value.userId, () => { preview.value = null })
const supported = computed(() => themeState.value.catalogStatus === 'ready'
  ? releases.filter(release => themeState.value.catalog.some(item => themeKey(item) === themeKey(release)))
  : releases)
onShow(() => { preview.value = null; resumeTheme(); if (themeState.value.userId) void themeController.loadCatalog() })
function openPreview(release) { preview.value = release; nextTick(() => focusThemeControl('.theme-preview-close')) }
function closePreview() {
  if (!preview.value) return
  const selector = '.preview-' + preview.value?.theme_id
  preview.value = null
  nextTick(() => focusThemeControl(selector))
}
async function apply(release) {
  if (themeState.value.catalogStatus === 'unavailable') {
    if (themeState.value.busy || themeState.value.pending || themeKey(release) === themeKey(themeState.value.effective)) return
    try { saveDeviceTheme(release) }
    catch { showMessage('主题未保存，请检查本机存储后重试'); return }
    closePreview()

    showMessage('本机已应用「' + release.name + '」')
    return
  }
  const result = await themeController.apply(release)
  if (result.loginRequired) {
    closePreview()
    await promptLogin({ content: '登录后可保存账号的主题偏好。' })
  }
  if (result.confirmed) { closePreview(); showMessage(result.applied ? `已应用「${themeState.value.effective.name}」` : '主题已在其他设备更新，已显示最新偏好') }
}
</script>

<template src="../../themes/shared/pages/themes.html"></template>
<style scoped src="../../themes/default/v1/pages/themes.css"></style>
<style scoped src="../../themes/moon/v1/pages/themes.css"></style>
<style scoped src="../../themes/sunny/v1/pages/themes.css"></style>
<style scoped src="../../themes/sea/v1/pages/themes.css"></style>
