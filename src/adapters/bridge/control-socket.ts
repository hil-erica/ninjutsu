import { validUrl } from '../../config/launch'

export interface Socket extends EventTarget {
  readonly readyState: number
  send(text: string): void
  close(): void
}
type State = 'closed' | 'connecting' | 'open' | 'retrying'

export class ControlSocket {
  private active?: Socket
  private timer?: ReturnType<typeof setTimeout>
  private address = ''
  private retry = false
  constructor(
    private receive: (text: string) => void,
    private change: (state: State) => void,
    private open: (url: string) => Socket = url => new WebSocket(url),
  ) {}

  connect(url: string, auto = false) {
    this.disconnect()
    if (!validUrl(url, ['ws:', 'wss:'])) throw new Error('Invalid control URL')
    this.address = url
    this.retry = auto
    this.start()
  }

  private start() {
    this.change('connecting')
    let socket: Socket
    try { socket = this.open(this.address) } catch { this.onClose(); return }
    this.active = socket
    socket.addEventListener('open', () => {
      if (this.active === socket) this.change('open')
    })
    socket.addEventListener('message', event => {
      if (this.active === socket && socket.readyState === 1 &&
          event instanceof MessageEvent && typeof event.data === 'string') this.receive(event.data)
    })
    socket.addEventListener('close', () => {
      if (this.active !== socket) return
      this.active = undefined
      this.onClose()
    })
  }

  private onClose() {
    if (!this.retry) { this.change('closed'); return }
    this.timer = setTimeout(() => this.start(), 10_000)
    this.change('retrying')
  }

  send(body: string): boolean {
    if (this.active?.readyState !== 1) return false
    try { this.active.send(body); return true } catch { return false }
  }

  disconnect() {
    const socket = this.active
    this.active = undefined
    this.retry = false
    clearTimeout(this.timer)
    socket?.close()
    this.change('closed')
  }
}
