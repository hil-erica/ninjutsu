import { t } from '../i18n'
export interface Destination {
  choices: { name: string; generation: number }[]
  live: boolean
  destination: string
  choose: (id: string) => void
}

export function renderRecipient(field: HTMLSelectElement, model: Destination) {
  const prompt = new Option(t('送信先を選択'), '')
  prompt.disabled = true
  const names = model.choices.map(peer => peer.name).join(', ')
  const group = model.choices.length > 1 ? 'Main (' + model.choices.length + ')' : 'Main'
  const main = new Option(names ? group + ' · ' + names : t('メインに相手なし'), 'main')
  field.replaceChildren(prompt, ...(model.live ? [main] : []), ...model.choices.map(peer => new Option(peer.name, String(peer.generation))),
    new Option(t('全員宛て（broadcast）'), '*'))
  field.value = model.destination
  field.title = field.selectedOptions[0]?.text ?? ''
  field.disabled = !model.choices.length
  field.onchange = () => model.choose(field.value)
}
