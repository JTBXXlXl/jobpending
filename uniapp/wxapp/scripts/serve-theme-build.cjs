// Local read-only preview of the built H5 artifact. No API or debug hooks.
const http = require('http'), fs = require('fs'), path = require('path')
const root = path.resolve(__dirname, '../dist/build/h5')
if (!fs.existsSync(path.join(root, 'index.html'))) throw Error('Run npm run build:h5 first')
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ico': 'image/x-icon' }
http.createServer((request, response) => {
  let file
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname)
    file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname))
  } catch { response.writeHead(400).end(); return }
  if (!file.startsWith(root + path.sep)) { response.writeHead(403).end(); return }
  fs.stat(file, (error, stat) => {
    if (error || !stat.isFile()) { response.writeHead(404).end(); return }
    response.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' })
    fs.createReadStream(file).pipe(response)
  })
}).listen(5199, '127.0.0.1', () => console.log('Built H5 preview: http://127.0.0.1:5199'))
