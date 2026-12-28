import { nativePromptColors } from './themes/default/v1/native.js'
// 平台能力集中在这里；业务页面不直接调用 wx、plus 或浏览器 API。
export const platform = process.env.UNI_PLATFORM || 'mp-weixin'
export const isMiniProgram = platform === 'mp-weixin'
export const isApp = platform === 'app-plus'

export function requestReminderPermission(templateId) {
  if (!isMiniProgram || typeof wx === 'undefined' || typeof wx.requestSubscribeMessage !== 'function') {
    return Promise.reject(new Error('微信提醒仅在微信小程序中可订阅'))
  }
  return new Promise((resolve, reject) => {
    wx.requestSubscribeMessage({
      tmplIds: [templateId],
      success: result => resolve(result?.[templateId] || 'cancel'),
      fail: error => reject(new Error(error?.errMsg || '微信订阅请求未完成')),
    })
  })
}

export function makeId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function confirmDelete(title) {
  return new Promise(resolve => {
    uni.showModal({ title: '删除投递卡', content: `确定删除“${title}”及其进展记录吗？此操作不可撤销。`, confirmColor: nativePromptColors.deleteCard, success: result => resolve(Boolean(result.confirm)), fail: () => resolve(false) })
  })
}

export function showMessage(message) { uni.showToast({ title: message, icon: 'none' }) }

export function focusThemeControl(selector) {
  // #ifdef H5
  if (typeof document !== 'undefined') document.querySelector(selector)?.focus()
  // #endif
}

// 微信菜单能力与朋友圈单页落地集中适配；其他端不调用微信分享 API。
export function showAppShareMenu() {
  if (!isMiniProgram) return
  uni.showShareMenu({
    menus: ['shareAppMessage', 'shareTimeline'],
    fail: () => showMessage('分享菜单暂不可用，请稍后重试'),
  })
}

export function openTimelineEntry(options = {}) {
  // 朋友圈不能指定 path，使用无业务参数的公开标记回到首页。
  if (!isMiniProgram || options.share_entry !== 'timeline') return
  const pages = getCurrentPages()
  if (pages[pages.length - 1]?.route !== 'pages/home/index') {
    uni.reLaunch({ url: '/pages/home/index', fail: () => showMessage('请从底部导航进入首页') })
  }
}
