export const STATUS_OPTIONS = [
  ['pending_application', '待投递'],
  ['applied', '已投递'],
  ['contacting', '沟通中'],
  ['interviewing', '面试中'],
  ['offer', 'Offer'],
  ['hired', '已入职'],
  ['rejected', '未通过'],
  ['withdrawn', '主动放弃'],
  ['position_closed', '岗位关闭'],
]

export function statusLabel(code) {
  if (code === 'closed') return '历史结束（原因未填写）'
  return STATUS_OPTIONS.find(item => item[0] === code)?.[1] || code || '未知'
}

export function statusClassIndex(code) {
  const index = STATUS_OPTIONS.findIndex(item => item[0] === code)
  if (code === 'hired') return 4
  return index >= 0 && index < 5 ? index : 5
}

export function companyMark(card) {
  const source = (card?.company || card?.title || '?').trim()
  return source.slice(0, 1) || '?'
}
