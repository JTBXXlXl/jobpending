<script setup>
import { themeClass } from '../themes/runtime.js'
import { demo, steps, goStep, finishGuide } from '../lib/guide.js'
const examples = {
  apply: ['添加投递记录', '公司　云帆工作室', '岗位　产品设计师', '填好后点「保存记录」，就能在求职进度本找到这张卡。'],
  progress: ['记录进展', '云帆工作室 · 产品设计师', '今天收到面试邀请', '把沟通内容写下来，保存后就能在投递卡的进展时间线回看。'],
  next: ['待跟进', '明天  10:00', '准备面试作品集', '在投递卡里设定下一动作和时间，计划页就会列出这件事。办完后点「完成」。'],
  cards: ['求职进度本', '云帆工作室 · 产品设计师', '面试中', '按公司或岗位搜索，打开投递卡，就能查看进展或设定下一动作。'],
  plan: ['添加事项', '整理面试笔记', '明天  15:00', '填好事项和时间，保存后可以在计划页查看并勾选完成。'],
  help: ['使用说明', '新手引导', '如何开始记录', '随时从「我的 → 使用说明」回来，重新查看引导或阅读各项功能说明。']
}
function noop() {}
defineProps({ step: Number, above: Boolean })
</script>
<template src="../themes/shared/components/GuideOverlay.html"></template>
<style scoped src="../themes/shared/guide.css"></style>
