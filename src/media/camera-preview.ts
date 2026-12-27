// Ready can take ownership of a new preview. Existing calls only lend their tracks.
export type ActiveCamera = (deviceId: string) => MediaStreamTrack | undefined

export async function previewCamera(
  player: HTMLVideoElement, deviceId: string, active: ActiveCamera, height: number,
  signal: AbortSignal, unavailable: () => void,
) {
  const borrowed = active(deviceId)
  let owned: MediaStream | undefined
  function detach() {
    player.srcObject = null
    owned?.getTracks().forEach(track => track.stop())
    owned = undefined
  }
  if (signal.aborted) return
  signal.addEventListener('abort', detach, { once: true })
  try {
    if (!borrowed) {
      owned = await navigator.mediaDevices.getUserMedia({
        video: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          width: { min: 640, ideal: height * 16 / 9 }, height: { min: 360, ideal: height },
          aspectRatio: { ideal: 16 / 9 },
        },
      })
    }
    // The permission prompt can outlive the modal, the list or even Ready.
    if (signal.aborted) { detach(); return }
    const track = borrowed ?? owned?.getVideoTracks()[0]
    if (!track || track.readyState === 'ended') throw new Error('No camera track')
    track.addEventListener('ended', () => {
      detach()
      unavailable()
    }, { once: true, signal })
    player.srcObject = new MediaStream([track])
    // A paused source may have no first frame yet. Do not block Ready on playback.
    void player.play().catch(() => { if (!signal.aborted) unavailable() })
    return () => {
      if (!owned || signal.aborted || track.readyState !== 'live') return
      owned = undefined
      return track
    }
  } catch {
    if (signal.aborted) return
    detach()
    unavailable()
  }
}
