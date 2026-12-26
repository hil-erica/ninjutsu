import { broadcast, direct, serialize, type Envelope, type Identity, type Message } from '../protocol/v1/envelope'
import { encodeOperation, type Operation } from '../protocol/v1/operations'
import { route, type Sender } from './route'

export interface Ports {
  write: (line: string) => void
  bridge: (body: string, sender?: Sender) => boolean
  permit: (sender: Sender, packet: Envelope) => boolean
  forward?: (sender: Sender, packet: Envelope) => boolean
  close: (sender: Sender) => void
  display: (sender: Sender, body: string) => void
  id?: () => string
  now?: () => number
}

export function createChannel(self: Identity, ports: Ports) {
  const id = ports.id ?? (() => crypto.randomUUID())
  const now = ports.now ?? Date.now
  function write(message: Message) {
    ports.write(serialize(self, message, id(), now()))
  }
  return {
    send(operation: Operation, recipient?: string) {
      // Synchronous writes keep both mode messages together. Stop on failure, never enqueue a retry.
      for (const item of encodeOperation(self.user, operation)) {
        write(recipient && item.message.type === 'broadcast' ? direct(recipient, item.message.body) : item.message)
        if (item.copyToBridge) ports.bridge(item.message.body)
      }
    },
    fromBridge(text: unknown) {
      if (typeof text === 'string') write(broadcast(text))
    },
    fromPeer(sender: Sender, raw: unknown, showRequests = true) {
      const result = route(raw, self, sender, showRequests, ports.permit)
      if (result.kind === 'close') ports.close(sender)
      if (result.kind === 'deliver') {
        const { body } = result.packet
        if (!ports.forward || ports.forward(sender, result.packet)) ports.bridge(body, sender)
        if (result.notify) write(broadcast('someoneanswered=' + body))
        if (result.show) ports.display(sender, body)
      }
      return result
    },
  }
}
