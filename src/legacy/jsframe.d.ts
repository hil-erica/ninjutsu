declare module 'jsframe.js' {
  interface Frame {
    setTitle(title: string): void
    show(): void
    hide(): void
    closeFrame(): void
    $(selector: string): HTMLElement | null
  }
  export class JSFrame {
    create(options: {
      title: string; url: string; width: number; height: number
      top: number; left: number; urlLoaded: (frame: Frame) => void
    }): Frame
  }
}
