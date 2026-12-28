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

import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { establishSession, clearSession, exchangeWechatCode, hasSession } from '../../lib/request.js'
import { describeNetworkError, describeWechatLoginError, resolveWechatLoginUi } from '../../lib/wechat-auth.js'
import { isMiniProgram } from '../../platform.js'

const localToken = ref('')
const error = ref('')
const busy = ref(false)
const showDevTools = ref(false)
const signedIn = ref(hasSession())
const agreementAccepted = ref(false)
const isDev = import.meta.env.DEV
const ui = computed(() => resolveWechatLoginUi({ isDev, isMpWeixin: isMiniProgram }))
onShow(() => { signedIn.value = hasSession() })

async function saveLocalSession() {
  if (!ui.value.showDevToken || busy.value) return
  error.value = ''
  busy.value = true
  try {
    await establishSession(localToken.value)
    signedIn.value = true
    localToken.value = ''
    uni.showToast({ title: '本地会话已保存', icon: 'none' })
    uni.navigateBack({ delta: 1 })
  } catch (problem) {
    error.value = problem?.message || '会话保存失败'
  } finally {
    busy.value = false
  }
}

async function loginWithWechat() {
  if (!ui.value.showWechatButton || busy.value) return
  if (!agreementAccepted.value) { error.value = '请先阅读并同意用户服务协议和用户隐私保护指引'; return }
  error.value = ''
  busy.value = true
  try {
    const loginResult = await new Promise((resolve, reject) => {
      uni.login({
        provider: 'weixin',
        success: resolve,
        fail: reject,
      })
    })
    const code = typeof loginResult?.code === 'string' ? loginResult.code : ''
    if (!code) throw new Error('未取得微信登录码，请稍后重试')
    await exchangeWechatCode(code)
    signedIn.value = true
    uni.showToast({ title: '已登录', icon: 'none' })
    uni.navigateBack({ delta: 1 })
  } catch (problem) {
    const raw = problem?.message || problem?.errMsg || ''
    error.value = /request:fail|ERR_|ECONN|net::|Failed to fetch|timeout/i.test(raw)
      ? describeNetworkError(raw)
      : (raw || describeWechatLoginError({}))
  } finally {
    busy.value = false
  }
}

function skipLogin() {
  if (busy.value) return
  uni.navigateBack({
    delta: 1,
    fail() {
      uni.switchTab({ url: '/pages/home/index' })
    },
  })
}

function logout() {
  if (busy.value) return
  uni.showModal({
    title: '退出登录？',
    content: '退出后会清除本机未提交的草稿。',
    confirmText: '退出',
    success(result) {
      if (!result.confirm) return
      clearSession()
      signedIn.value = false
      localToken.value = ''
      error.value = ''
      uni.showToast({ title: '已退出登录', icon: 'none' })
    },
  })
}
</script>

<template src="../../themes/shared/pages/login.html"></template>

<style scoped src="../../themes/default/v1/pages/login.css"></style>
<style scoped src="../../themes/moon/v1/pages/login.css"></style>
<style scoped src="../../themes/sunny/v1/pages/login.css"></style>
<style scoped src="../../themes/sea/v1/pages/login.css"></style>
