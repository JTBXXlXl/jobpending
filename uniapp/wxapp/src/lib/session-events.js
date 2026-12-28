const listeners = new Set()
export function onSessionChanged(listener) { listeners.add(listener); return () => listeners.delete(listener) }
export function notifySessionChanged() { for (const listener of listeners) listener() }
