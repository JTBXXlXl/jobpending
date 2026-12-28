import { ref, computed, watch, nextTick } from 'vue'
import { onShow, onHide, onResize } from '@dcloudio/uni-app'

export const steps = [
  ['home','apply','记录一次投递','点这里打开投递表单。填好公司和岗位，点「保存记录」即可建卡。'],
  ['home','progress','记录岗位进展','点这里进入求职进度本。打开投递卡，点「记录进展」，保存后就能在时间线回看。'],
  ['home','next','安排待跟进','先在投递卡里「设定下一动作」。点这里打开计划，办完后点「完成」。'],
  ['toolbox','cards','工具箱 · 求职进度本','点这里查看投递卡。可以搜索公司或岗位，也可以按状态和日期筛选。'],
  ['followups','plan','计划 · 添加事项','点这里打开新增事项窗口，写下要做的事，选好日期和时间后保存。'],
  ['me','help','我的 · 使用说明','点这里查看各项功能的说明。想再看一次引导，也可以从这里进入。']
].map(([page,id,title,tip]) => ({ page,id,title,tip }))
// No navigation to protected routes or business writes during the tour.
export const demo = ref(false)
export function showDemo() { demo.value = true }
const index = ref(-1)
export function finishGuide() {
  if (index.value < 0) return
  demo.value = false
  index.value = -1
  try { uni.setStorageSync('gap_guide_seen', true) }
  catch { uni.showToast({title:'引导状态未保存',icon:'none'}) }
}
export function goStep(n) {
  demo.value = false
  if (!steps[n]) return finishGuide()
  const page = steps[n].page
  const stack = getCurrentPages()
  const route = 'pages/' + page + '/index'
  index.value = n
  if (stack[stack.length - 1]?.route !== route) {
    uni.switchTab({ url:'/' + route, fail() {
      index.value = -1
      uni.showToast({title:'页面打开失败',icon:'none'})
    } })
  }
}
export function startGuide() { goStep(0) }

export function useGuide(page) {
  const current = computed(() => steps[index.value]?.page === page ? index.value : -1)
  const target = computed(() => steps[current.value]?.id || '')
  const above = ref(false)
  let timer
  function align() {
    clearTimeout(timer)
    const id = target.value
    if (!id) return
    // Measure the live control again after scroll and any banner layout.
    let attempts = 0
    function measure() {
      if (target.value !== id) return
      const q = uni.createSelectorQuery()
      q.select('.guide-focus').boundingClientRect()
      q.selectViewport().scrollOffset()
      q.exec(([rect, scroll]) => {
        if (target.value !== id) return
        if (++attempts > 6) return finishGuide()
        if (!rect) { timer = setTimeout(measure, 120); return }
        const h = uni.getWindowInfo().windowHeight
        above.value = rect.top > h / 2
        if (rect.top < 18 || rect.bottom > h - 125) {
          uni.pageScrollTo({ scrollTop: Math.max(0, scroll.scrollTop + rect.top - h * .25), duration:0 })
          timer = setTimeout(measure, 140)
        } else if (attempts < 3) timer = setTimeout(measure, 240)
      })
    }
    nextTick(() => { timer = setTimeout(measure, 60) })
  }
  watch(target, align)
  onShow(align)
  onResize(align)
  onHide(() => { clearTimeout(timer); if (target.value) finishGuide() })
  return { current, target, above }
}
