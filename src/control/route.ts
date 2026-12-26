import { decodeIncoming, jsonObject, type Envelope, type Identity } from '../protocol/v1/envelope'

export interface Sender {
  memberId: string
  name: string
  generation: number
}

export type Route =
  | { kind: 'drop'; reason: 'invalid' | 'recipient' | 'sender' | 'permission' | 'body' }
  | { kind: 'close' }
  | { kind: 'deliver'; packet: Envelope; notify: boolean; show: boolean }

const structured = /^(?:tts|drawoncanvas|request|answerrequest|optionalcommand|sound|bgm)=/

export function route(raw: unknown, self: Identity, sender: Sender, showRequests: boolean,
  permit: (sender: Sender, packet: Envelope) => boolean): Route {
  const packet = decodeIncoming(raw)
  if (!packet) return { kind: 'drop', reason: 'invalid' }
  if (packet.room !== self.room || (packet.to !== '*' && packet.to !== self.user)) {
    return { kind: 'drop', reason: 'recipient' }
  }
  if (packet.from !== sender.name || !sender.memberId) return { kind: 'drop', reason: 'sender' }
  if (!permit(sender, packet)) return { kind: 'drop', reason: 'permission' }
  const { body } = packet
  if (body === 'communication=close') return { kind: 'close' }
  if (body.startsWith('debug=') || body.startsWith('chat=forcelogout=')) return { kind: 'drop', reason: 'permission' }
  if ((structured.test(body) && !jsonObject(body.slice(body.indexOf('=') + 1))) ||
      (body.trimStart().startsWith('{') && !jsonObject(body))) return { kind: 'drop', reason: 'body' }
  return {
    kind: 'deliver', packet,
    notify: body.startsWith('answerrequest=') || body === 'cancelrequest',
    show: showRequests || !body.startsWith('request='),
  }
}
