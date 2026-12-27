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
  protocol?: string
  constructor(
    private receive: (text: string) => void,
    private change: (state: State) => void,
    private open: (url: string) => Socket = url => new WebSocket(url),
  ) {}

  connect(url: string, auto = false) {
    this.configure(url, auto)
    this.start()
  }

  // The first automatic attempt uses the same ten-second interval as retries.
  // Leave the manual Connect action available while waiting for that first tick.
  schedule(url: string) {
    this.configure(url, true)
    this.wait()
  }

  get pending() { return this.timer !== undefined }
  get isOpen() { return this.active?.readyState === 1 }

  private configure(url: string, auto: boolean) {
    this.disconnect()
    if (!validUrl(url, ['ws:', 'wss:'])) throw new Error('Invalid control URL')
    if (this.protocol) {
      const v2 = new URL(url)
      if (v2.protocol !== 'wss:') throw new Error('v2 requires WSS')
      v2.pathname = '/v2/control'
      this.address = v2.href
    } else this.address = url
    this.retry = auto
  }

  private wait() {
    this.timer = setTimeout(() => {
      this.timer = undefined
      this.start()
    }, 10_000)
  }

  private start() {
    this.change('connecting')
    let socket: Socket
    try { socket = this.protocol ? new WebSocket(this.address,this.protocol) : this.open(this.address) } catch { this.onClose(); return }
    this.active = socket
    socket.addEventListener('open', () => {
      if (this.protocol && (socket as WebSocket).protocol !== this.protocol) { socket.close(); return }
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
    this.wait()
    this.change('retrying')
  }

  send(body: string): boolean {
    if (this.active?.readyState !== 1) return false
    try { this.active.send(body); return true } catch { return false }
  }

  setRetry(auto: boolean) {
    this.retry = auto
    if (!auto && this.timer !== undefined) {
      clearTimeout(this.timer)
      this.timer = undefined
      if (!this.active) this.change('closed')
    }
  }

  disconnect() {
    const socket = this.active
    this.active = undefined
    this.retry = false
    clearTimeout(this.timer)
    this.timer = undefined
    socket?.close()
    this.change('closed')
  }
}
