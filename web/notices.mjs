import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
const { packages } = JSON.parse(readFileSync('package-lock.json'))
const text = [
  'NOESIS · THIRD-PARTY SOFTWARE\n\nSee the corresponding package and included notices for terms.\n',
]
for (const [dir, p] of Object.entries(packages)) {
  if (!dir || p.dev || p.optional || !existsSync(dir)) continue
  const name = dir.split('node_modules/').at(-1)
  text.push(
    name +
      ' ' +
      p.version +
      '  ·  ' +
      (p.license || '') +
      '\nhttps://www.npmjs.com/package/' +
      name +
      '/v/' +
      p.version,
  )
  for (const f of readdirSync(dir).filter((s) =>
    /^(licen[cs]e|copying|notice|third_party_notices)(\..*)?$/i.test(s),
  ))
    text.push(readFileSync(dir + '/' + f, 'utf8'))
}
writeFileSync('dist/NOTICES.txt', text.join('\n\n'))
