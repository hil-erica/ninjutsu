'use strict'

// Never execute the BAT, interpolate its values into a command or log its contents.
const fs = require('node:fs')
const path = require('node:path')
const filename = path.join(__dirname, 'private', 'start-skyway-debug.bat')

function readSettings(file = filename) {
  try {
    return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
  } catch (error) {
    if (error.code === 'ENOENT') return ''
    throw new Error('Cannot read the private SkyWay BAT.')
  }
}

function field(text, name) {
  let value
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*@?set[ \t]+"([A-Z0-9_]+)=([^"\r\n]*)"\s*$/i.exec(line)
    if (match?.[1].toUpperCase() !== name) continue
    if (value !== undefined) throw new Error('Duplicate setting: ' + name)
    value = match[2].trim()
  }
  return value || ''
}

function credentials(text = readSettings()) {
  return ['APPID', 'APIKEY'].map(name => {
    const value = field(text, name)
    if (!value || /[\x00-\x1f]/.test(value) || value.replaceAll('%%', '').includes('%')) {
      throw new Error('Missing or invalid ' + name + ' in private/start-skyway-debug.bat. Use %% for %.')
    }
    return value.replaceAll('%%', '%')
  })
}

function wslUser(text, override) {
  const user = override || field(text, 'N2H_USER')
  if (!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(user) || user === 'root') {
    throw new Error('Set N2H_USER to the WSL account in your environment or private BAT.')
  }
  return user
}

module.exports = { credentials, wslUser }

if (require.main === module) {
  try {
    const mode = process.argv[2]
    if (!['--check', '--auto', '--manual'].includes(mode)) throw new Error('Use --check.')
    const text = readSettings()
    if (mode !== '--manual') credentials(text)
    const user = wslUser(text, process.env.N2H_USER)
    if (mode === '--check') console.log('Private launcher settings OK (offline, format only).')
    else process.stdout.write(user) // consumed by launch.ps1, never includes SkyWay fields
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
