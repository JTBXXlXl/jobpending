// 分享只包含公开的产品介绍，不读取账号或求职记录。
export function appMessageShare() {
  return {
    title: '候职录｜从容记录求职进展与日常计划',
    path: '/pages/home/index',
    imageUrl: '/static/brand/logo.png',
  }
}

export function timelineShare() {
  return {
    title: '候职录｜从容记录求职进展与日常计划',
    query: 'share_entry=timeline',
    imageUrl: '/static/brand/logo.png',
  }
}
