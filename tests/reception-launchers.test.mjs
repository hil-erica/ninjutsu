import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, rmSync, cpSync, existsSync } from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import settings from '../scripts/reception/settings.cjs'

const source = fileURLToPath(new URL('../scripts/reception/', import.meta.url))
const sample = readFileSync(join(source, 'start-skyway-debug.example.bat'), 'utf8')
const dummy = sample.replace('APPID="', 'APPID=sample-id"')
  .replace('APIKEY="', 'APIKEY=test+%%=&!#/?"')
  .replace('N2H_USER="', 'N2H_USER=sample-user"')

test('published launcher is unconfigured and resolves only explicit BAT data', () => {
  for (const key of ['APPID', 'APIKEY', 'MYROOMID', 'N2H_USER']) {
    assert.ok(sample.includes('set "' + key + '="'), 'configured sample: ' + key)
    assert.equal(sample.split('set "' + key + '=').length, 2)
  }
  assert.throws(() => settings.credentials(sample), /APPID/)
  assert.deepEqual(settings.credentials(dummy), ['sample-id', 'test+%=&!#/?'])
  assert.equal(settings.wslUser(dummy), 'sample-user')
  assert.equal(settings.wslUser(dummy, 'other'), 'other')
  assert.throws(() => settings.wslUser(dummy, '../bad'))
  assert.throws(() => settings.wslUser(sample))
  for (const text of [dummy + '\nset "apikey=duplicate"\n', dummy.replace('test+%%', 'test+%'),
    dummy.replace('APIKEY=', 'REMOVED='), dummy.replace('APIKEY=', 'APIKEY="')]) {
    assert.throws(() => settings.credentials(text), error => !error.message.includes('test+'))
  }
})

test('launcher keeps the operator Room format and excludes historical deployment paths', () => {
  const script = readFileSync(join(source, 'session.cjs'), 'utf8')
  assert.ok(script.includes("'n2h-reception-'+require('node:crypto').randomBytes(10).toString('hex')"))
  for (const name of readdirSync(source).filter(f => /\.(cmd|bat|cjs|ps1)$/.test(f))) {
    const code = readFileSync(join(source, name), 'utf8')
    assert.ok(!/(?:[a-z]:[\\/](?:Workspace|Users)[\\/]|artifacts[\\/]skyway-local-|\/home\/\w+\/|n2h-reception-[a-f0-9]{20})/i.test(code), name)
  }
  assert.ok(script.includes("require('./settings.cjs')"))
})

test('only the private folder moves between clean installations; no services or keys in output',
  { skip: process.platform !== 'win32' }, t => {
    const root = mkdtempSync(join(tmpdir(), 'reception test '))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    const a = join(root, 'first PC'), b = join(root, 'second PC')
    const deploy = (dest, ...flags) => execFileSync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-File', join(source, 'install.ps1'), '-Destination', dest, ...flags
    ], { windowsHide: true })
    const config = folder => join(folder, 'private', 'start-skyway-debug.bat')
    const check = (folder, status) => {
      const result = spawnSync('cmd.exe', ['/d', '/c', 'Check-SkyWay.cmd', '--quiet'], {
        cwd: folder, windowsHide: true, encoding: 'utf8', env: { ...process.env, N2H_USER: '' }
      })
      assert.equal(result.status, status)
      const output = result.stdout + result.stderr
      for (const value of ['test+', 'sample-id', 'sample-user']) assert.ok(!output.includes(value))
      assert.equal(existsSync(join(folder, 'session.pid')), false)
    }
    deploy(a)
    deploy(b)
    check(b, 1)
    const stopped = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', 'launch.ps1', '-SkyWay'], {
      cwd: b, windowsHide: true, encoding: 'utf8',
      env: { ...process.env, N2H_USER: 'sample-user', NINJUTSU_ROOT: join(b, 'no-build') }
    })
    assert.equal(stopped.status, 1)
    assert.ok(stopped.stderr.includes('APPID'))
    assert.equal(existsSync(config(b)), false)
    writeFileSync(config(a), dummy)
    cpSync(join(a, 'private'), join(b, 'private'), { recursive: true })
    check(b, 0)
    deploy(b, '-Update')
    assert.equal(readFileSync(config(b), 'utf8'), dummy)
    const probe = [
      '@echo off',
      'setlocal EnableExtensions DisableDelayedExpansion',
      'call "%~dp0private\\start-skyway-debug.bat" --settings',
      'if errorlevel 1 exit /b 1',
      '"%PROBE_NODE%" -e "if(process.env.APIKEY!==process.env.PROBE_EXPECTED)process.exit(1)"',
      'exit /b %errorlevel%'
    ].join('\r\n')
    writeFileSync(join(b, 'probe.cmd'), probe)
    execFileSync('cmd.exe', ['/d', '/c', 'probe.cmd'], { cwd: b, windowsHide: true,
      env: { ...process.env, PROBE_NODE: process.execPath, PROBE_EXPECTED: settings.credentials(dummy)[1] } })
    const sentinel = join(b, 'executed')
    writeFileSync(config(b), dummy + '\r\necho unsafe>executed\r\n')
    check(b, 0)
    assert.equal(existsSync(sentinel), false)
    writeFileSync(config(b), sample)
    check(b, 1)
    execFileSync('git', ['init', '--quiet'], { cwd: b, windowsHide: true })
    execFileSync('git', ['check-ignore', '-q', '--', 'private/start-skyway-debug.bat'], { cwd: b, windowsHide: true })
  })
