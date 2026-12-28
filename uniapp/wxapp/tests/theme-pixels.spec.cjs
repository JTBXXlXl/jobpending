const { test, expect } = require('@playwright/test')
const fs = require('fs'), path = require('path')
for (const key of (process.env.THEME_IMAGE_CASES || '').split(',').filter(Boolean)) {
  if (!/^\d+\/[a-z0-9-]+$/.test(key)) throw Error('Invalid fixture key')
  test(key, () => {
    const parts = key.split('/'); parts[parts.length - 1] += '.png'
    const actual = path.resolve(__dirname, `../delivery/theme/baseline-actual/${key}.png`)
    // Standard perceptual/antialias comparison: zero meaningful changed pixels.
    expect(fs.readFileSync(actual)).toMatchSnapshot(parts, { threshold: 0.1, maxDiffPixels: 0 })
  })
}
