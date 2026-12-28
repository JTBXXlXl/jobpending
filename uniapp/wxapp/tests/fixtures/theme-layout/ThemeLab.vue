<script setup>
import { ref } from 'vue'
import TestLayout from './TestLayout.vue'
import BottomNav from '../../../src/components/BottomNav.vue'
const variant = ref('default')
const title = ref('未提交的求职草稿与很长很长的标题')
const date = ref('2026-12-02')
</script>
<template>
  <view class="theme-lab">
    <button id="lab-toggle" @click="variant = variant === 'default' ? 'test' : 'default'">切换内部测试主题</button>
    <input id="lab-draft" v-model="title" /><input id="lab-date" v-model="date" />
    <view v-if="variant === 'default'" class="hz-theme-default-v1 page lab-default">
      <view class="topbar"><text class="brand">默认头部</text><text>{{ date }}</text></view>
      <view class="result"><text class="panel-title">{{ title }}</text><text>默认卡片</text></view>
      <BottomNav active="me" />
    </view>
    <TestLayout v-else :title="title" />
  </view>
</template>
