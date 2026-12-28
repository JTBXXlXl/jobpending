import { countAppliedCards } from '../domain.js'

// Read every page: the list cache contains only records the user has opened.
export async function loadProfileStats(api, isCurrent = () => true) {
  const cards = new Map()
  const cursors = new Set()
  let cursor = ''
  do {
    if (!isCurrent()) return null
    const page = await api.cards(`?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)
    if (!isCurrent()) return null
    if (!Array.isArray(page?.items)) throw new Error('投递记录响应无效')
    for (const card of page.items) cards.set(card.id, card)
    cursor = page.next_cursor || ''
    if (cursor && cursors.has(cursor)) throw new Error('投递记录分页未完成')
    cursors.add(cursor)
  } while (cursor)
  const response = await api.actions('all')
  if (!isCurrent()) return null
  const actions = Array.isArray(response) ? response : response?.items
  if (!Array.isArray(actions)) throw new Error('待跟进响应无效')
  return {
    total: cards.size,
    applied: countAppliedCards([...cards.values()]),
    pending: new Set(actions.filter(action => action.status === 'pending').map(action => action.id)).size,
  }
}
