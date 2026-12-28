<script setup>
defineProps({ title: String })
</script>
<template>
  <view class="hz-theme-test-layout-v1 test-layout">
    <view class="test-rail bottom-nav"><text>仅测试布局</text><button>我的</button><button>计划</button></view>
    <view class="test-main"><view class="test-header topbar"><text>{{ title }}</text><text>独立模板树</text></view><view class="test-card result">测试卡片：窄列、侧栏导航和较大间距</view></view>
  </view>
</template>
<style scoped>
.hz-theme-test-layout-v1.test-layout { display: flex; min-height: 360px; gap: 24px; padding: 16px; box-sizing: border-box; color: #25203c; background: #eeeaf6; font: 16px/1.5 sans-serif; }
.hz-theme-test-layout-v1 .test-rail { display: flex; flex-direction: column; gap: 20px; width: 72px; flex-shrink: 0; padding: 12px; background: #d9d0eb; }
.hz-theme-test-layout-v1 .test-main { min-width: 0; flex: 1; }
.hz-theme-test-layout-v1 .test-header { display: flex; flex-direction: column-reverse; gap: 22px; margin-bottom: 34px; }
.hz-theme-test-layout-v1 .test-card { padding: 38px 12px; border: 3px solid #76658a; background: white; }
.hz-theme-test-layout-v1 button { margin: 0; padding: 8px; font: inherit; color: inherit; background: white; }
</style>
