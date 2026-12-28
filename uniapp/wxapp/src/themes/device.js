import { shallowRef, computed } from 'vue'
import { releases, themeKey } from './registry.js'

const storageKey = 'gap_device_theme_v1'
function readDeviceTheme() {
  try {
    const key = uni.getStorageSync(storageKey)
    return releases.find(item => themeKey(item) === key)
  } catch { return undefined }
}
const choice = shallowRef(readDeviceTheme())
export const deviceTheme = computed(() => choice.value)
export function saveDeviceTheme(release) {
  const item = releases.find(entry => themeKey(entry) === themeKey(release))
  if (!item) throw new Error('主题不可用')
  if (item === choice.value) return
  uni.setStorageSync(storageKey, themeKey(item))
  choice.value = item
}
