import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadClient } from './helpers/load-client.js'

/** Fake MediaRecorder: `stop()` fires `onstop` asynchronously, as the browser does, after `dataavailable`. */
class FakeRecorder {
  static instances = []
  constructor(stream) { this.stream = stream; this.state = 'inactive'; this.mimeType = 'audio/webm'; FakeRecorder.instances.push(this) }
  start() { this.state = 'recording' }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: { size: 4 } })
    setTimeout(() => this.onstop?.(), 0)
  }
}

/** Fake AudioContext: records every context created so tests can check that the meter is closed. */
class FakeAudioContext {
  static instances = []
  constructor() { this.closed = false; FakeAudioContext.instances.push(this) }
  createAnalyser() { return { fftSize: 0, frequencyBinCount: 4, getByteTimeDomainData() {} } }
  createMediaStreamSource() { return { connect() {} } }
  async decodeAudioData() { return { sampleRate: 16000, getChannelData: () => new Float32Array([0, 0.5, -0.5, 0]) } }
  async close() { this.closed = true }
}

function fakeMicrophone() {
  const track = { stopped: false, stop() { this.stopped = true } }
  const stream = { getTracks: () => [track] }
  return { stream, track, navigator: { mediaDevices: { getUserMedia: async () => stream } } }
}

function setup() {
  FakeRecorder.instances = []
  FakeAudioContext.instances = []
  const mic = fakeMicrophone()
  const client = loadClient({ navigator: mic.navigator, MediaRecorder: FakeRecorder, AudioContext: FakeAudioContext, Blob, FormData })
  return { ...client, mic }
}

test('discard stops the recorder, releases the microphone, and closes the meter without transcoding', async () => {
  const { startRecording, mic } = setup()
  const recording = await startRecording()
  const recorder = FakeRecorder.instances[0]
  assert.equal(recorder.state, 'recording')

  await recording.discard()

  assert.equal(recorder.state, 'inactive')
  assert.equal(mic.track.stopped, true)
  assert.equal(FakeAudioContext.instances[0].closed, true)
  // Only the meter context exists: a transcode would have created a second one.
  assert.equal(FakeAudioContext.instances.length, 1)
})

test('stop still returns a 16 kHz WAV and releases the microphone', async () => {
  const { startRecording, mic } = setup()
  const recording = await startRecording()

  const wav = await recording.stop()

  assert.equal(mic.track.stopped, true)
  assert.equal(FakeAudioContext.instances[0].closed, true)
  assert.equal(Buffer.from(wav.subarray(0, 4)).toString(), 'RIFF')
  assert.equal(Buffer.from(wav.subarray(8, 12)).toString(), 'WAVE')
  assert.equal(new DataView(wav.buffer, wav.byteOffset).getUint32(24, true), 16000)
})

test('discard after the recorder already stopped does not wait for an onstop that never comes', async () => {
  const { startRecording } = setup()
  const recording = await startRecording()
  FakeRecorder.instances[0].state = 'inactive'

  await recording.discard()

  assert.equal(FakeAudioContext.instances[0].closed, true)
})
