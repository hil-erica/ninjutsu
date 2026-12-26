import type { Workspace } from '../app/workspace'
import type { Request } from '../control/requests'
import { element } from './dom'

export function bindRequests(current: () => Workspace | undefined) {
  const dialog = element<HTMLDialogElement>('request')
  const title = element('request-title')
  const form = element<HTMLFormElement>('response')
  let shown: Request | undefined
  function render() {
    const app = current()
    if (element<HTMLDialogElement>('screen-lock').open || element<HTMLDialogElement>('setupModal').open) return
    const request = app?.requests.current
    if (shown === request) return
    shown = request
    if (dialog.open) dialog.close()
    form.replaceChildren()
    if (!app || !request) return
    title.textContent = request.sender.name + ' · ' + request.description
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
      label.textContent = field.description || (request.kind === 'input' ? field.label : '')
      const input = document.createElement('input')
      if (request.kind === 'input' || field.extra) {
        input.className = 'form-control'
        label.append(input)
        inputs.push(input)
      }
      row.append(label)
      if (request.kind === 'choice') {
        row.append(action(field.label, () => app.requests.submit(request, {
          choice: field.id, extra: field.extra ? input.value : undefined,
        })))
      }
      form.append(row)
    }
    const submit = () => {
      if (request.kind === 'input') app.requests.submit(request, { values: inputs.map(el => el.value) })
    }
    form.onsubmit = event => { event.preventDefault(); submit() }
    if (request.kind === 'input') form.append(action('Send', submit))
    const cancel = () => app.requests.submit(request, 'cancel')
    const button = action('Cancel', cancel)
    button.className = 'btn btn-outline-secondary ms-2'
    form.append(button)
    dialog.oncancel = event => { event.preventDefault(); cancel() }
    dialog.showModal()
  }
  for (const id of ['screen-lock', 'setupModal']) element(id).addEventListener('close', render)
  return render
}
