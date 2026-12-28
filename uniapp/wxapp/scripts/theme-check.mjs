import { readFileSync, readdirSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import postcss from 'postcss'
import { readPresentation } from './theme-source.mjs'
import { releases, themeKey } from '../src/themes/registry.js'

const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)])
const pages = JSON.parse(readFileSync('src/pages.json', 'utf8')).pages
const coverage = []
for (const page of pages) {
  const source = readPresentation(`src/${page.path}.vue`)
  if (!/:class="themeClass" class="[^"]*\bpage\b/.test(source)) throw new Error(`Missing boundary: ${page.path}`)
  coverage.push({ route: page.path, dialogs: (source.match(/role="dialog"/g) || []).length, inlinePresentationRules: (source.match(/\s(?:v-bind:|:)?style=/g) || []).length, template: `themes/shared/pages/${page.path.split('/')[1]}.html` })
}
for (const file of walk('src/themes/shared/components')) {
  if (!/:class="\[?themeClass/.test(readFileSync(file, 'utf8'))) throw Error('Missing component boundary: ' + file)
}
const css = releases.flatMap(r => walk('src/themes/' + themeKey(r))).filter(file => file.endsWith('.css'))
for (const file of css) {
  const source = readFileSync(file, 'utf8')
  if (/@import\s+[^;]*(?:\.\.\/|test-layout)/.test(source)) throw new Error(`Cross theme import: ${file}`)
  const release = releases.find(r => file.replaceAll('\\','/').includes('/' + themeKey(r) + '/'))
  postcss.parse(source).walkRules(rule => {
    if (rule.parent.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return
    if (!rule.selectors.every(selector => selector.includes('.' + release.namespace) && !releases.some(other => other !== release && selector.includes(other.namespace)))) throw new Error(`Unbounded CSS: ${file}: ${rule.selector}`)
  })
}
for (const release of releases) if (!existsSync(`src${release.preview}`)) throw new Error(`Missing preview: ${release.preview}`)
if (releases.map(themeKey).join(',') !== 'default/v1,moon/v1,sunny/v1,sea/v1') throw new Error('Unreviewed nondefault public release')
for (const file of walk('src').filter(file => file.endsWith('.vue'))) {
  const source = readFileSync(file, 'utf8')
  if (file.includes('themes')) continue
  if (/<style[^>]*>\s*[^<\s]/.test(source) && !file.endsWith('App.vue')) throw new Error(`Presentation CSS outside theme: ${file}`)
}
mkdirSync('delivery/theme', { recursive: true })
writeFileSync('delivery/theme/coverage.json', JSON.stringify({ routes: coverage, components: walk('src/themes/shared/components').filter(file => file.endsWith('.html')).map(file => relative('src', file)), cssFiles: css.length, note: 'Source inventory only; not visual/platform acceptance.' }, null, 2))
console.log(`PASS: ${pages.length} routes, ${css.length} bounded theme stylesheets; default + moon + sunny + sea; previews exist`)
