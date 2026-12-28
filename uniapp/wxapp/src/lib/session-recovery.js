export class SessionRecoveryError extends Error {}

// Retry only an authentication rejection: failed writes must never be replayed
// after a timeout or an ambiguous server error.
export function createSessionRecovery({ getSession, renew, canRenew }) {
  let pending = null
  return async function withSession(send) {
    const original = getSession()
    if (!original?.access_token) throw new SessionRecoveryError('请先登录')
    let result = await send(original.access_token)
    if (result.status !== 401) return result
    const current = getSession()
    if (!current?.access_token || current.user_id !== original.user_id) {
      throw new SessionRecoveryError('登录状态已改变，请重新打开当前页面')
    }
    if (current.access_token === original.access_token) {
      if (!canRenew(current)) throw new SessionRecoveryError('登录已过期，请重新登录')
      if (!pending || pending.token !== current.access_token) {
        const entry = { token: current.access_token }
        entry.promise = Promise.resolve().then(() => renew(current)).finally(() => {
          if (pending === entry) pending = null
        })
        pending = entry
      }
      try { await pending.promise }
      catch { throw new SessionRecoveryError('登录状态恢复失败，请稍后重试或重新登录') }
    }
    const restored = getSession()
    if (!restored?.access_token || restored.user_id !== original.user_id) {
      throw new SessionRecoveryError('登录状态已改变，请重新打开当前页面')
    }
    result = await send(restored.access_token)
    if (result.status === 401) throw new SessionRecoveryError('登录已过期，请重新登录')
    return result
  }
}
