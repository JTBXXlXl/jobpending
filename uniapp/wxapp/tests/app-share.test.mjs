import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readPresentation } from '../scripts/theme-source.mjs'
import { appMessageShare, timelineShare } from '../src/lib/app-share.js'
import { showAppShareMenu, openTimelineEntry } from '../src/platform.js'

const read = path => readPresentation(new URL(path, import.meta.url))

test('每个页面显式注册两种分享，避免菜单缺失或编译器漏声明', () => {
  for (const { path } of JSON.parse(read('../src/pages.json')).pages) {
    const source = read(`../src/${path}.vue`)
    assert.match(source, /onShareAppMessage\(appMessageShare\)/, path)
    assert.match(source, /onShareTimeline\(timelineShare\)/, path)
    assert.match(source, /onShareMenuShow\(showAppShareMenu\)/, path)
    assert.match(source, /onShareEntryLoad\(openTimelineEntry\)/, path)
  }
  assert.match(read('../src/pages/me/index.vue'), /class="me-setting-row me-share-entry" open-type="share"/)
})

test('分享参数固定且不包含当前页面和用户数据', () => {
  const friend = appMessageShare({ token: 'private', id: 'private' })
  assert.equal(friend.path, '/pages/home/index')
  assert.equal(timelineShare().query, 'share_entry=timeline')
  assert.equal(friend.title, timelineShare().title)
  assert.ok(readFileSync(new URL(`../src${friend.imageUrl}`, import.meta.url)).length)
  friend.title = 'changed'
  assert.notEqual(appMessageShare().title, 'changed')
})

test('菜单显式开启两种分享；朋友圈从业务页回首页，普通进入不跳转', () => {
  const previousUni = globalThis.uni
  const previousPages = globalThis.getCurrentPages
  const calls = []
  globalThis.uni = {
    showShareMenu: options => calls.push(options),
    reLaunch: options => calls.push(options),
    showToast: options => calls.push(options),
  }
  globalThis.getCurrentPages = () => [{ route: 'pages/card-detail/index' }]
  try {
    showAppShareMenu()
    assert.deepEqual(calls[0].menus, ['shareAppMessage', 'shareTimeline'])
    calls[0].fail()
    assert.equal(calls[1].icon, 'none')
    openTimelineEntry({ id: 'example' })
    assert.equal(calls.length, 2)
    openTimelineEntry({ share_entry: 'timeline' })
    assert.equal(calls[2].url, '/pages/home/index')
    globalThis.getCurrentPages = () => [{ route: 'pages/home/index' }]
    openTimelineEntry({ share_entry: 'timeline' })
    assert.equal(calls.length, 3)
  } finally {
    globalThis.uni = previousUni
    globalThis.getCurrentPages = previousPages
  }
})
