/**
 * Offline, deterministic MP4 export via WebCodecs + mp4-muxer.
 *
 * Replaces the MediaRecorder path (exportVideo.ts) when the browser
 * supports WebCodecs (Electron 41 / Chromium 130+ does; Safari 17.4
 * does too). Advantages over MediaRecorder:
 *
 *  - Frame-accurate: we walk the timeline frame-by-frame and encode
 *    one VideoFrame per authoring frame. No dropped frames on a slow
 *    machine — encoding is decoupled from wall-clock rendering.
 *  - Full fps regardless of machine speed. A 60fps 10s export takes
 *    however long encoding takes, but the video ALWAYS contains 600
 *    discrete frames.
 *  - Clean, non-fragmented MP4. mp4-muxer writes a standard moov
 *    atom, so every player that opens MP4 files accepts the output
 *    (unlike MediaRecorder's fragmented fMP4, which fooled some
 *    players into playing only the last fragment).
 *  - Audio is pre-rendered via OfflineAudioContext from timeline
 *    audio spans — not captured from wall-clock playback — so audio
 *    lines up with video frames exactly.
 *
 * Trade-offs:
 *
 *  - Scripts that rely on wall-clock (setInterval / setTimeout) won't
 *    fire during offline render because the playhead is stepped
 *    manually. Frame scripts and enterFrame listeners DO fire, via
 *    runtime.onTick(prev, next). This is fine for the
 *    typical use case (timeline-driven animation + frame scripts)
 *    but means interaction captures are NOT possible in this path
 *    — if interaction-capture is needed, fall back to the
 *    MediaRecorder implementation in exportVideo.ts.
 *  - Audio driven via `audio.play()` from a frame script is not
 *    captured. Only timeline audio spans are mixed in. Again, if
 *    script-audio is critical, the MediaRecorder path handles it
 *    via real-time capture.
 */

import { Muxer, ArrayBufferTarget } from 'mp4-muxer'
import type { ScriptRuntime } from '../scripting/runtime'
import { useStore } from '../document/store'
import type { AudioSpan } from '../document/types'

/** H.264 baseline + AAC-LC — same codec pair the MediaRecorder path uses. */
const VIDEO_CODEC = 'avc1.42001f'
const AUDIO_CODEC = 'mp4a.40.2'
const AUDIO_SAMPLE_RATE = 44100
const AUDIO_CHANNELS = 2
/** Samples per AAC frame — AudioEncoder is happy to buffer / split, but
    feeding it round 1024-sample chunks matches what AAC wants internally
    and keeps the timeline math simple. */
const AUDIO_CHUNK = 1024

export interface WebCodecsExportOptions {
  runtime: ScriptRuntime
  /** 1-based inclusive. Usually {1, rootSymbol.totalFrames}. */
  fromFrame?: number
  toFrame?: number
  /** Emit a key-frame every N frames. 30 = good random-access granularity
      for a 30-60fps movie without bloating file size. */
  keyFrameInterval?: number
  onProgress?: (ratio: number) => void
  /** Override the output width/height. Defaults to the canvas's size,
      which reflects the document's stage dims. */
  width?: number
  height?: number
}

/** Feature detection — returns true if this browser can do the full
    WebCodecs pipeline. */
export function canExportMp4WebCodecs(): boolean {
  return typeof VideoEncoder !== 'undefined'
    && typeof AudioEncoder !== 'undefined'
    && typeof VideoFrame !== 'undefined'
    && typeof AudioData !== 'undefined'
    && typeof OfflineAudioContext !== 'undefined'
}

/**
 * Render the current document's root timeline to an MP4 blob.
 * Deterministic: sets the playhead to each frame in turn, lets the
 * runtime fire scripts + enterFrame, waits for Pixi to repaint, and
 * snapshots the canvas. Audio is pre-mixed from timeline audio spans
 * via OfflineAudioContext.
 */
export async function exportToVideoWebCodecs(opts: WebCodecsExportOptions): Promise<Blob> {
  if (!canExportMp4WebCodecs()) {
    throw new Error('WebCodecs not available in this browser. Requires Electron 41+ / Chrome 124+ / Safari 17.4+.')
  }
  const { runtime, onProgress } = opts
  const canvas = runtime.canvas
  if (!canvas) throw new Error('Stage canvas not ready — mount the Stage before exporting.')

  const store = useStore.getState()
  const doc = store.doc
  const rootSym = doc.symbols[doc.rootSymbolId]
  if (!rootSym) throw new Error('Root symbol missing — cannot export.')

  const fps = rootSym.fps ?? doc.stage.fps ?? 24
  const totalFrames = Math.max(1, rootSym.totalFrames)
  const fromFrame = Math.max(1, Math.floor(opts.fromFrame ?? 1))
  const toFrame = Math.min(totalFrames, Math.floor(opts.toFrame ?? totalFrames))
  const frameCount = Math.max(1, toFrame - fromFrame + 1)
  const keyFrameInterval = Math.max(1, Math.floor(opts.keyFrameInterval ?? 30))

  // Pixi's backing store uses actual pixel dims, not CSS dims. Use those
  // so we don't downsample on high-DPI displays.
  const width = opts.width ?? canvas.width
  const height = opts.height ?? canvas.height
  if (!width || !height) throw new Error(`Canvas has zero dimensions (${width}×${height}).`)

  // ── Snapshot + freeze playback state ────────────────────────
  // We drive the playhead manually; the rAF playhead loop must not
  // also be ticking or it'll race us.
  const wasPlaying = store.isPlaying
  const prevPlayhead = store.playhead
  const prevSelectedFrame = store.selectedFrame
  if (wasPlaying) store.setPlaying(false)
  runtime.onStop()
  runtime.reset()

  // ── Audio: pre-render timeline audio spans ───────────────────
  const durationSec = frameCount / fps
  let audioBuffer: AudioBuffer | null = null
  try {
    audioBuffer = await preRenderAudio({
      doc, rootSymbolId: doc.rootSymbolId, fps, fromFrame, toFrame, durationSec,
    })
  } catch (err) {
    console.warn('[Flash2026] audio pre-render failed, exporting without audio:', err)
  }
  const hasAudio = audioBuffer !== null && audioBuffer.length > 0

  // ── Muxer ───────────────────────────────────────────────────
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width, height, frameRate: fps },
    ...(hasAudio ? {
      audio: { codec: 'aac', numberOfChannels: AUDIO_CHANNELS, sampleRate: AUDIO_SAMPLE_RATE },
    } : {}),
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  })

  // ── Video encoder ───────────────────────────────────────────
  let videoEncodeError: Error | null = null
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => { videoEncodeError = e instanceof Error ? e : new Error(String(e)) },
  })
  videoEncoder.configure({
    codec: VIDEO_CODEC,
    width,
    height,
    // 8 Mbps — same as the MediaRecorder path. Explicit beats Chromium's
    // "about 1 Mbps at default" quietly-lossy heuristic.
    bitrate: 8_000_000,
    framerate: fps,
  })

  // ── Offline video loop ──────────────────────────────────────
  const usPerFrame = 1_000_000 / fps
  let prevF = fromFrame - 1   // feed runtime.onTick a "before-start" prev
  for (let i = 0; i < frameCount; i++) {
    if (videoEncodeError) throw videoEncodeError
    const f = fromFrame + i

    // Park the playhead at f. We use setPlayhead(+selectedFrame) so the
    // Stage's store subscriptions + runtime.onTick both see the same
    // frame, matching the interactive path.
    useStore.getState().setPlayhead(f)
    useStore.getState().setSelectedFrame(f)

    // Fire scripts + enterFrame for this frame. Using the public onTick
    // keeps the nested-instance playhead advance logic active.
    runtime.onTick(prevF, f)
    prevF = f

    // Scripts can call `_root.play()` / `self.play()` mid-render, which
    // flips isPlaying → true and would wake the rAF playhead loop to
    // race our offline step. Force it back to false after every tick.
    if (useStore.getState().isPlaying) {
      useStore.getState().setPlaying(false)
    }

    // Wait for the Stage's React effect to flush (first rAF) + Pixi's
    // ticker to render the new scene graph (second rAF). Without the
    // double wait, the VideoFrame sometimes captures the previous
    // frame's pixels on slower machines.
    await nextFrame()
    await nextFrame()

    const timestamp = Math.round(i * usPerFrame)
    const frame = new VideoFrame(canvas, { timestamp, duration: usPerFrame })
    const keyFrame = i === 0 || (i % keyFrameInterval) === 0
    videoEncoder.encode(frame, { keyFrame })
    frame.close()

    // Throttle: if the encoder is behind, back off until it catches
    // up. Avoids ballooning memory on long exports without forcing a
    // full flush (which would disrupt GOP boundaries).
    while (videoEncoder.encodeQueueSize > 8) {
      await new Promise(r => setTimeout(r, 0))
    }

    onProgress?.((i + 1) / frameCount)
  }
  await videoEncoder.flush()
  videoEncoder.close()
  if (videoEncodeError) throw videoEncodeError

  // ── Audio encoding (if any) ─────────────────────────────────
  if (hasAudio && audioBuffer) {
    let audioEncodeError: Error | null = null
    const audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (e) => { audioEncodeError = e instanceof Error ? e : new Error(String(e)) },
    })
    audioEncoder.configure({
      codec: AUDIO_CODEC,
      numberOfChannels: AUDIO_CHANNELS,
      sampleRate: AUDIO_SAMPLE_RATE,
      bitrate: 192_000,
    })

    // Interleave channels into a single Float32Array (f32-planar isn't
    // uniformly supported by AudioEncoder across platforms — f32 interleaved
    // is the safest bet).
    const totalSamples = audioBuffer.length
    const left = audioBuffer.getChannelData(0)
    const right = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : left

    for (let pos = 0; pos < totalSamples; pos += AUDIO_CHUNK) {
      if (audioEncodeError) throw audioEncodeError
      const chunkLen = Math.min(AUDIO_CHUNK, totalSamples - pos)
      const interleaved = new Float32Array(chunkLen * AUDIO_CHANNELS)
      for (let i = 0; i < chunkLen; i++) {
        interleaved[i * 2]     = left[pos + i]
        interleaved[i * 2 + 1] = right[pos + i]
      }
      const data = new AudioData({
        format: 'f32',
        sampleRate: AUDIO_SAMPLE_RATE,
        numberOfChannels: AUDIO_CHANNELS,
        numberOfFrames: chunkLen,
        timestamp: Math.round((pos / AUDIO_SAMPLE_RATE) * 1_000_000),
        data: interleaved,
      })
      audioEncoder.encode(data)
      data.close()
    }
    await audioEncoder.flush()
    audioEncoder.close()
    if (audioEncodeError) throw audioEncodeError
  }

  // ── Finalise + restore state ───────────────────────────────
  muxer.finalize()
  const out = new Blob([muxer.target.buffer], { type: 'video/mp4' })

  // Return the UI to its pre-export state. We don't auto-resume play;
  // leaving the user stopped after an export is the least surprising.
  useStore.getState().setPlayhead(prevPlayhead)
  useStore.getState().setSelectedFrame(prevSelectedFrame)
  runtime.reset()

  return out
}

/** One-frame pause — resolves after the next animation frame tick. */
function nextFrame(): Promise<void> {
  return new Promise(resolve => requestAnimationFrame(() => resolve()))
}

/**
 * Walk the root symbol's timeline looking for audio spans whose start
 * frame falls inside [fromFrame, toFrame]. For each, decode the
 * referenced asset, schedule it at its offset inside an
 * OfflineAudioContext, then render to a stereo 44.1kHz AudioBuffer
 * sized to exactly match the video duration.
 *
 * Returns null on total silence — caller then skips the audio track.
 */
async function preRenderAudio(args: {
  doc: import('../document/types').Document
  rootSymbolId: string
  fps: number
  fromFrame: number
  toFrame: number
  durationSec: number
}): Promise<AudioBuffer | null> {
  const { doc, rootSymbolId, fps, fromFrame, toFrame, durationSec } = args
  const sym = doc.symbols[rootSymbolId]
  if (!sym) return null

  // Collect all audio spans inside the export window.
  const spans: Array<{ span: AudioSpan; offsetSec: number }> = []
  for (const layer of sym.layers) {
    for (const span of layer.spans) {
      if (span.type !== 'audio') continue
      if (span.start < fromFrame || span.start > toFrame) continue
      spans.push({
        span,
        offsetSec: (span.start - fromFrame) / fps,
      })
    }
  }
  if (spans.length === 0) return null

  const length = Math.max(1, Math.ceil(durationSec * AUDIO_SAMPLE_RATE))
  const octx = new OfflineAudioContext(AUDIO_CHANNELS, length, AUDIO_SAMPLE_RATE)

  // Decode once per unique assetId (spans often reuse the same clip).
  // Use a plain AudioContext to decode — OfflineAudioContext supports
  // decodeAudioData directly in Chrome / Edge.
  const decoded = new Map<string, AudioBuffer>()
  for (const { span } of spans) {
    if (decoded.has(span.assetId)) continue
    const asset = doc.assets[span.assetId]
    if (!asset || asset.kind !== 'audio') continue
    try {
      const bytes = dataUrlToArrayBuffer(asset.data)
      const ab = await octx.decodeAudioData(bytes)
      decoded.set(span.assetId, ab)
    } catch (err) {
      console.warn(`[Flash2026] Couldn't decode audio asset "${asset.name}":`, err)
    }
  }

  for (const { span, offsetSec } of spans) {
    const buf = decoded.get(span.assetId)
    if (!buf) continue
    const src = octx.createBufferSource()
    src.buffer = buf
    src.loop = Boolean(span.loop)
    // If the span has an explicit length (in frames) and it's shorter
    // than the buffer, stop playback at that moment. This matches what
    // a user would expect when they trim an audio span in the timeline.
    const spanDurationSec = span.length / fps
    if (span.loop) {
      src.loopStart = 0
      src.loopEnd = buf.duration
    }
    const gain = octx.createGain()
    gain.gain.value = span.volume ?? 1
    src.connect(gain).connect(octx.destination)
    const startAt = Math.max(0, offsetSec)
    src.start(startAt)
    if (span.loop && Number.isFinite(spanDurationSec) && spanDurationSec > 0) {
      src.stop(startAt + spanDurationSec)
    } else if (!span.loop) {
      // Let the buffer play naturally; only stop if the span's length
      // cuts it short.
      const natural = buf.duration
      if (spanDurationSec > 0 && spanDurationSec < natural) {
        src.stop(startAt + spanDurationSec)
      }
    }
  }

  return await octx.startRendering()
}

/** Convert a data: URL (base64 or URI-encoded) to an ArrayBuffer for
    decodeAudioData. Assets in our doc are stored as data URLs. */
function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer {
  const comma = dataUrl.indexOf(',')
  if (comma < 0) throw new Error('Not a data URL')
  const header = dataUrl.slice(0, comma)
  const payload = dataUrl.slice(comma + 1)
  if (/;base64/i.test(header)) {
    const bin = atob(payload)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out.buffer
  }
  // URI-encoded (rare for audio but possible)
  const text = decodeURIComponent(payload)
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xff
  return bytes.buffer
}
