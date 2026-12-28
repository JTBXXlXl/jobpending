<script setup>
import { themeClass } from '../themes/runtime.js'
defineProps({
  text: {
    type: String,
    default: '该云端能力暂未开放。可打开「保存在本机」继续记录，或稍后再试。',
  },
})
</script>

<template src="../themes/shared/components/FeatureDisabledBanner.html"></template>

<style scoped src="../themes/default/v1/components/FeatureDisabledBanner.css"></style>
<style scoped src="../themes/moon/v1/components/FeatureDisabledBanner.css"></style>
<style scoped src="../themes/sunny/v1/components/FeatureDisabledBanner.css"></style>
<style scoped src="../themes/sea/v1/components/FeatureDisabledBanner.css"></style>
