<script setup>
import { themeClass } from '../../themes/runtime.js'
// #ifdef MP-WEIXIN
// 在页面显式注册，确保编译器生成两个分享能力声明。
import { onLoad as onShareEntryLoad, onShow as onShareMenuShow, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { appMessageShare, timelineShare } from '../../lib/app-share.js'
import { showAppShareMenu, openTimelineEntry } from '../../platform.js'
onShareEntryLoad(openTimelineEntry)
onShareMenuShow(showAppShareMenu)
onShareAppMessage(appMessageShare)
onShareTimeline(timelineShare)
// #endif

import { SERVICE_AGREEMENT_SECTIONS, SERVICE_AGREEMENT_META, SERVICE_AGREEMENT_INTRO } from '../../lib/service-agreement.js'
</script>

<template src="../../themes/shared/pages/agreement.html"></template>

<style scoped src="../../themes/default/v1/pages/agreement.css"></style>
<style scoped src="../../themes/moon/v1/pages/agreement.css"></style>
<style scoped src="../../themes/sunny/v1/pages/agreement.css"></style>
<style scoped src="../../themes/sea/v1/pages/agreement.css"></style>
