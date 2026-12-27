import type { Workspace } from '../app/workspace'
import { t } from '../i18n'
import { element } from './dom'

type Rows = Workspace['commandStatus']

export function renderCommandStatus(rows: Rows) {
  const badge = element('command-badge')
  const panel = element('command-status')
  const details = element('command-details')
  const control = element('control-toggle')
  const visible = rows.some(row => row.mode || row.face)
  badge.hidden = panel.hidden = !visible
  if (!visible) {
    if (!badge.textContent) return
    badge.textContent = ''
    details.replaceChildren()
    control.title = t('操作設定')
    control.removeAttribute('aria-describedby')
    return
  }

  const modes = { manual: ['M', t('手動')], auto: ['A', t('自律')], 'semi-auto': ['S', t('半自律')] } as const
  const faces = { positive: ['+', t('ポジティブ')], negative: ['−', t('ネガティブ')], auto: ['A', t('自動')], emotion: ['◎', t('感情指定')] } as const
  const unknown = ['–', t('未送信')] as const
  const mixed = ['≠', t('混在')] as const
  const items = rows.map(({ name, mode, face }) => ({ name, mode: mode ? modes[mode] : unknown, face: face ? faces[face] : unknown }))
  const summary = (key: 'mode' | 'face') => items.every(row => row[key] === items[0]![key]) ? items[0]![key] : mixed
  const mode = summary('mode'), face = summary('face')
  badge.textContent = mode[0] + '·' + face[0]
  control.title = [t('操作設定'), t('最終送信・実機状態未確認'),
    t('運転モード') + ' ' + mode[1], t('表情') + ' ' + face[1]].join(' · ')
  control.setAttribute('aria-describedby', panel.id)
  function line(name: string, value: string) {
    const row = document.createElement('div')
    const peer = document.createElement('span'), state = document.createElement('span')
    peer.textContent = name
    state.textContent = value
    row.append(peer, state)
    return row
  }
  const lines = items.map(row => line(row.name, row.mode[1] + ' · ' + row.face[1]))
  if (mode === mixed || face === mixed) {
    const total = line(t('送信先'), mode[1] + ' · ' + face[1])
    total.className = 'mixed'
    lines.unshift(total)
  }
  if (details.textContent !== lines.map(line => line.textContent).join('')) details.replaceChildren(...lines)
}
