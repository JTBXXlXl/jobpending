import { shallowRef, watch } from 'vue'
import { seaActive } from '../../runtime.js'

// Tab pages have separate, cached navigation components. Only a visible
// destination starts a journey, so failed navigations never move the train.
export const journey = shallowRef(null)
watch(seaActive, () => { journey.value = null })
export function arriveAt(tab) {
  if (!seaActive.value) return
  const from = journey.value?.to || tab
  journey.value = { from, to: tab }
}
