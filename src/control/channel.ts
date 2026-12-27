import { broadcast, direct, serialize, type Envelope, type Identity, type Message } from '../protocol/v1/envelope'
import { encodeOperation, type Operation } from '../protocol/v1/operations'
import { route, type Sender } from './route'
import type { Attempt, Signal } from './request-link'

export interface Ports {
  write: (line: string) => void
  bridge: (body: string, sender?: Sender) => boolean
  permit: (sender: Sender, packet: Envelope) => boolean
  forward?: (sender: Sender, packet: Envelope) => boolean
  close: (sender: Sender) => void
  display: (sender: Sender, body: string, requestId?: string) => void
  signal?: (sender: Sender, signal: Signal) => void
  bridgeOpen?: () => boolean
  id?: () => string
  now?: () => number
}

export function createChannel(self: Identity, ports: Ports) {
  const id = ports.id ?? (() => crypto.randomUUID())
  const now = ports.now ?? Date.now
  // Only a request issued here may be retried. An already relayed, unknown or
  // expired ID cannot cause a second write to the controller.
  const issued = new Set<string>()
  function write(message: Message, requestId?: string, packetId = id()) {
    ports.write(serialize(self, message, packetId, now(), requestId))
  }
  return {
    send(operation: Operation, recipient?: string, attempt?: Attempt) {
      // Synchronous writes keep both mode messages together. Stop on failure, never enqueue a retry.
      for (const item of encodeOperation(self.user, operation)) {
        write(recipient && item.message.type === 'broadcast' ? direct(recipient, item.message.body) : item.message,
          attempt?.requestId, attempt?.id)
        if (item.copyToBridge) ports.bridge(item.message.body)
      }
    },
    fromBridge(text: unknown) {
      if (typeof text !== 'string') return
      if (!ports.signal || !text.startsWith('request=')) return write(broadcast(text))
      const requestId = id()
      if (issued.size >= 512) issued.delete(issued.values().next().value!)
      issued.add(requestId)
      try { write(broadcast(text), requestId, requestId) }
      catch (error) { issued.delete(requestId); throw error }
    },
    fromPeer(sender: Sender, raw: unknown, showRequests = true) {
      const result = route(raw, self, sender, showRequests, ports.permit)
      if (result.kind === 'close') ports.close(sender)
      if (result.kind === 'deliver') {
        const { body, requestId, id: packetId } = result.packet
        const allowed = !ports.forward || ports.forward(sender, result.packet)
        if (result.notify && requestId && !issued.has(requestId)) {
          ports.signal?.(sender, { kind: 'rejected', id: packetId, reason: 'obsolete' })
          return result
        }
        let relayed = false
        if (allowed) {
          try { relayed = ports.bridge(body, sender) }
          catch (error) { if (!result.notify) throw error }
        }
        if (result.notify) {
          if (!relayed) {
            if (requestId) ports.signal?.(sender, { kind: 'rejected', id: packetId,
              reason: ports.bridgeOpen?.() === false ? 'offline' : 'failed' })
            return result
          }
          if (requestId) issued.delete(requestId)
          write(broadcast('someoneanswered=' + body), requestId)
        }
        if (result.show) ports.display(sender, body, requestId)
      }
      return result
    },
  }
}
