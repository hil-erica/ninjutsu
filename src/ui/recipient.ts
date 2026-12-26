export interface Destination {
  choices: { name: string; generation: number }[]
  destination: string
  choose: (id: string) => void
}

export function renderRecipient(field: HTMLSelectElement, model: Destination) {
  const prompt = new Option('送信先を選択', '')
  prompt.disabled = true
  field.replaceChildren(prompt, ...model.choices.map(peer => new Option(peer.name, String(peer.generation))),
    new Option('全員宛て（broadcast）', '*'))
  field.value = model.destination
  field.disabled = !model.choices.length
  field.onchange = () => model.choose(field.value)
}
