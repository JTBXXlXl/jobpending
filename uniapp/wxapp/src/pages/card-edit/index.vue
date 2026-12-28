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

import { onLoad } from '@dcloudio/uni-app'

onLoad(options => {
  // #ifdef MP-WEIXIN
  if (options?.share_entry === 'timeline') return
  // #endif
  const id = options?.id ? encodeURIComponent(options.id) : ''
  const url = id ? `/pages/cards/index?id=${id}&edit=1` : '/pages/cards/index?create=1'
  uni.redirectTo({ url })
})
</script>

<template src="../../themes/shared/pages/card-edit.html"></template>
