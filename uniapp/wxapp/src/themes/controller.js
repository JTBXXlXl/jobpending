import { DEFAULT_THEME, releases, resolveTheme, supportedTheme, themeKey } from './registry.js'

export function createThemeController({ storage, registry = releases, transport = null, operationId, changed = () => {} }) {
  const state = { userId: '', cloud: null, effective: resolveTheme(DEFAULT_THEME, registry), notice: '', error: '', busy: false, pending: null, catalog: [], catalogStatus: 'unavailable' }
  let epoch = 0, readGeneration = 0, catalogGeneration = 0
  const emit = () => changed(state)
  const key = id => `gap_theme_confirmed_v1:${encodeURIComponent(id)}`
  const current = (e, id) => e === epoch && id === state.userId
  function display(preference) {
    state.cloud = preference
    const unavailable = preference.available === false || preference.needsRepair === true
    state.effective = resolveTheme(unavailable ? DEFAULT_THEME : preference, registry)
    state.notice = unavailable ? '该主题已不可用，暂显示默认主题' : supportedTheme(preference, registry) ? '' : '当前版本暂不支持此主题，已显示默认主题'
  }
  function confirmed(preference, e, id) {
    if (!current(e, id)) return false
    if (!preference || !Number.isInteger(preference.revision) || preference.revision < 0 || typeof preference.theme_id !== 'string' || !Number.isInteger(preference.theme_version) || preference.theme_version < 1) throw new Error('主题数据无效，保留当前显示')
    if (state.cloud && preference.revision < state.cloud.revision) return false
    display({ ...preference })
    try { storage.set(key(id), { ...preference }) } catch { state.notice = '主题已确认，本设备缓存保存失败' }
    return true
  }
  function bindSession(session) {
    const id = session?.access_token && typeof session.user_id === 'string' ? session.user_id : ''
    if (id === state.userId) return
    epoch++; readGeneration++; catalogGeneration++
    Object.assign(state, { userId: id, cloud: null, effective: resolveTheme(DEFAULT_THEME, registry), pending: null, busy: false, error: '', notice: '', catalog: [], catalogStatus: transport ? 'idle' : 'unavailable' })
    if (id) {
      try {
        const cached = storage.get(key(id))
        if (cached && Number.isInteger(cached.revision) && cached.revision >= 0 && typeof cached.theme_id === 'string' && Number.isInteger(cached.theme_version) && cached.theme_version > 0) display(cached)
      } catch { state.notice = '主题缓存不可用，暂显示默认主题' }
    }
    emit()
  }
  async function refresh() {
    if (!transport || !state.userId) return
    const e = epoch, id = state.userId, generation = ++readGeneration
    try {
      const preference = await transport.preference()
      if (generation === readGeneration && confirmed(preference, e, id)) state.error = ''
    } catch (error) { if (current(e, id) && generation === readGeneration) state.error = error.message || '网络不可用，保留已确认主题' }
    if (current(e, id)) emit()
  }
  async function loadCatalog() {
    if (!transport) return
    const e = epoch, id = state.userId, generation = ++catalogGeneration
    state.catalogStatus = 'loading'; emit()
    try {
      const items = await transport.catalog()
      if (!current(e, id) || generation !== catalogGeneration) return
      state.catalog = items.filter(item => supportedTheme(item, registry) && item.status === 'active')
      state.catalogStatus = 'ready'
    } catch { if (current(e, id) && generation === catalogGeneration) state.catalogStatus = 'error' }
    if (current(e, id)) emit()
  }
  async function apply(target) {
    if (!state.userId) return { loginRequired: true }
    if (state.busy || state.pending) return { blocked: true }
    if (state.cloud && themeKey(state.cloud) === themeKey(target)) return { unchanged: true }
    if (!transport) { state.error = '云端主题服务尚未接入，当前主题保持不变'; emit(); return { unavailable: true } }
    if (!supportedTheme(target, registry) || !state.catalog.some(item => themeKey(item) === themeKey(target))) return { unavailable: true }
    if (!state.cloud) {
      const e = epoch
      await refresh()
      if (e !== epoch || !state.cloud || state.busy || state.pending) return { refreshRequired: true }
      if (themeKey(state.cloud) === themeKey(target)) return { unchanged: true }
    }
    state.pending = { target: { theme_id: target.theme_id, theme_version: target.theme_version }, revision: state.cloud.revision, operationId: operationId(), startedAt: Date.now() }
    return submitPending()
  }
  async function submitPending() {
    if (!transport || !state.pending || state.busy) return { blocked: true }
    const e = epoch, id = state.userId, pending = state.pending
    state.busy = true; state.error = ''; emit()
    try {
      // Adapter must refuse an expired replay rather than issuing a new ID.
      await transport.apply(pending)
      if (!current(e, id)) return { stale: true }
      // Idempotent response may be older than another device's subsequent write.
      const latest = await transport.preference()
      if (!current(e, id)) return { stale: true }
      confirmed(latest, e, id)
      state.pending = null
      return { confirmed: true, applied: themeKey(latest) === themeKey(pending.target) }
    } catch (error) {
      if (!current(e, id)) return { stale: true }
      if (error.operationExpired === true) {
        state.pending = null
        await refresh()
        if (current(e, id)) state.error = '原操作已过确认期限，已读取当前偏好，请重新选择'
      } else if (error.code === 'THEME_REVISION_CONFLICT') {
        state.pending = null
        await refresh()
        if (current(e, id)) state.error = '主题已在其他设备更新，请重新选择'
      } else if (error.definitive === true) {
        state.pending = null
        state.error = error.message || '主题未切换'
      } else {
        state.error = '应用结果待确认，请恢复网络后确认原操作'
      }
      return { pending: Boolean(state.pending) }
    } finally { if (current(e, id)) { state.busy = false; emit() } }
  }
  function resourceFailure() {
    state.effective = resolveTheme(DEFAULT_THEME, registry)
    state.notice = '主题资源不可用，暂显示默认主题'
    emit()
  }
  return { state, bindSession, refresh, loadCatalog, apply, retryPending: submitPending, resourceFailure }
}
