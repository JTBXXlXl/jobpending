<script setup>
import { themeClass, moonActive } from '../../themes/runtime.js'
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

import { nextTick, ref } from 'vue'

import { startGuide } from '../../lib/guide.js'
const activeSection = ref(null)
let lastTriggerId = ''

const sections = [
  {
    key: 'start', title: '如何开始记录', hint: '登录、投递卡与保存位置',
    items: [
      { name: '先登录，再建投递卡', detail: '求职进度本和云端概览需要登录。到「工具箱 → 求职进度本」添加岗位，记录投递信息；之后可以补进展、调整状态，并设定下一动作。' },
      { name: '每天到计划页查看', detail: '计划页集中显示求职动作和生活事项。完成一次跟进后，仍可在原计划日期的「历史跟进」里只读回看。' },
      { name: '分清本机和云端', detail: '生活记录、面试复盘、职业经历和技能提升可选「保存在本机」。本机内容不会自动同步到账号；卸载应用或清除本机数据后可能丢失。' },
    ],
  },
  {
    key: 'home', title: '首页看什么', hint: '求职进展、今日计划与心情',
    items: [
      { name: '求职概览', detail: '登录后查看当前账号的投递进展和本周回顾。需要处理岗位时，进入求职进度本查看投递卡。' },
      { name: '今日计划', detail: '显示今天及逾期的未完成求职动作，以及今天未完成的生活事项。点进计划页，可逐项完成或调整。' },
      { name: '今日心情', detail: '记录当天心情；想补充日记或查看以前的记录，可到工具箱的「心情记录本」。' },
    ],
  },
  {
    key: 'tools', title: '工具箱有哪些记录', hint: '投递、复盘、经历与生活记录',
    items: [
      { name: '求职进度本', detail: '添加投递卡，记录进展和状态，并安排下一动作。可在列表里查找或筛选岗位。' },
      { name: '面试复盘本', detail: '面试后记下问题、回答和收获；需要继续练习时，可把复盘加入学习计划。' },
      { name: '职业经历素材库', detail: '整理可用于简历和面试的经历，使用时可复制内容。' },
      { name: '技能提升计划', detail: '写下技能目标和每周安排，完成后记录进度。' },
      { name: '生活小工具与待跟进计划', detail: '每日生活计划记事项，健康习惯按日打卡，心情记录本回看日记；待跟进计划按日期查看动作和事项。' },
    ],
  },
  {
    key: 'plan', title: '怎样安排计划', hint: '日期圆点、待办与历史跟进',
    items: [
      { name: '选日期', detail: '点周历中的一天查看事项，点月份可展开月历。日期下方有圆点，表示那天有已读取到的生活事项或求职跟进；同一天多条也只显示一个点。' },
      { name: '处理今天的事', detail: '可添加或完成生活事项，也可完成、改期或结束求职动作。今天列表还会带出已逾期的未完成动作。' },
      { name: '回看历史跟进', detail: '已完成或结束的求职动作按最终计划日期保留，可在该日的「历史跟进」查看；历史行不提供再次完成或改期。' },
      { name: '学习与习惯', detail: '「本周学一点」记录目标和完成次数；习惯卡片可直接打卡。' },
    ],
  },
  {
    key: 'me', title: '资料与数据如何管理', hint: '个人资料、备份、回收站与提醒',
    items: [
      { name: '个人资料', detail: '登录后点头像或「编辑资料」修改称呼和头像。「我的」里旧投递统计只计算当前设备上的旧记录，不是账号云端总量。' },
      { name: '数据管理', detail: '登录后可申请云端投递或生活记录备份，也可先预览本机生活记录再导入。导出与导入有各自范围，不覆盖全部本机日记和面试复盘。' },
      { name: '回收站', detail: '已删除投递卡可在回收站查看，并在允许期限内申请恢复。' },
      { name: '提醒与反馈', detail: '微信提醒需要主动授权，每次授权只对应有限提醒次数；送达还取决于微信与服务端条件。意见反馈可从「我的」提交。' },
    ],
  },
]

function focusElement(id) {
  if (typeof document !== 'undefined') document.getElementById(id)?.focus()
}

function openHelp(section) {
  lastTriggerId = `help-open-${section.key}`
  activeSection.value = section
  nextTick(() => focusElement('help-close'))
}

function closeHelp() {
  if (!activeSection.value) return
  activeSection.value = null
  nextTick(() => focusElement(lastTriggerId))
}
</script>

<template src="../../themes/shared/pages/help.html"></template>

<style scoped src="../../themes/default/v1/pages/help.css"></style>
<style scoped src="../../themes/moon/v1/pages/help.css"></style>
<style scoped src="../../themes/sunny/v1/pages/help.css"></style>
<style scoped src="../../themes/sea/v1/pages/help.css"></style>
