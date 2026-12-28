const path = require('path')
module.exports = {
  testDir: './tests', testMatch: 'theme-pixels.spec.cjs', workers: 1, retries: 0,
  snapshotPathTemplate: path.resolve(__dirname, 'delivery/theme/baseline/{arg}{ext}'),
  updateSnapshots: 'none', reporter: 'json',
}
