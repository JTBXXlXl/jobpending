import { createApp } from 'vue'
import ThemeLab from './ThemeLab.vue'
export function mountThemeLab(container) {
  const app = createApp(ThemeLab)
  app.mount(container)
  return () => app.unmount()
}
