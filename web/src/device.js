import init from '@sqlite.org/sqlite-wasm'
import url from '@sqlite.org/sqlite-wasm/sqlite3.wasm?url'
async function launch() {
  const sqlite = await init({ locateFile: () => url, print: () => {}, printErr: () => {} })
  const pool = await sqlite.installOpfsSAHPoolVfs({
    name: 'noesis-tutor-v1',
    directory: '/noesis-tutor-v1',
    initialCapacity: 4,
    preserveOnInitFailure: true,
  })
  const db = new pool.OpfsSAHPoolDb('/learning.sqlite')
  db.exec('CREATE TABLE IF NOT EXISTS study (id TEXT PRIMARY KEY,v BLOB NOT NULL)')
  self.onmessage = ({ data: { id, op, key, value } }) => {
    try {
      if (op === 'set') db.exec({ sql: 'insert or replace into study values(?,?)', bind: [key, value] })
      else if (op === 'remove') db.exec({ sql: 'delete from study where id=?', bind: [key] })
      const result = op === 'get' ? db.selectValue('select v from study where id=?', [key]) : null
      self.postMessage({ id, result })
    } catch {
      self.postMessage({ id, error: true })
    }
  }
  self.postMessage({ ready: true })
  await new Promise(() => {})
}
try {
  // A previous worker can briefly hold the database during a page reload.
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 1800)
  await navigator.locks.request('noesis-tutor-v1', { signal: controller.signal }, async () => {
    clearTimeout(timeout)
    await launch()
  })
} catch (e) {
  self.postMessage({
    fatal:
      e.name === 'AbortError'
        ? 'Open in another tab. Changes here are temporary.'
        : 'Local storage unavailable. Changes here are temporary.',
  })
}
