import { broadcast, direct, type Message } from './envelope'

export interface Target { remotepeerid: string; trackid: number }
export interface Point extends Target { x: number; y: number; width: number; height: number }
export type Button = Record<string, unknown> & { id: string; label: string }
export type Operation =
  | { kind: 'click'; point: Point }
  | { kind: 'double' | 'drag' | 'dragEnd'; point: Point; hand: string }
  | { kind: 'behavior'; target: Target; pointid: string; behaviordata: string }
  | { kind: 'gesture'; gesture: string }
  | { kind: 'analog'; side: 'left' | 'right'; hand: string; phase: 'Start' | 'Move'; position: [number, number] }
  | { kind: 'analog'; side: 'left' | 'right'; hand: string; phase: 'End' }
  | { kind: 'mode'; mode: 'manual' | 'auto' | 'semi-auto' }
  | { kind: 'face'; face: 'positive' | 'negative' | 'auto' }
  | { kind: 'emotion'; arousal: number; valence: number }
  | { kind: 'interest'; value: number }
  | { kind: 'optional'; button: Button }
  | { kind: 'say'; text: string }
  | { kind: 'chat'; text: string; recipient?: string }
  | { kind: 'select'; to: string; selection: string; extra?: string }
  | { kind: 'answer'; to: string; fields: Array<{ key: string; value: string }> }
  | { kind: 'cancel' | 'close'; to: string }

export interface Transmission { message: Message; copyToBridge?: true }
const quote = JSON.stringify
const all = (body: string): Transmission => ({ message: broadcast(body) })
const command = (payload: Button) => all('optionalcommand=' + quote(payload))
const work = (id: string, value: string) => command({
  id, label: id, type: 'workingmemory', scope: 'interaction', name: id, string: value,
})

function state(id: string, internalstatetype: string, values: Record<string, unknown>) {
  return command({ id, label: id, type: 'internalstate', internalstatetype, ...values })
}

function emotion(id: string, arousal: number, valence: number, changeduration: number) {
  return state(id, 'emotion', { isrelative: false, arousal, valence, dominance: 0, changeduration })
}

// A few v1 commands have significant spacing and historical spellings. Insert only JSON-encoded strings.
function targetFields({ remotepeerid, trackid }: Target) {
  if (!Number.isSafeInteger(trackid)) throw new Error('Invalid track')
  return '"remotepeerid":' + quote(remotepeerid) + ', "trackid":' + trackid
}

export function encodeOperation(user: string, op: Operation): Transmission[] {
  const event = (name: string, fields: string) =>
    all('{"peerid": ' + quote(user) + ', ' + quote(name) + ': {' + fields + '}}')
  const reply = (to: string, body: string): Transmission[] => [{ message: direct(to, body), copyToBridge: true }]
  switch (op.kind) {
    case 'click':
    case 'double':
    case 'drag':
    case 'dragEnd': {
      const { width, height, x, y } = op.point
      if (![width, height, x, y].every(Number.isFinite) || width <= 0 || height <= 0) throw new Error('Invalid canvas')
      const name = { click: 'clickevent', double: 'dblclickevent', drag: 'dragevent', dragEnd: 'dragendevent' }[op.kind]
      const separator = op.kind === 'click' ? ', ' : ','
      const hand = op.kind === 'click' ? '' : ', "hand": ' + quote(op.hand)
      return [event(name, targetFields(op.point) + separator + '"x":' + x + ', "y": ' + y +
        ',"xratio":' + x / width + ', "yratio": ' + y / height + hand)]
    }
    case 'behavior': return [event('selectbehaivorevent', targetFields(op.target) +
      ', "pointid":' + quote(op.pointid) + ', "behaviordata":' + quote(op.behaviordata))]
    case 'gesture': return [event('playgesture', '"gesture": ' + quote(op.gesture))]
    case 'analog': {
      const position = op.phase === 'End' ? '' : '"xratio":' + op.position[0] + ', "yratio": ' + op.position[1] + ', '
      return [event(op.side + 'HandAnalogGesture' + op.phase, position + '"hand": ' + quote(op.hand))]
    }
    case 'mode': {
      const change = work('teleopemode', op.mode)
      if (op.mode === 'manual') return [work('teleoperation_start', 'start'), change]
      if (op.mode === 'auto') return [work('teleoperation_end', 'end'), change]
      return [change]
    }
    case 'face':
      if (op.face === 'positive') return [emotion('emotion_happy', 0.5, 0.5, 0)]
      if (op.face === 'negative') return [emotion('emotion_bad', -0.3, -0.2, 500)]
      return [state('autoemotion', 'emotion', { autoemotion: true })]
    case 'emotion': return [emotion('emotion_manual', op.arousal, op.valence, 500)]
    case 'interest': return [state('attractiveness_manual', 'attractiveness',
      { isrelative: false, attractiveness: op.value, changeduration: 500 })]
    case 'optional': return [command(op.button)]
    case 'say': return !op.text || op.text.startsWith('debug=') ? [] : [all('tts={"tts": ' + quote(op.text) + '}')]
    case 'chat': return [op.recipient === undefined ? all('chat=' + op.text) :
      { message: direct(op.recipient, 'chat=' + op.text) }]
    case 'select': return reply(op.to, 'answerrequest=' + quote({ selectdata: op.selection, inputvalue: op.extra }))
    case 'answer': return reply(op.to, 'answerrequest=' + quote({ answerdata: op.fields.map(f => ({ [f.key]: f.value })) }))
    case 'cancel': return reply(op.to, 'cancelrequest')
    case 'close': return [{ message: direct(op.to, 'communication=close') }]
  }
}
