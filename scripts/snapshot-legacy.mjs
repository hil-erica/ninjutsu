// Regenerate only the pinned source fixtures. This never updates expected messages.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const source = resolve(process.argv[2] ?? resolve(root, '../hil-erica.github.io'))
const dest = resolve(root, 'tests/fixtures/ninjutsu2')
const revision = '8be35133c8da162b84dd8341180b3b80a2ed9683'
const tree = revision + ':Ninjutsu2'
const git = (...args) => execFileSync('git', ['-C', source, ...args], {
  encoding: 'utf8', env: { ...process.env, GIT_NO_LAZY_FETCH: '1' },
})

const entries = git('ls-tree', '-rlz', tree).split('\0').filter(Boolean).map(line => {
  const [meta, path] = line.split('\t')
  const [, kind, blob, size] = meta.split(/\s+/)
  if (kind !== 'blob') throw new Error('Unexpected Git entry: ' + path)
  return { path, bytes: Number(size), blob }
})

// All HTML in this revision uses quoted, static script and stylesheet URLs.
const pages = {}
const content = new Map()
for (const { path } of entries.filter(e => e.path.endsWith('.html'))) {
  const html = git('show', tree + '/' + path)
  content.set(path, html)
  const active = html.replace(/<!--[\s\S]*?-->/g, '')
  const references = [...active.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)=["']([^"']+)["']/gi)]
    .map(match => match[1].replace(/^\.\//, ''))
  pages[path] = references
}
const fixtures = [
  'kagebunshin.html',
  ...pages['kagebunshin.html'].filter(path => /^js\/[^/]+\.js$/.test(path)),
  'docs/kagebunshin_optionbuttons.json',
  'docs/kagebunshin_optionbuttons_gaze.json',
]
if (new Set(fixtures).size !== 20) throw new Error('Unexpected fixture list')
for (const path of fixtures) {
  const file = resolve(dest, path + '.txt')
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content.get(path) ?? git('show', tree + '/' + path))
}
const inventory = { repository: 'hil-erica/hil-erica.github.io', revision, directory: 'Ninjutsu2', pages, fixtures, entries }
writeFileSync(resolve(dest, 'inventory.json'), JSON.stringify(inventory, null, 2) + '\n')
console.log('Pinned %d test fixtures and indexed %d files', fixtures.length, entries.length)
