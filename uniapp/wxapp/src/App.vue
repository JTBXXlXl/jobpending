<script>
import { guardCurrentPage, installAuthGuard } from './lib/auth-guard.js'
import { recordReminderEntry } from './lib/reminder-landing.js'
import { resumeTheme } from './themes/runtime.js'

export default {
  onLaunch() {
    resumeTheme()
    installAuthGuard()
    // #ifdef APP-PLUS
    // 安卓 WebView 触控与绘制更跟手：关掉弹性滚动并尽快结束启动等待
    try {
      const webview = plus.webview.currentWebview?.()
      if (webview && typeof webview.setStyle === 'function') {
        webview.setStyle({ bounce: 'none', popGesture: 'none' })
      }
    } catch (_) { /* ignore */ }
    // #endif
  },
  onShow(options) {
    resumeTheme()
    recordReminderEntry(options)
    guardCurrentPage()
  },
}
</script>

<style>
@import './themes/default/v1/base.css';
@import './themes/moon/v1/base.css';
@import './themes/sunny/v1/base.css';
@import './themes/sea/v1/base.css';
.page button.guide-focus { z-index: 901!important; box-shadow: 0 0 0 3px #fff, 0 0 0 6px #ffb337!important; }
</style>
