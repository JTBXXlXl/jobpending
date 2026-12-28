<script setup>
import { themeClass } from '../themes/runtime.js'
import { computed } from 'vue'

const props = defineProps({
  name: { type: String, default: 'Sprout' },
  size: { type: [Number, String], default: 20 },
})

import { assets, glyphs } from '../themes/default/v1/icons.js'

const glyph = computed(() => glyphs[props.name] || glyphs.Sprout)
const source = computed(() => assets[props.name] || '')
const box = computed(() => `${Number(props.size) * 2}rpx`)
</script>

<template src="../themes/shared/components/Icon.html"></template>

<style scoped src="../themes/default/v1/components/Icon.css"></style>
<style scoped src="../themes/moon/v1/components/Icon.css"></style>
<style scoped src="../themes/sunny/v1/components/Icon.css"></style>
<style scoped src="../themes/sea/v1/components/Icon.css"></style>
