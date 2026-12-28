import { themeClass } from './themes/runtime.js'
import { createSSRApp, watch } from 'vue'
import App from './App.vue'
import { applyThemeChrome } from './themes/platform.js'

export function createApp() {
  const app = createSSRApp(App)
  watch(themeClass, () => applyThemeChrome(), { flush: 'post' })
  app.mixin({ onShow() { applyThemeChrome() } })
  return { app }
}
