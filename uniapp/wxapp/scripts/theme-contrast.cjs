// Check rendered text including styled placeholders. Review artwork separately.
module.exports = function inspectContrast() {
  const issues = new Set()
  const rgb = value => (value.match(/[\d.]+/g) || []).map(Number)
  function luminance(channels) {
    return channels.slice(0, 3).reduce((sum, v, i) =>
      sum + [0.2126, 0.7152, 0.0722][i] * (v <= 10 ? v / 3294.6 : ((v / 255 + .055) / 1.055) ** 2.4), .05)
  }
  let checked = 0
  for (const el of document.querySelectorAll('.hz-theme-sunny-v1 *, .hz-theme-sea-v1 *')) {
    if (!el.getClientRects().length || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue
    const style = getComputedStyle(el)
    if (style.visibility !== 'visible') continue
    let bg, opacity = 1
    for (let parent = el; parent; parent = parent.parentElement) {
      const layer = getComputedStyle(parent)
      opacity *= Number(layer.opacity)
      bg = rgb(layer.backgroundColor)
      if (bg[3] !== 0) break
    }
    if (!opacity || bg[3] === 0) continue
    const color = rgb(style.color)
    opacity *= color[3] ?? 1
    const ratio = luminance(color.map((v,i) => opacity * v + (1-opacity) * bg[i])) / luminance(bg)
    checked++
    if (Math.max(ratio,1/ratio) < 4.5) issues.add([el.parentElement.className,el.className,style.color,bg].join('|'))
  }
  return { checked, issues:[...issues] }
}
