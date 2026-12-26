// Optional local diagnostics on the synthetic samples from tests/browser/robot.spec.mjs.
// Replace only the network input and display output of the legacy VP9 receiver.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const options = { windowsHide: true, timeout: 45000, maxBuffer: 256 * 1024 }
const names = readdirSync('test-results', { recursive: true })
const samples = ['stream-default.webm', 'stream-vp9.webm'].map(name => {
  const matches = names.filter(path => basename(path) === name)
  assert.equal(matches.length, 1, 'Run the P8 media tests once before decoding')
  return join('test-results', matches[0]).replaceAll('\\', '/')
})

async function probe(path) {
  const { stdout } = await run('ffprobe', ['-v', 'quiet', '-count_frames', '-show_entries',
    'stream=codec_name,codec_type,nb_read_frames', '-of', 'json', path], options)
  const { streams } = JSON.parse(stdout)
  const video = streams.find(stream => stream.codec_type === 'video')
  const audio = streams.find(stream => stream.codec_type === 'audio')
  assert.ok(Number(video?.nb_read_frames) > 1 && Number(audio?.nb_read_frames) > 1, 'Missing decoded frames in ' + path)
  console.log(path, video.codec_name, video.nb_read_frames, 'frames,', audio.codec_name, audio.nb_read_frames, 'frames')
  return { video: video.codec_name, audio: audio.codec_name }
}

const [standard, vp9] = samples
const recording = path => join(dirname(path), 'recording.webm').replaceAll('\\', '/')
const [a, b, c, d] = await Promise.all([standard, vp9, recording(standard), recording(vp9)].map(probe))
assert.deepEqual(b, { video: 'vp9', audio: 'opus' })
assert.deepEqual(c, d, 'VP9 selection must not change recording')
console.log('Browser default', a.video, a.audio)

async function decode(file, pipeline) {
  await run('gst-launch-1.0', ['-q', 'filesrc', 'location=' + file, '!', 'matroskademux', 'name=demux',
    ...pipeline.split(' '), '!', 'fakesink', 'sync=false'], options)
}
await Promise.all([
  decode(vp9, 'demux.video_0 ! queue ! vp9parse ! vp9dec ! videoconvert ! videoscale'),
  decode(vp9, 'demux.audio_0 ! queue ! opusdec'),
])
console.log('Decoded the VP9 receiver video pipeline and Opus audio locally. UDP and the deployed bridge are untested.')
