<script setup>
import GuideOverlay from '../../components/GuideOverlay.vue'
import { useGuide, showDemo } from '../../lib/guide.js'
const { current: guideStep, target: guideTarget, above: guideAbove } = useGuide('toolbox')
import { moonToolIcons } from '../../themes/moon/v1/icons.js'
import { themeClass, moonActive } from '../../themes/runtime.js'
import BottomNav from '../../components/BottomNav.vue'
import { onShow as onBottomNavShow } from '@dcloudio/uni-app'
import { arriveAt } from '../../themes/sea/v1/rail.js'
onBottomNavShow(() => {
  uni.hideTabBar({ animation: false })
  arriveAt('toolbox')
  if (guideTarget.value) query.value = ''
})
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

import { computed, ref } from 'vue'
import Icon from '../../components/Icon.vue'

const query = ref('')
const tools = [
  { id: 'cards', title: '求职进度本', desc: '每一次投递，都有迹可循', icon: 'ToolBriefcase', url: '/pages/cards/index', mode: 'navigate' },
  { id: 'interviews', title: '面试复盘本', desc: '把这次经验，留给下一次', icon: 'MessagesSquare', url: '/pages/interviews/index', mode: 'navigate' },
  { id: 'stories', title: '职业经历素材库', desc: '整理那些做得不错的事', icon: 'Layers3', url: '/pages/stories/index', mode: 'navigate' },
  { id: 'skills', title: '技能提升计划', desc: '想学的东西，慢慢来', icon: 'BookOpen', url: '/pages/skills/index', mode: 'navigate' },
  { id: 'followups', title: '待跟进计划', desc: '把下一步安排得更从容', icon: 'CalendarDays', url: '/pages/followups/index', mode: 'tab' },
  { id: 'data', title: '数据管理', desc: '备份记录，打开回收站', icon: 'Data', url: '/pages/data/index', mode: 'navigate' },
]
const lifeTools = [
  { id: 'plan', title: '每日生活计划', desc: '先做好今天的几件小事', icon: 'ToolTodo', url: '/pages/life/index?tool=plan', mode: 'navigate' },
  { id: 'habit', title: '健康习惯打卡', desc: '照顾身体，也照顾节奏', icon: 'ToolHeart', url: '/pages/life/index?tool=habit', mode: 'navigate' },
  { id: 'mood', title: '心情记录本', desc: '给今天的心情留个位置', icon: 'ToolMood', url: '/pages/life/index?tool=mood', mode: 'navigate' },
]
const visibleTools = computed(() => tools.filter(tool => `${tool.title}${tool.desc}`.includes(query.value.trim())))
const visibleLifeTools = computed(() => lifeTools.filter(tool => `${tool.title}${tool.desc}`.includes(query.value.trim())))

function openTool(tool) {
  if (tool.mode === 'tab') uni.switchTab({ url: tool.url })
  else uni.navigateTo({ url: tool.url })
}
</script>

<template src="../../themes/shared/pages/toolbox.html"></template>

<style scoped src="../../themes/default/v1/pages/toolbox.css"></style>
<style scoped src="../../themes/moon/v1/pages/toolbox.css"></style>
<style scoped src="../../themes/sunny/v1/pages/toolbox.css"></style>
<style scoped src="../../themes/sea/v1/pages/toolbox.css"></style>
