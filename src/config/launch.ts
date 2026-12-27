import { isResolution, type DebugRole, type Preferences } from './preferences'

export const parseContacts = (text: string) => text.split(';').map(s => s.trim()).filter(Boolean)

export function validUrl(value: string, protocols: string[]) {
  try {
    const url = new URL(value)
    return protocols.includes(url.protocol) && !!url.hostname && !url.username && !url.password
  } catch { return false }
}

const credentials = ['appid', 'apikey', 'skywaykey']

export function debugRole(host: string, hash: string): DebugRole | undefined {
  if (host !== '127.0.0.1') return
  if (hash.startsWith('#skyway-operator?')) return 'operator'
  if (hash.startsWith('#skyway-robot?')) return 'robot'
}

export function readLaunch(search: string, preferences: Preferences, hash = '', debugSide?: DebugRole) {
  // The Windows launcher keeps its entire payload out of the HTTP request.
  // Never mix a robot launch with query parameters left on a copied URL.
  const robot = hash.startsWith('#robot?') || !!debugSide
  if (robot) search = hash.slice(hash.indexOf('?') + 1)
  const setup = {
    ...preferences, user: '', room: '', contacts: [] as string[], appId: '', apiKey: '',
    live: robot || new URLSearchParams(search).get('mode') !== 'local', paired: false, micOn: true, teleop: false, answer: true, delay: 0, autoConnect: false, streaming: false,
    streamVp9: false, debugSide, testMedia: !!debugSide,
    micId: preferences.mic === 'none' ? 'none' : 'default', speakerId: 'default',
    echo: false as boolean | 'system' | 'browser', noise: false, autoGain: false, gain: 1, useDevices: false,
    controlUrl: 'wss://127.0.0.1:8000', mediaUrl: 'wss://127.0.0.1', localPort: 8100, remotePort: 8200,
    externalUrl: 'https://127.0.0.1/erica_database/console/realtime/display_realtime_dialog.php',
  }
  const invalid = new Set<string>()
  const retained: string[] = []
  let hasCredentials = false
  // The old launcher supplies literal '+' in IDs. Split only on the first '='.
  for (const part of search.replace(/^\?/, '').split('&')) {
    if (!part) continue
    const split = part.indexOf('=')
    let key: string
    try { key = decodeURIComponent(part.slice(0, split < 0 ? undefined : split)) }
    catch { invalid.add('URL'); continue }
    if (credentials.includes(key)) hasCredentials = true
    else retained.push(part)
    if (split < 0) continue
    let value: string
    try { value = decodeURIComponent(part.slice(split + 1)) }
    catch { invalid.add(key); continue }
    const flag = () => {
      if (!/^(true|false)$/i.test(value)) invalid.add(key)
      return /^true$/i.test(value)
    }
    switch (key) {
      case 'myuserid': setup.user = value; break
      case 'myroomid': setup.room = value; break
      case 'remoteuserid': setup.contacts.push(...parseContacts(value)); break
      case 'appid': if (value) setup.appId = value; break
      case 'skywaykey':
      case 'apikey': if (value) setup.apiKey = value; break
      case 'capturesize':
        if (isResolution(value)) setup.resolution = value
        else invalid.add(key)
        break
      case 'teleopemode': setup.teleop = flag(); break
      case 'answerrequest': setup.answer = flag(); break
      case 'autowebsockconnect': setup.autoConnect = flag(); break
      case 'streaming2local': setup.streaming = flag(); break
      case 'micdelay': {
        const delay = Number(value)
        if (value.trim() && delay >= 0 && delay <= 1) setup.delay = delay
        else invalid.add(key)
        break
      }
      case 'websocketurl':
      case 'streamingwebsocketurl':
        if (!validUrl(value, ['ws:', 'wss:'])) invalid.add(key)
        else if (key === 'websocketurl') setup.controlUrl = value
        else setup.mediaUrl = value
        break
      case 'speechhistoryurl':
      case 'externalwebsiteurl':
        if (validUrl(value, ['https:', 'http:'])) setup.externalUrl = value
        else invalid.add(key)
        break
      // ROS, videomutemode and vcodec are intentionally inactive.
    }
  }
  if (debugSide === 'operator') {
    setup.teleop = true
    setup.autoConnect = false
  }
  if (invalid.has('websocketurl')) setup.autoConnect = false
  if (invalid.has('streamingwebsocketurl')) setup.streaming = false
  return { setup, invalid: [...invalid], cleanSearch: robot ? '' : hasCredentials ? retained.join('&') : null,
    cleanHash: robot ? '' : hash }
}

export type Setup = ReturnType<typeof readLaunch>['setup']
