const fs = require('fs'), path = require('path'), crypto = require('crypto')
const { execFileSync } = require('child_process')
exports.reviewAntialias = keys => {
  if (!keys.length) return { passed: [], failed: [], report: null }
  const id = crypto.createHash('sha256').update(keys.join(',')).digest('hex').slice(0, 12)
  const reportPath = `delivery/theme/antialias/report-${id}.json`
  fs.mkdirSync(path.dirname(reportPath), { recursive: true })
  const cli = path.join(path.dirname(require.resolve('@playwright/test/package.json')), 'cli.js')
  let output
  try {
    output = execFileSync(process.execPath, [cli, 'test', '--config', 'playwright.theme-pixels.config.cjs', '--output', `delivery/theme/antialias/output-${id}`], { encoding: 'utf8', timeout: 60000, env: { ...process.env, THEME_IMAGE_CASES: keys.join(',') } })
  } catch (error) { output = error.stdout?.toString() || JSON.stringify({ errors: [{ message: error.message }] }) }
  fs.writeFileSync(reportPath, output)
  const report = JSON.parse(output), specs = (report.suites || []).flatMap(suite => suite.specs || [])
  const passed = specs.filter(spec => spec.ok).map(spec => spec.title)
  return { passed, failed: keys.filter(key => !passed.includes(key)), report: reportPath, threshold: 0.1, maxDiffPixels: 0 }
}
