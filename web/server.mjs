import { payload } from './payload.mjs'
export { payload }
import http from 'node:http'
import { createReadStream, statSync } from 'node:fs'
import { join, extname } from 'node:path'

import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('./dist/', import.meta.url))
const port = Number(process.env.PORT || 5381)
const origin = 'http://127.0.0.1:' + port
const types = {
  '.html': 'text/html',
  '.txt': 'text/plain',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.zip': 'application/zip',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
}
export const server = http.createServer(async (req, res) => {
  const send = (status, body = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(body))
  }
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:; connect-src 'self' blob:; form-action 'none'",
  )
  if (req.headers.host !== new URL(origin).host) return send(403)
  try {
    const path = req.url.split('?')[0]
    if (path === '/api/mode') return send(200, { mode: 'local' })
    if (['/api/pair', '/api/turn'].includes(path)) {
      if (
        req.method !== 'POST' ||
        req.headers.origin !== origin ||
        req.headers['content-type'] !== 'application/json' ||
        req.headers['x-noesis'] !== 'study'
      )
        return send(403)
      return send(503)
    }
    if (!['GET', 'HEAD'].includes(req.method) || !/^\/[a-zA-Z0-9_.\/-]*$/.test(path) || path.includes('..'))
      return send(404)
    const file = join(root, path === '/' ? 'index.html' : path)
    const type = types[extname(file)]
    if (!type) return send(404)
    let size
    try {
      size = statSync(file).size
    } catch {
      return send(404)
    }
    let start = 0,
      end = size - 1,
      partial = false
    if (req.headers.range) {
      const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range)
      if (!m) return send(416)
      start = +m[1]
      end = m[2] ? Math.min(+m[2], end) : end
      if (start > end) return send(416)
      res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
      partial = true
    }
    res.writeHead(partial ? 206 : 200, {
      'Content-Type': type,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
    })
    if (req.method === 'HEAD') return res.end()
    createReadStream(file, { start, end })
      .on('error', () => res.destroy())
      .pipe(res)
  } catch (e) {
    send([400, 401, 403, 413, 429, 503].includes(e.status) ? e.status : 502)
  }
})
if (fileURLToPath(import.meta.url) === process.argv[1])
  server.listen(port, '127.0.0.1', () => console.log('Noesis', origin))
