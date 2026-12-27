import { label as translate, onLanguage, t } from '../i18n'
import type { Workspace } from '../app/workspace'
import type { Delivery, Request, Requests } from '../control/requests'
import { element } from './dom'

export function bindRequests(current: () => Workspace | undefined) {
  const dialog = element<HTMLDialogElement>('request')
  const title = element('request-title')
  const form = element<HTMLFormElement>('response')
  const waiting = element('request-queue')
  const failures = element('request-failures')
  const panels = new Map<Delivery, HTMLElement>()
  const alert = element<HTMLDialogElement>('request-alert')
  const alerted = new WeakSet<Request>()
  let shown: Request | undefined
  let clock: number | undefined
  let cancelButton: HTMLButtonElement | undefined
  function countdown() {
    if (!cancelButton || !shown) return
    const deadline = shown.expiresAt
    const value = deadline === undefined ? t('Cancel') :
      t('キャンセル（残り {n} 秒）', { n: Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) })
    if (cancelButton.textContent !== value) cancelButton.textContent = value
  }
  function renderWaiting(queue: Request[]) {
    const n = queue.length
    waiting.hidden = !n
    waiting.textContent = n ? t('次の要求が {n} 件あります。', { n }) : ''
    const latest = queue.at(-1)
    if (!latest) { alert.close(); return }
    element('request-alert-text').textContent = t('{peer} から要求が届きました。待機中 {n} 件。', { peer: latest.sender.name, n })
    if (queue.some(request => !alerted.has(request))) {
      queue.forEach(request => alerted.add(request))
      if (!alert.open) alert.showModal()
    }
  }
  function renderFailures(requests?: Requests) {
    const failed = requests?.failures ?? []
    for (const [delivery, panel] of panels) {
      if (failed.includes(delivery)) continue
      panel.remove()
      panels.delete(delivery)
    }
    if (!requests) return
    for (const delivery of failed) {
      const { request, reply, error } = delivery
      if (!error) continue
      const reasons = {
        offline: t('制御WebSocketが切断されています。'),
        failed: t('制御WebSocketに送信できませんでした。'),
        unconfirmed: t('中継結果を確認できませんでした。'),
        obsolete: t('要求が無効または処理済みのため、再送できません。'),
      }
      const summary = reply.kind === 'cancel' ? t('キャンセルの送信')
        : reply.kind === 'select' ? [request.fields.find(f => f.id === reply.selection)?.label, reply.extra].filter(Boolean).join(' · ')
        : reply.fields.map((field, i) => (request.fields[i]?.description || field.key) + ' · ' + field.value).join('\n')
      let panel = panels.get(delivery)
      if (!panel) {
        panel = document.createElement('section')
        panel.innerHTML = '<strong></strong><p></p><button type="button" class="retry btn btn-primary"></button>' +
          '<button type="button" class="discard btn btn-outline-secondary ms-2"></button><small></small>'
        panel.querySelector<HTMLButtonElement>('.retry')!.onclick = () => requests.retry(delivery)
        panel.querySelector<HTMLButtonElement>('.discard')!.onclick = () => requests.discard(delivery)
        panels.set(delivery, panel)
        failures.append(panel)
      }
      const retry = panel.querySelector<HTMLButtonElement>('.retry')!
      retry.disabled = !requests.canRetry(delivery)
      const set = (selector: string, text: string) => {
        const node = panel.querySelector(selector)!
        if (node.textContent !== text) node.textContent = text
      }
      const reason = error === 'offline' && !retry.disabled ? t('制御WebSocketの切断で中継に失敗しました。') : reasons[error]
      set('strong', request.sender.name + ' · ' + reason)
      set('p', [request.description, summary].filter(Boolean).join('\n'))
      set('.retry', t('再送'))
      set('.discard', t('破棄'))
      set('small', error === 'obsolete' ? '' : retry.disabled ? t('接続を確認中') : t('接続を確認しました。自動で再送されません。'))
    }
  }
  onLanguage(countdown)
  function render() {
    const app = current()
    if (app && (element<HTMLDialogElement>('screen-lock').open || element<HTMLDialogElement>('setupModal').open)) return
    const request = app?.requests.current
    renderFailures(app?.requests)
    if (shown === request && request && app) {
      renderWaiting(app.requests.waiting)
      return
    }
    if (!shown && !request && !panels.size && !dialog.open) return
    clearInterval(clock)
    cancelButton = undefined
    alert.close()
    shown = request
    form.replaceChildren()
    form.onsubmit = null
    dialog.oncancel = null
    waiting.hidden = true
    if (!app || !request) {
      if (panels.size) {
        title.textContent = t('未送信の回答')
        dialog.oncancel = event => event.preventDefault()
        if (!dialog.open) dialog.showModal()
      } else dialog.close()
      return
    }
    if (dialog.open) dialog.close()
    const display = (text: string) => app.settings.live || app.settings.paired ? text : translate(text)
    title.textContent = request.sender.name + ' · ' + display(request.description)
    const inputs: HTMLInputElement[] = []
    const action = (label: string, handler: () => void) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'btn btn-primary'
      button.textContent = label
      button.onclick = handler
      return button
    }
    for (const field of request.fields) {
      const row = document.createElement('div')
      const label = document.createElement('label')
      label.textContent = display(field.description || (request.kind === 'input' ? field.label : ''))
      const input = document.createElement('input')
      if (request.kind === 'input' || field.extra) {
        input.className = 'form-control'
        label.append(input)
        inputs.push(input)
      }
      row.append(label)
      if (request.kind === 'choice') {
        const choice = action(field.label, () => app.requests.submit(request, {
          choice: field.id, extra: field.extra ? input.value : undefined,
        }))
        choice.className = 'btn btn-' + field.level
        if (field.extra) {
          choice.disabled = true
          input.oninput = () => { choice.disabled = !input.value.trim() }
        }
        row.append(choice)
      }
      form.append(row)
    }
    const submit = () => {
      if (request.kind === 'input') app.requests.submit(request, { values: inputs.map(el => el.value) })
    }
    form.onsubmit = event => { event.preventDefault(); submit() }
    if (request.kind === 'input') form.append(action(t('Send'), submit))
    const cancel = () => app.requests.submit(request, 'cancel')
    const button = action(t('Cancel'), cancel)
    button.className = 'btn btn-outline-secondary ms-2'
    form.append(button)
    cancelButton = button
    countdown()
    if (request.expiresAt !== undefined) clock = window.setInterval(countdown, 250)
    dialog.oncancel = event => { event.preventDefault(); cancel() }
    dialog.showModal()
    renderWaiting(app.requests.waiting)
  }
  for (const id of ['screen-lock', 'setupModal']) element(id).addEventListener('close', render)
  return render
}
