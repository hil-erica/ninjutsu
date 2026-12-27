import type { Workspace } from '../app/workspace'
import type { Setup } from '../config/launch'
import { bindMessage, onLanguage, t } from '../i18n'
import { element, select } from './dom'

// The old non-standard constraint is only meaningful when explicitly advertised.
export function echoSelector(id: string) {
  const field = select(id)
  const supported = navigator.mediaDevices?.getSupportedConstraints?.()
  const modes = supported && 'echoCancellationType' in supported && supported.echoCancellationType === true
  onLanguage(() => {
    const value = field.value
    field.replaceChildren(...(modes
      ? [new Option(t('なし'), 'off'), new Option(t('システム'), 'system'), new Option(t('ブラウザ'), 'browser')]
      : [new Option('OFF', 'off'), new Option('ON', 'on')]))
    field.value = value || 'off'
  })
  return {
    read(): Setup['echo'] {
      const value = field.value
      return value === 'system' || value === 'browser' ? value : value === 'on'
    },
    set(value: Setup['echo']) { field.value = typeof value === 'string' ? value : value ? 'on' : 'off' },
  }
}

export function bindMicrophone(current: () => Workspace | undefined) {
  const group = element('mic-change')
  const mic = select('live-mic')
  const echo = echoSelector('live-echo')
  const apply = element<HTMLButtonElement>('apply-mic')
  const status = bindMessage(element('mic-result'))
  const panel = element('audio-panel')
  let revision = 0
  let busy: Workspace | undefined
  let active: Workspace | undefined

  async function list() {
    const app = current()
    if (!app || group.hidden || panel.hidden) return
    const request = ++revision
    const original = app.settings.micId
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      if (app !== current() || revision !== request || busy === app) return
      const options = devices.filter(d => d.kind === 'audioinput' && d.deviceId)
        .map((d, i) => new Option(d.label || t('マイク') + ' ' + (i + 1), d.deviceId))
      if (!options.some(o => o.value === 'default')) options.unshift(new Option(t('既定の機器'), 'default'))
      if (!options.some(o => o.value === original)) options.push(new Option(app.settings.mic || original, original))
      const selected = mic.value
      mic.replaceChildren(...options)
      mic.value = options.some(o => o.value === selected) ? selected : original
    } catch {
      if (app === current() && request === revision) status('機器一覧を取得できません。ブラウザの権限と接続先を確認してください。')
    }
  }
  navigator.mediaDevices?.addEventListener?.('devicechange', list)
  apply.onclick = async () => {
    const app = current()
    if (!app || group.hidden || busy === app || !mic.value) return
    busy = app
    revision++
    status()
    apply.disabled = mic.disabled = select('live-echo').disabled = true
    try {
      await app.media.changeMicrophone(navigator.mediaDevices, mic.value, echo.read())
      if (current() !== app) return
      const setup = select('mic_list')
      app.settings.mic = mic.selectedOptions[0]!.text
      if (![...setup.options].some(o => o.value === mic.value)) setup.add(new Option(app.settings.mic, mic.value))
      setup.value = mic.value
      select('echocancelselector').value = select('live-echo').value
      status('マイク設定を適用しました。')
    } catch {
      if (app !== current()) return
      mic.value = app.settings.micId
      echo.set(app.settings.echo)
      status('マイクを変更できませんでした。')
    } finally {
      if (busy === app) {
        busy = undefined
        apply.disabled = mic.disabled = select('live-echo').disabled = false
      }
    }
  }
  return (opened = false) => {
    const app = current()
    group.hidden = !app?.settings.useDevices || app.settings.testMedia || !app.media.inputs.has('mic')
    if (active !== app) {
      active = app
      revision++
      busy = undefined
      apply.disabled = mic.disabled = select('live-echo').disabled = false
      mic.replaceChildren()
      status()
    }
    if (opened && app && !group.hidden && busy !== app) {
      status()
      mic.replaceChildren(new Option(app.settings.mic || t('既定の機器'), app.settings.micId))
      echo.set(app.settings.echo)
      void list()
    }
  }
}
