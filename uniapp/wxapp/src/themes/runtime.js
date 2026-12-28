import { deviceTheme } from './device.js'
import { shallowRef, computed } from 'vue'
import { getSession, createOperationId, request } from '../lib/request.js'
import { onSessionChanged } from '../lib/session-events.js'
import { createThemeController } from './controller.js'

import { createThemeTransport } from './transport.js'
import { platform } from '../platform.js'

const snapshot = shallowRef(null)
export const themeController = createThemeController({
  storage: { get: key => uni.getStorageSync(key), set: (key, value) => uni.setStorageSync(key, value) },
  transport: createThemeTransport(request, platform, uni.getAppBaseInfo?.().appVersion || '0.1.0'),
  operationId: createOperationId,
  changed: state => { snapshot.value = { ...state } },
})
snapshot.value = { ...themeController.state }
export const themeState = computed(() => {
  const state = snapshot.value
  return !state.userId
    ? { ...state, effective: deviceTheme.value || state.effective, catalogStatus: 'unavailable' }
    : state
})
export const effectiveThemeName = computed(() => themeState.value.effective.name)
export const themeClass = computed(() => themeState.value.effective.namespace)
export const moonActive = computed(() => themeClass.value === 'hz-theme-moon-v1')
export function syncThemeSession() {
  try { themeController.bindSession(getSession()) } catch { themeController.bindSession(null) }
}
onSessionChanged(() => {
  const previous = themeController.state.userId
  syncThemeSession()
  if (themeController.state.userId && previous !== themeController.state.userId) {
    void themeController.refresh()
    void themeController.loadCatalog()
  }
})
export function resumeTheme() { syncThemeSession(); void themeController.refresh() }

export const sunnyActive = computed(() => themeClass.value === 'hz-theme-sunny-v1')
export const seaActive = computed(() => themeClass.value === 'hz-theme-sea-v1')
