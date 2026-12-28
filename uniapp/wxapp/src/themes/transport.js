import { SessionRecoveryError } from '../lib/session-recovery.js'

export function createThemeTransport(request, platform, version) {
  const client_platform = platform === 'app-plus' ? 'app' : platform
  async function send(options) {
    const { status, data } = await request(options).catch(error => {
      if (error instanceof SessionRecoveryError) error.definitive = true
      throw error
    })
    if (status === 200) return data
    const message = data?.code === 'THEME_NOT_AVAILABLE' ? '主题已不可用，请刷新列表' : '主题同步失败，请稍后重试'
    throw Object.assign(new Error(message), {
      code: data?.code,
      definitive: [400, 401, 403, 404, 409, 422].includes(status),
    })
  }
  return {
    async catalog() {
      const data = await send({ method: 'GET', path: '/themes?platform=' + client_platform })
      return data.items.map(item => ({ ...item, theme_version: item.version }))
    },
    async preference() {
      const data = await send({ method: 'GET', path: '/me/theme' })
      return { ...data, available: data.selectable, needsRepair: data.needs_repair }
    },
    async apply({ target, revision, operationId, startedAt }) {
      if (Date.now() - startedAt >= 45 * 86400000) {
        throw Object.assign(new Error('操作已过期'), { operationExpired: true })
      }
      return send({
        method: 'PUT', path: '/me/theme',
        headers: { 'Operation-Id': operationId, 'If-Match': '"' + revision + '"' },
        body: { ...target, client_platform, client_version: version,
          reason: target.theme_id === 'sea' ? 'user_restore_default' : 'user_apply' },
      })
    },
  }
}
