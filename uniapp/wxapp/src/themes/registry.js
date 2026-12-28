// Only bundled, reviewed releases belong in this public registry.
export const DEFAULT_THEME = Object.freeze({ theme_id: 'sea', theme_version: 1 })
export const themeKey = theme => `${theme?.theme_id}/v${theme?.theme_version}`
export const releases = Object.freeze([
  Object.freeze({ theme_id: 'default', theme_version: 1, name: '轻绿日常', description: '熟悉的浅绿与留白，从容记录每一步。', namespace: 'hz-theme-default-v1', preview: '/static/themes/default-v1.png', platforms: ['h5', 'mp-weixin', 'app-plus'], coverage: 'all-routes-and-dialogs' }),
  Object.freeze({ theme_id: 'moon', theme_version: 1, name: '月亮修理铺', description: '和小满、星豆一起，在月光下整理每一步。', namespace: 'hz-theme-moon-v1', preview: '/static/themes/moon/preview.jpeg', platforms: ['h5', 'mp-weixin', 'app-plus'], coverage: 'all-routes-and-dialogs' }),
  Object.freeze({ theme_id:'sunny', theme_version:1, name:'晴天邮局', description:'跟着小晴和阿咕，寄出今天的第一封信。', namespace:'hz-theme-sunny-v1', preview:'/static/themes/sunny/preview.jpg', platforms:['h5','mp-weixin','app-plus'], coverage:'all-routes-and-dialogs' }),
  Object.freeze({ ...DEFAULT_THEME, name:'海风候车室', description:'和阿屿、泡泡一起，在海边小站等下一班车。', namespace:'hz-theme-sea-v1', preview:'/static/themes/sea/preview.jpg', platforms:['h5','mp-weixin','app-plus'], coverage:'all-routes-and-dialogs' }),
])
export function resolveTheme(theme, registry = releases) {
  return registry.find(item => themeKey(item) === themeKey(theme)) || registry.find(item => themeKey(item) === themeKey(DEFAULT_THEME)) || registry[0]
}
export function supportedTheme(theme, registry = releases) {
  return registry.some(item => themeKey(item) === themeKey(theme))
}
