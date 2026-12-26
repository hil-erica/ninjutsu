// Validate the static site before writing a separate, local gh-pages commit.
// No worktree switch, index changes, network access or force-push.
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { strict as assert } from 'node:assert'

const files = new Map([['.nojekyll', Buffer.alloc(0)]])
const allowed = /^([a-z]+\.html|assets\/[\w-]+\.(js|css)|docs\/kagebunshin_optionbuttons(_gaze)?\.json|pics\/(gestures\/)?[^/]+\.(gif|png|svg|ico)|sounds\/[^/]+\.mp3|videos\/teleoperation\.mp4|utils\/kagebunshin2launcher(_robot)?\.bat)$/
const site = 'https://hil-erica.github.io/ninjutsu/kagebunshin.html'
for (const entry of readdirSync('dist', { recursive: true, withFileTypes: true })) {
  if (entry.isDirectory()) continue
  const path = join(entry.parentPath, entry.name)
  const name = relative('dist', path).split(sep).join('/')
  assert(entry.isFile() && allowed.test(name), 'Unexpected file in dist: ' + name)
  const data = readFileSync(path)
  if (name.endsWith('.bat')) {
    const bat = data.toString('utf8')
    assert(bat.includes('set "BASEURL=' + site + '"'), 'Check the deployment URL')
    assert(!/ignore-certificate-errors|(?:apikey|appid|skywaykey)=(?!["$])/i.test(bat), 'Check launcher credentials and TLS settings')
    if (name.endsWith('_robot.bat')) {
      for (const value of ['APPID=', 'APIKEY=', 'MYROOMID=', 'AUTOWEBSOCKCONNECT=false', 'STREAMING2LOCAL=false']) {
        assert(bat.includes('set "' + value + '"'), 'Publish the original blank robot template only')
      }
    }
  }
  files.set(name, data)
}
for (const name of ['index.html', 'kagebunshin.html', 'utils/kagebunshin2launcher_robot.bat']) {
  assert(files.has(name), 'Missing ' + name)
}
console.log('Checked', files.size, 'Pages files including .nojekyll')
if (process.argv[2] !== '--stage') process.exit(0)

function git(args, input) {
  return execFileSync('git', args, { input, encoding: 'utf8' }).trim()
}
assert.equal(git(['branch', '--show-current']), 'main')
assert(!git(['status', '--porcelain']), 'Commit source changes before staging the site')
const source = git(['rev-parse', '--short', 'HEAD'])
const branch = 'refs/heads/gh-pages'
assert(!git(['worktree', 'list', '--porcelain']).includes('branch ' + branch), 'gh-pages is checked out')
const previous = git(['for-each-ref', '--format=%(objectname)', branch])
const upstream = git(['for-each-ref', '--format=%(objectname)', 'refs/remotes/origin/gh-pages'])
if (previous && upstream) assert.equal(previous, upstream, 'Check the local and remote gh-pages histories')
const parent = previous || upstream
if (parent) assert.match(git(['log', '-1', '--format=%s', parent]), /^Publish ninjutsu [a-f0-9]+$/)

// Store exact bytes, including CRLF for Windows launchers and UTF-8 asset names.
function tree(prefix = '') {
  const entries = []
  const dirs = new Set()
  for (const [path, data] of files) {
    if (!path.startsWith(prefix)) continue
    const name = path.slice(prefix.length)
    if (name.includes('/')) dirs.add(name.split('/')[0])
    else entries.push('100644 blob ' + git(['hash-object', '-w', '--stdin'], data) + '\t' + name)
  }
  for (const dir of dirs) entries.push('040000 tree ' + tree(prefix + dir + '/') + '\t' + dir)
  return git(['mktree', '-z'], entries.join('\0') + '\0')
}
const root = tree()
if (parent && git(['rev-parse', parent + '^{tree}']) === root) {
  console.log('Pages content unchanged')
} else {
  const commit = git(['commit-tree', root, ...(parent ? ['-p', parent] : []), '-m', 'Publish ninjutsu ' + source])
  git(['update-ref', branch, commit, previous || '0'.repeat(commit.length)])
  console.log('Prepared gh-pages', commit, 'from main', source)
}
