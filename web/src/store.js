let worker,
  seq = 0
const memory = new Map(),
  pending = new Map()
export function db(op, key, value) {
  if (!worker) {
    if (op === 'set') memory.set(key, value)
    if (op === 'remove') memory.delete(key)
    return Promise.resolve(memory.get(key))
  }
  return new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    worker.postMessage({ op, key, value, id })
  })
}
export async function open() {
  const ready = await new Promise((resolve) => {
    const fail = (message) => {
      worker?.terminate()
      worker = null
      resolve(message)
      pending.forEach((x) => x.reject(Error(message)))
      pending.clear()
    }
    worker = new Worker(new URL('./device.js', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => {
      if (data.ready) return resolve('')
      if (data.fatal) return fail(data.fatal)
      const p = pending.get(data.id)
      if (p) data.error ? p.reject(Error('Unable to save to this device.')) : p.resolve(data.result)
      pending.delete(data.id)
    }
    worker.onerror = () => fail('Device storage unavailable. Changes here are temporary.')
  })
  const text = await db('get', 'profile')
  return { profile: text ? JSON.parse(text) : {}, warning: ready }
}
export function download(name, blob) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
export function toJson(name, data) {
  download(name, new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
}
export function importAttempts(json, lessons) {
  const x = JSON.parse(json)
  if (x.version !== 1 || !Array.isArray(x.attempts) || x.attempts.length > 10000)
    throw Error('Choose a Noesis attempt export.')
  return x.attempts.map((row) => {
    const l = lessons.find((i) => i.id === row.lesson),
      q = l?.quiz[row.n]
    if (
      !q ||
      row.ask !== q.ask ||
      !Number.isInteger(row.n) ||
      !Number.isInteger(row.choice) ||
      row.choice < 0 ||
      row.choice > 2 ||
      !Number.isSafeInteger(row.time) ||
      typeof row.assisted !== 'boolean' ||
      typeof row.revealed !== 'boolean'
    )
      throw Error('This record doesn’t match a quiz in this library.')
    return {
      lesson: l.id,
      n: row.n,
      ask: q.ask,
      choice: row.choice,
      correct: q.answer === row.choice,
      time: row.time,
      assisted: row.assisted,
      revealed: row.revealed,
    }
  })
}
