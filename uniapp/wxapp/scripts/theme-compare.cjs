const fs = require('fs'), { execFileSync } = require('child_process')
const before = JSON.parse(fs.readFileSync('delivery/theme/before/measurements.json'))
const after = JSON.parse(fs.readFileSync('delivery/theme/after/measurements.json'))
const changes = []
for (const old of before.pages) {
  const current = after.pages.find(page => page.route === old.route)
  const oldItems = old.geometry, newItems = current?.geometry || []
  if (oldItems.length !== newItems.length) changes.push({ route: old.route, type: 'element-count', before: oldItems.length, after: newItems.length })
  oldItems.forEach((element, index) => {
    const item = newItems[index]
    for (const field of ['x', 'y', 'width', 'height', 'font']) if (item && element[field] !== item[field]) changes.push({ route: old.route, index, class: element.class, field, before: element[field], after: item[field] })
  })
}
fs.writeFileSync('delivery/theme/geometry-diff.json', JSON.stringify(changes, null, 2))
console.log('Geometry differences:', changes.length, '(see geometry-diff.json; intentional new menu row must be reviewed)')
execFileSync('python', ['scripts/theme-pixels.py'], { stdio: 'inherit' })
