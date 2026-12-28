// Split the compiled mini-program without changing any route or the H5/App manifests.
import { readFileSync, writeFileSync, readdirSync, statSync, renameSync, unlinkSync, existsSync } from 'node:fs'
import { join, posix } from 'node:path'
import { createHash } from 'node:crypto'
const dist = 'dist/build/mp-weixin'
const read = path => readFileSync(join(dist, path))
const hash = path => createHash('sha256').update(read(path)).digest('hex')
const images = readdirSync('src/static', {recursive:true})
  .filter(name => /\.(png|jpe?g|webp|gif)$/i.test(name))
  .map(name => '/static/' + name.replaceAll('\\','/'))
const original = new Map(images.map(path => [path, createHash('sha256').update(readFileSync(join('src',path))).digest('hex')]))
const moved = new Map()
const manifest = join(dist, 'app.json')
const app = JSON.parse(readFileSync(manifest, 'utf8'))
const tabs = new Set(app.tabBar.list.map(item => item.pagePath))
const subPackages = app.subPackages || []
for (const page of app.pages) {
  if (tabs.has(page) || !/^pages\/[^/]+\/index$/.test(page)) continue
  subPackages.push({ root: page.slice(0, -6), pages: ['index'] })
}
app.pages = app.pages.filter(page => !subPackages.some(pkg => page.startsWith(pkg.root + '/')))
app.subPackages = subPackages
writeFileSync(manifest, JSON.stringify(app, null, 2))
const project = join(dist, 'project.config.json')
const config = JSON.parse(readFileSync(project, 'utf8'))
Object.assign(config.setting, { minified:true, minifyWXSS:true, minifyWXML:true })
writeFileSync(project, JSON.stringify(config, null, 2))

// Keep component registrations, lazy factories and their imports in sync.
for (const [root, names] of Object.entries({
  'pages/cards': ['CardCreateDialog','CardEditDialog','CardDetailDialog','DateRangePicker','ApplicationChannelField'],
  'pages/life': ['MoodCalendar','HabitCalendar'],
})) {
  if (!subPackages.some(pkg => pkg.root === root)) throw Error('Missing package ' + root)
  for (const name of names) {
    for (const ext of ['js','json','wxss','wxml']) {
      const file = name + '.' + ext
      renameSync(join(dist,'components',file), join(dist,root,file))
    }
  }
  for (const name of ['index', ...names]) {
    for (const ext of ['js','json']) {
      const file = join(dist,root,name+'.'+ext)
      const code = readFileSync(file,'utf8').replace(/"(\.\.?\/[^"]+)"/g, (match, path) => {
        const target = posix.join(name === 'index' ? root : 'components', path)
        if (names.some(n => target === 'components/'+n || target === 'components/'+n+'.js'))
          return '"./' + posix.basename(target) + '"'
        if (name === 'index' || !existsSync(join(dist,target.endsWith('.js') ? target : target+'.js'))) return match
        return '"' + posix.relative(root,target) + '"'
      })
      writeFileSync(file,code)
    }
  }
}
// The themes page alone uses these full-size previews. Keep the shared
// thumbnails in the main package for navigation and other pages.
const registry = join(dist, 'themes/registry.js')
let source = readFileSync(registry, 'utf8')
for (const asset of ['moon/preview.jpeg', 'sunny/preview.jpg']) {
  const from = '/static/themes/' + asset
  const to = '/pages/themes/' + asset.replace('/', '-')
  if (!source.includes(from)) throw Error('Missing theme preview reference: ' + from)
  renameSync(join(dist, from), join(dist, to))
  moved.set(from,to)
  source = source.replaceAll(from, to)
}
writeFileSync(registry, source)
// Keep single-page illustrations in the package where they are displayed.
function movePageImage(module, pattern, destination) {
  const file = join(dist, module)
  const code = readFileSync(file, 'utf8')
  const path = code.match(pattern)?.[0]
  if (!path) throw Error('Missing illustration in ' + module)
  renameSync(join(dist, path), join(dist, destination))
  moved.set(path,destination)
  writeFileSync(file, code.replaceAll(path, destination))
}
movePageImage('pages/life/index.js', /\/static\/themes\/sunny\/water\.jpg/, '/pages/life/water.jpg')
movePageImage('pages/life/index.js', /\/static\/themes\/sea\/walk\.jpg/, '/pages/life/walk.jpg')
// Icon components use the PNG exports. Exclude authoring files from WeChat.
const icons = join(dist, 'static/icons')
for (const file of readdirSync(icons, { recursive: true })) {
  if (/\.(md|svg)$/i.test(file)) unlinkSync(join(icons, file))
}
for (const [path,digest] of original) {
  if (hash(moved.get(path) || path) !== digest) throw Error('Changed image ' + path)
}
const owner = path => subPackages.find(pkg => path.startsWith(pkg.root+'/'))?.root
const dependencies = new Map()
function check(file, ref, extensions) {
  const target = ref.startsWith('/') ? ref.slice(1) : posix.join(posix.dirname(file),ref)
  if ((owner(target) && owner(file) !== owner(target)) ||
      extensions.some(ext => !existsSync(join(dist,target+ext)))) throw Error(file+' -> '+ref)
  if (!dependencies.has(file)) dependencies.set(file,new Set())
  dependencies.get(file).add(target)
}
for (const path of readdirSync(dist,{recursive:true})) {
  const file = path.replaceAll('\\','/')
  if (file.endsWith('.json')) {
    for (const ref of Object.values(JSON.parse(read(file)).usingComponents || {}))
      check(file,ref,['.js','.json','.wxml','.wxss'])
  }
  if (file.endsWith('.js')) {
    const js = read(file).toString()
    for (const [,ref] of js.matchAll(/require\(["'](\.[^"']+)["']\)/g))
      check(file,ref,[ref.endsWith('.js') ? '' : '.js'])
    for (const [,ref] of js.matchAll(/["'](\/(?:static|pages)\/[^"']+?\.(?:png|jpe?g|webp))["']/g)) {
      // Registry URLs are consumed only by the theme selection page.
      check(file === 'themes/registry.js' ? 'pages/themes/index.js' : file,ref,[''])
    }
  }
}
console.log('Verified component and module dependencies and', images.length, 'unchanged images')
function bytes(dir) {
  return readdirSync(dir, {withFileTypes:true}).reduce((sum, entry) => {
    const path = join(dir,entry.name)
    return sum + (entry.isDirectory() ? bytes(path) : statSync(path).size)
  }, 0)
}
const sizes = subPackages.map(pkg => bytes(join(dist,pkg.root)))
const total = bytes(dist)
const main = total - sizes.reduce((a,b) => a+b,0)
console.log({main,total,subPackages:sizes.length})
const rows = readdirSync(dist,{recursive:true}).map(path => path.replaceAll('\\','/'))
  .filter(path => statSync(join(dist,path)).isFile())
  .map(path => [owner(path) || '主包',path,statSync(join(dist,path)).size,[...(dependencies.get(path)||[])].join(' | ')])
  .sort((a,b) => a[0].localeCompare(b[0]) || b[2]-a[2])
writeFileSync('dist/build/weixin-files.csv','\uFEFF所属包,文件,字节,直接依赖（静态引用）\r\n'+rows.map(row=>row.join(',')).join('\r\n'))
if (main > 1850*1024) console.warn('Main package has limited headroom for WeChat compilation')
if (Math.max(main,...sizes) > 2*1024*1024) throw Error('Mini-program package size exceeded')
