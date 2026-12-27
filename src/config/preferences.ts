export type Topology = 'p2p' | 'sfu'
export type Resolution = '1080' | '720' | '360'
export interface Camera { label: string; videoid: string; previewIndex?: number }
export interface Preferences {
  topology: Topology
  allowTurn: boolean
  resolution: Resolution
  mic: string
  speaker: string
  // null means no selection has been made. [] means explicitly deselect all.
  cameras: Camera[] | null
}

export const storageKey = 'ninjutsu:v1:devices'
export const isResolution = (value: unknown): value is Resolution =>
  value === '1080' || value === '720' || value === '360'

function parse(value: string | null): unknown {
  try { return value && JSON.parse(value) } catch { return null }
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function readCameras(value: unknown): Camera[] | null {
  if (!Array.isArray(value)) return null
  const cameras = value.filter(record).flatMap((entry, i) => {
    const label = typeof entry.label === 'string' ? entry.label : ''
    const videoid = typeof entry.videoid === 'string' ? entry.videoid : ''
    const index = typeof entry.index === 'number' ? entry.index : i
    const preview = typeof entry.previewIndex === 'number' && Number.isSafeInteger(entry.previewIndex) && entry.previewIndex >= 0
      ? { previewIndex: entry.previewIndex } : {}
    return label || videoid ? [{ index, label, videoid, ...preview }] : []
  })
  if (value.length && !cameras.length) return null
  return cameras.sort((a, b) => a.index - b.index).map(({ index: _order, ...camera }) => camera)
}

function legacyCameras(storage: Storage) {
  const list = readCameras(parse(storage.getItem('useCameraList')))
  if (list !== null) return list.length ? list : null
  // Older installations also store the DOM ID of each selected camera.
  const rows = []
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i)
    if (!key || !/^camera_\d+$/.test(key)) continue
    const row = parse(storage.getItem(key))
    if (record(row) && typeof row.name === 'string' && row.name.startsWith('local_camera_view_')) {
      rows.push({ index: Number(key.slice(7)), videoid: row.name.slice('local_camera_view_'.length) })
    }
  }
  return rows.length ? readCameras(rows) : null
}

export type DebugRole = 'operator' | 'robot'

function deviceKey(role?: DebugRole) {
  return role ? storageKey + ':skyway-debug:' + role : storageKey
}

export function readPreferences(storage?: Storage, role?: DebugRole): Preferences {
  const defaults: Preferences = { topology: 'p2p', allowTurn: true, resolution: '1080', mic: '', speaker: '', cameras: null }
  if (!storage) return defaults
  try {
    const saved = parse(storage.getItem(deviceKey(role)))
    const prefs = record(saved) ? saved : {}
    const legacy = (key: string) => role ? null : storage.getItem(key)
    const topology = prefs.topology === 'p2p' || prefs.topology === 'sfu'
      ? prefs.topology : legacy('webrtc_topology')
    const resolution = isResolution(prefs.resolution) ? prefs.resolution : legacy('CameraResolution')
    return {
      topology: topology === 'sfu' ? 'sfu' : 'p2p',
      allowTurn: prefs.allowTurn !== false,
      resolution: isResolution(resolution) ? resolution : '1080',
      mic: typeof prefs.mic === 'string' ? prefs.mic : legacy('useMic') ?? '',
      speaker: typeof prefs.speaker === 'string' ? prefs.speaker : legacy('useSpeaker') ?? '',
      cameras: readCameras(prefs.cameras) ?? (role ? null : legacyCameras(storage)),
    }
  } catch { return defaults }
}

export function savePreferences(storage: Storage | undefined, prefs: Preferences, role?: DebugRole): boolean {
  if (!storage) return false
  try {
    // Allowlist even when the caller passes the complete setup object.
    const { topology, allowTurn, resolution, mic, speaker, cameras } = prefs
    storage.setItem(deviceKey(role), JSON.stringify({ topology, allowTurn, resolution, mic, speaker,
      cameras: cameras?.map(({ label, videoid, previewIndex }) => ({ label, videoid, previewIndex })) ?? null }))
    return true
  } catch { return false }
}
