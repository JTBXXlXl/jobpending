import sea from './sea/v1/platform.json'
import sunny from './sunny/v1/platform.json'
import { seaActive, sunnyActive, moonActive } from './runtime.js'
import moon from './moon/v1/platform.json'
import chrome from './default/v1/platform.json'

// pages.json bakes this default palette for cold start. Runtime updates cover
// foreground/page stack navigation without changing titles or business state.
export function applyThemeChrome() {
  const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []
  const route = pages[pages.length - 1]?.route || ''
  const palette = seaActive.value ? sea.globalStyle : sunnyActive.value ? sunny.globalStyle : moonActive.value ? moon.globalStyle : { ...chrome.globalStyle, ...chrome.routes[route] }
  // #ifdef H5
  // Native page canvas used to inherit App's `page` background. Keep the
  // platform canvas painted even when the themed content is shorter than it.
  if (typeof document !== 'undefined') document.body.style.backgroundColor = palette.backgroundColor
  // #endif
  uni.setNavigationBarColor?.({ frontColor: moonActive.value ? '#ffffff' : '#000000', backgroundColor: palette.navigationBarBackgroundColor, fail() {} })
  uni.setBackgroundColor?.({ backgroundColor: palette.backgroundColor, backgroundColorTop: palette.backgroundColor, backgroundColorBottom: palette.backgroundColor, fail() {} })
  uni.setTabBarStyle?.({ ...(seaActive.value ? sea : sunnyActive.value ? sunny : moonActive.value ? moon : chrome).tabBar, fail() {} })
}
