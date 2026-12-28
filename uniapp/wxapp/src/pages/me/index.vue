<script setup>
import GuideOverlay from '../../components/GuideOverlay.vue'
import { useGuide, showDemo } from '../../lib/guide.js'
const { current: guideStep, target: guideTarget, above: guideAbove } = useGuide('me')
import { themeClass, moonActive } from '../../themes/runtime.js'
import { nativePromptColors } from '../../themes/default/v1/native.js'

import BottomNav from '../../components/BottomNav.vue'
import { effectiveThemeName, resumeTheme } from '../../themes/runtime.js'
onBottomNavShow(() => resumeTheme())
import { onShow as onBottomNavShow } from '@dcloudio/uni-app'
import { arriveAt } from '../../themes/sea/v1/rail.js'
onBottomNavShow(() => {
  uni.hideTabBar({ animation: false })
  arriveAt('me')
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

import { computed, nextTick, ref } from 'vue'
import { state, storageStatus } from '../../store.js'
import { isApp, isMiniProgram, showMessage } from '../../platform.js'
import { onShow } from '@dcloudio/uni-app'
import { coreApi } from '../../lib/core-api.js'
import {
  CONTENT_SAFETY_MESSAGES,
  describeContentSafetyError,
  pollAvatarReview,
  readPendingAvatarReviewRecord,
  writePendingAvatarReviewOp,
} from '../../lib/content-safety.js'
import { clearSession, createOperationId, downloadAuthedFile, hasSession, getSession } from '../../lib/request.js'
import { loadProfileStats } from '../../lib/profile-stats.js'
import { pendingJobs } from '../../domain.js'
import Icon from '../../components/Icon.vue'
import ReminderDialog from '../../components/ReminderDialog.vue'

const name = ref(state.profile.name)
const loggedIn = ref(false)
const cloudProfile = ref(null)
const cloudError = ref('')
const avatarLocal = ref('')
const profileOpen = ref(false)
const draftName = ref('')
const draftAvatarPath = ref('')
const clearAvatarOnSave = ref(false)
const profileError = ref('')
const profileBusy = ref(false)
const avatarReviewing = ref(false)
const avatarReviewHint = ref('')
const loggingOut = ref(false)
const cancelling = ref(false)
const isWeixinDevTools = ref(false)
const openProfileAfterLogin = ref(false)
const reminderOpen = ref(false)
function closeReminderDialog() {
  reminderOpen.value = false
  if (typeof document !== 'undefined') nextTick(() => document.querySelector('.me-reminder-entry')?.focus())
}
let avatarPollGeneration = 0

const displayName = computed(() => loggedIn.value ? (cloudProfile.value?.display_name || name.value || '访客') : '未登录')
const avatarLetter = computed(() => displayName.value.trim().slice(0, 1) || '访')
const hasCloudAvatar = computed(() => Boolean(cloudProfile.value?.avatar_url && avatarLocal.value))
// Windows 开发者工具对 chooseAvatar 常报 timeout / ENOENT；真机仍走微信头像组件。
const useChooseAvatar = computed(() => isMiniProgram && !isWeixinDevTools.value)
const modalAvatarSrc = computed(() => {
  if (clearAvatarOnSave.value) return ''
  // CS-04: while pending review, never show the unapproved new avatar.
  if (avatarReviewing.value) return avatarLocal.value || ''
  return draftAvatarPath.value || avatarLocal.value || ''
})
const appliedCount = computed(() => state.jobs.filter(job =>
  Boolean(job.applied_on)
  || ['已投递', '沟通中', '面试中', 'Offer'].includes(job.status)
  || job.updates?.some(update => update.status === '已投递')
).length)
const pendingCount = computed(() => pendingJobs(state.jobs).length)
const showProfileStats = false
const cloudStats = ref(null)
const statsError = ref('')
const statsLoading = ref(false)
let statsGeneration = 0
const stats = computed(() => loggedIn.value
  ? (cloudStats.value || { total: '—', applied: '—', pending: '—' })
  : {
    total: storageStatus.readable ? state.jobs.length : '—',
    applied: storageStatus.readable ? appliedCount.value : '—',
    pending: storageStatus.readable ? pendingCount.value : '—',
  })

async function refreshStats() {
  const generation = ++statsGeneration
  const identity = getSession()?.user_id || getSession()?.access_token
  const isCurrent = () => generation === statsGeneration && loggedIn.value
    && identity === (getSession()?.user_id || getSession()?.access_token)
  cloudStats.value = null
  statsError.value = ''
  statsLoading.value = loggedIn.value
  if (!loggedIn.value) return
  try {
    const result = await loadProfileStats(coreApi, isCurrent)
    if (isCurrent()) cloudStats.value = result
  } catch (problem) {
    if (isCurrent()) statsError.value = `统计加载失败：${problem?.message || '请稍后重试'}`
  } finally {
    if (generation === statsGeneration) statsLoading.value = false
  }
}

async function loadAvatarPreview(profile) {
  avatarLocal.value = ''
  if (!profile?.avatar_url) return
  try {
    // Same path `/me/avatar` is reused after review; bust cache so <image> refreshes.
    avatarLocal.value = await downloadAuthedFile(`/me/avatar?t=${Date.now()}`)
  } catch {
    avatarLocal.value = ''
  }
}

function detectWeixinDevTools() {
  try {
    const info = typeof uni.getSystemInfoSync === 'function' ? uni.getSystemInfoSync() : null
    isWeixinDevTools.value = String(info?.platform || '').toLowerCase() === 'devtools'
  } catch {
    isWeixinDevTools.value = false
  }
}

onShow(async () => {
  detectWeixinDevTools()
  // 选相册/微信头像会触发 onHide→onShow；编辑弹窗打开时不能清空草稿或关掉弹窗。
  const editingProfile = profileOpen.value
  if (!editingProfile) {
    cloudProfile.value = null
    cloudError.value = ''
    avatarLocal.value = ''
  }
  loggedIn.value = hasSession()
  if (showProfileStats) void refreshStats()
  name.value = state.profile.name
  if (!loggedIn.value) {
    openProfileAfterLogin.value = false
    writePendingAvatarReviewOp('')
    avatarReviewing.value = false
    avatarReviewHint.value = ''
    return
  }
  try {
    const profile = await coreApi.me()
    cloudProfile.value = profile
    // 已选待上传头像时，保留本地预览，不要被旧云端头像覆盖。
    if (!editingProfile || !draftAvatarPath.value) await loadAvatarPreview(profile)
  } catch (problem) {
    if (!editingProfile) cloudError.value = problem.message
    return
  }
  const pendingOp = readPendingAvatarReviewRecord()
  if (pendingOp.operationId) resumeAvatarReviewPoll(pendingOp.operationId, pendingOp.startedAt)
  if (openProfileAfterLogin.value) {
    openProfileAfterLogin.value = false
    openProfileModal()
  }
})

function describeProfileError(problem) {
  const safety = describeContentSafetyError(problem)
  if (safety) return safety
  const code = problem?.code || ''
  const message = typeof problem?.message === 'string' ? problem.message.trim() : ''
  if (code === 'VALIDATION_FAILED') {
    if (/jpeg|png|webp|Avatar must be/i.test(message)) return '头像仅支持 JPG / PNG / WebP，且不超过 2MB'
    if (/display_name|称呼|1/i.test(message)) return '昵称需为 1～80 个字符'
    return message || '资料内容无效，请检查后重试'
  }
  if (code === 'OPERATION_ID_CONFLICT') return '操作冲突，请稍后再试'
  if (code === 'OPERATION_PROCESSING') return message || '提交仍在确认中，请稍后再试'
  if (code === 'UNAUTHENTICATED' || problem?.status === 401) return '登录已失效，请重新登录'
  return message || '操作失败，请稍后重试'
}

async function settleAvatarReviewResult(result) {
  if (!result || result.state === 'stopped') return
  writePendingAvatarReviewOp('')
  avatarReviewing.value = false
  if (result.state === 'applied') {
    avatarReviewHint.value = ''
    try {
      cloudProfile.value = result.profile || await coreApi.me()
      if (!cloudProfile.value?.avatar_url) {
        cloudProfile.value = await coreApi.me()
      }
      avatarLocal.value = ''
      await loadAvatarPreview(cloudProfile.value)
    } catch (problem) {
      cloudError.value = describeProfileError(problem)
    }
    showMessage('头像已更新')
    return
  }
  // not_applied / failed / timeout: keep previous avatar visible and editable inputs intact.
  const message = result.message || CONTENT_SAFETY_MESSAGES.UNAVAILABLE
  avatarReviewHint.value = ''
  profileError.value = message
  cloudError.value = message
  showMessage(message)
}

async function resumeAvatarReviewPoll(operationId, startedAt = 0) {
  if (!operationId || !loggedIn.value) return
  const generation = ++avatarPollGeneration
  avatarReviewing.value = true
  avatarReviewHint.value = CONTENT_SAFETY_MESSAGES.AVATAR_REVIEWING
  writePendingAvatarReviewOp(operationId, startedAt > 0 ? { startedAt } : {})
  const pending = readPendingAvatarReviewRecord()
  try {
    const result = await pollAvatarReview({
      operationId,
      startedAt: pending.startedAt || startedAt,
      fetchOperation: (id) => coreApi.operation(id),
      // Keep polling even if the page briefly hides; only stop on newer poll or logout.
      shouldContinue: () => generation === avatarPollGeneration && loggedIn.value,
    })
    if (generation !== avatarPollGeneration) return
    await settleAvatarReviewResult(result)
  } catch (problem) {
    if (generation !== avatarPollGeneration) return
    writePendingAvatarReviewOp('')
    avatarReviewing.value = false
    avatarReviewHint.value = ''
    const message = describeProfileError(problem)
    profileError.value = message
    cloudError.value = message
  }
}

function openProfileModal() {
  profileError.value = ''
  draftAvatarPath.value = ''
  clearAvatarOnSave.value = false
  if (loggedIn.value) {
    draftName.value = cloudProfile.value?.display_name || ''
  } else {
    draftName.value = name.value || ''
  }
  profileOpen.value = true
}

function onProfileTap() {
  if (hasSession()) {
    openProfileModal()
    return
  }
  uni.showModal({
    title: '尚未登录',
    content: '请先登录，再编辑头像和资料。',
    confirmText: '前往登录',
    cancelText: '暂不登录',
    success(result) {
      if (!result.confirm) return
      openProfileAfterLogin.value = true
      uni.navigateTo({
        url: '/pages/login/index',
        fail() { openProfileAfterLogin.value = false },
      })
    },
  })
}

function closeProfileModal() {
  if (profileBusy.value) return
  profileOpen.value = false
  profileError.value = ''
  draftAvatarPath.value = ''
  clearAvatarOnSave.value = false
}

function onNicknameInput(event) {
  draftName.value = typeof event?.detail?.value === 'string' ? event.detail.value : ''
}

function onNicknameBlur(event) {
  if (typeof event?.detail?.value === 'string') draftName.value = event.detail.value
}

function onNicknameChange(event) {
  // WeChat nickname keyboard fills via change/blur; keep draft in sync.
  if (typeof event?.detail?.value === 'string') draftName.value = event.detail.value
}

function onNicknameReview(event) {
  if (event?.detail?.pass === false) {
    profileError.value = CONTENT_SAFETY_MESSAGES.REVIEW_REQUIRED
  }
}

function applyAvatarFile(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) return
  draftAvatarPath.value = filePath.trim()
  clearAvatarOnSave.value = false
  profileError.value = ''
  showMessage('已选择头像，请点保存资料')
}

function onChooseAvatar(event) {
  applyAvatarFile(event?.detail?.avatarUrl)
}

function onAvatarPickTap() {
  // chooseAvatar 由微信原生处理；开发者工具或非小程序环境改走相册。
  if (useChooseAvatar.value || profileBusy.value) return
  pickAvatarFromAlbum()
}

function pickAvatarFromAlbum() {
  if (profileBusy.value) return
  uni.chooseImage({
    count: 1,
    sizeType: ['compressed'],
    sourceType: ['album', 'camera'],
    success(result) {
      applyAvatarFile(result.tempFilePaths?.[0])
    },
    fail(error) {
      const message = typeof error?.errMsg === 'string' ? error.errMsg : ''
      if (/cancel|取消/i.test(message)) return
      profileError.value = '未能选择图片，请重试或换一张较小的照片'
    },
  })
}

function markClearAvatar() {
  draftAvatarPath.value = ''
  clearAvatarOnSave.value = true
  profileError.value = ''
}

async function submitProfile() {
  if (profileBusy.value) return
  const nextName = draftName.value.trim()
  if (!nextName) {
    profileError.value = '请填写昵称'
    return
  }

  if (!loggedIn.value || !cloudProfile.value) {
    name.value = nextName
    state.profile.name = nextName
    profileOpen.value = false
    showMessage('本机称呼已保存（非云端）')
    return
  }

  profileBusy.value = true
  profileError.value = ''
  cloudError.value = ''
  let avatarPending = false
  try {
    let profile = cloudProfile.value
    if (draftAvatarPath.value) {
      showMessage('正在上传头像…')
      const uploaded = await coreApi.uploadAvatar(draftAvatarPath.value, createOperationId())
      if (uploaded?.httpStatus === 202) {
        // Keep showing the previous avatar until review applies.
        draftAvatarPath.value = ''
        avatarPending = true
        resumeAvatarReviewPoll(uploaded.operationId)
      } else {
        profile = uploaded?.data || profile
        cloudProfile.value = profile
        await loadAvatarPreview(profile)
      }
    } else if (clearAvatarOnSave.value && profile.avatar_url) {
      profile = await coreApi.clearAvatar()
      cloudProfile.value = profile
      avatarLocal.value = ''
      writePendingAvatarReviewOp('')
      avatarReviewing.value = false
      avatarReviewHint.value = ''
    }

    if (nextName !== (profile.display_name || '')) {
      profile = await coreApi.updateMe(nextName, createOperationId())
      cloudProfile.value = profile
    }

    clearAvatarOnSave.value = false
    if (avatarPending || avatarReviewing.value) {
      profileOpen.value = false
      showMessage(CONTENT_SAFETY_MESSAGES.AVATAR_REVIEWING)
    } else {
      draftAvatarPath.value = ''
      profileOpen.value = false
      showMessage('资料已保存')
    }
  } catch (problem) {
    // Nickname / avatar rejection keeps the draft so the user can edit and retry.
    profileError.value = describeProfileError(problem)
  } finally {
    profileBusy.value = false
  }
}

function cancelAccount() {
  if (cancelling.value || !loggedIn.value) return
  cancelling.value = true
  uni.showModal({
    title: '注销账号？',
    content: '注销后当前会话立即失效，同微信号再次登录将视为新账号。业务数据不会在本机立即物理删除。',
    confirmText: '注销',
    confirmColor: nativePromptColors.cancelAccount,
    success: async (result) => {
      if (!result.confirm) return
      try {
        await coreApi.cancelAccount()
        clearSession()
        writePendingAvatarReviewOp('')
        avatarPollGeneration += 1
        avatarReviewing.value = false
        avatarReviewHint.value = ''
        loggedIn.value = false
        cloudProfile.value = null
        avatarLocal.value = ''
        cloudError.value = ''
        closeProfileModal()
        showMessage('账号已注销')
      } catch (problem) {
        cloudError.value = describeProfileError(problem)
      }
    },
    complete() { cancelling.value = false },
  })
}

function go(path) {
  uni.navigateTo({ url: `/pages/${path}/index` })
}

function openFeedback() {
  if (!isMiniProgram && !isApp) showMessage('请在微信小程序或 App 中提交意见反馈')
}

function logout() {
  if (loggingOut.value || !loggedIn.value) return
  loggingOut.value = true
  uni.showModal({
    title: '退出登录？',
    content: '退出后会清除本机未提交的草稿。',
    confirmText: '退出',
    success(result) {
      if (!result.confirm) return
      try {
        clearSession()
        writePendingAvatarReviewOp('')
        avatarPollGeneration += 1
        avatarReviewing.value = false
        avatarReviewHint.value = ''
        loggedIn.value = false
        cloudProfile.value = null
        cloudError.value = ''
        avatarLocal.value = ''
        closeProfileModal()
        showMessage('已退出登录')
      } catch (problem) {
        cloudError.value = problem?.message || '退出登录失败，请重试'
      }
    },
    complete() { loggingOut.value = false },
  })
}
</script>

<template src="../../themes/shared/pages/me.html"></template>

<style scoped src="../../themes/default/v1/pages/me.css"></style>
<style scoped src="../../themes/moon/v1/pages/me.css"></style>
<style scoped src="../../themes/sunny/v1/pages/me.css"></style>
<style scoped src="../../themes/sea/v1/pages/me.css"></style>
