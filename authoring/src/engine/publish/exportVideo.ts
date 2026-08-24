/**
 * Export the currently-loaded movie as an MP4 video.
 *
 * Uses MediaRecorder with `video/mp4;codecs=avc1.42001f,mp4a.40.2`
 * — H.264 baseline + AAC-LC. Chromium 130+ (Electron 41) records
 * this container natively; older browsers fall over when we try.
 * WebM fallback is DELIBERATELY not offered — the user's downstream
 * pipeline (After Effects, ffmpeg colour grading, etc.) only
 * accepts MP4.
 *
 * ## How audio routing works
 *
 * The runtime's `audio.play()` normally creates a bare HTMLAudioElement
 * and calls .play() on it. That sends samples to the speakers but not
 * to our MediaRecorder. To capture audio tracks on timeline into the
 * video output, we must:
 *
 *   1. Build an AudioContext with a MediaStreamDestination.
 *   2. Patch the runtime so every audio.play() creates its Audio
 *      element AND routes it through the AudioContext via
 *      MediaElementAudioSourceNode.
 *   3. Combine the destination stream's audio track with the canvas
 *      stream's video track into one MediaStream.
 *   4. Feed that combined stream to MediaRecorder.
 *
 * The runtime exposes `setRecordingAudioDestination()` to install the
 * routing; we restore the default (bare Audio elements → speakers)
 * when we're done.
 *
 * ## Timing
 *
 * This is a REAL-TIME capture — a 10-second export takes 10 seconds
 * of wall-clock time. If the movie can't hit its fps because the
 * machine is slow, the video frame count will drop along with it
 * (MediaRecorder takes whatever frames the canvas has when it
 * samples). Offline deterministic rendering is a future upgrade
 * (WebCodecs + mp4-muxer).
 */

import type { ScriptRuntime } from '../scripting/runtime'
import { useStore } from '../document/store'

export interface VideoExportOptions {
  canvas: HTMLCanvasElement
  runtime: ScriptRuntime
  durationMs: number
  fps: number
  onStart?: () => void
  /** 0..1 — roughly `elapsedMs / durationMs`. Called on an rAF. */
  onProgress?: (ratio: number) => void
}

/** Preferred MP4 codec string — H.264 baseline profile + AAC-LC. */
const MP4_MIME = 'video/mp4;codecs=avc1.42001f,mp4a.40.2'

/** Returns true if the running browser can record MP4 natively. */
export function canExportMp4(): boolean {
  try {
    return typeof MediaRecorder !== 'undefined'
      && MediaRecorder.isTypeSupported(MP4_MIME)
  } catch { return false }
}

/**
 * Record the current document's playback into an MP4 blob. Plays
 * the timeline from frame 1 for `durationMs`, captures the canvas
 * + any audio.play()s into a single MediaRecorder stream, and
 * resolves with the encoded blob.
 *
 * The function returns control to the caller (async) once recording
 * is underway. Playback is automatically rewound + started inside;
 * no need to pre-set state — whatever the runtime was doing, we
 * reset it.
 */
export async function exportToVideo(opts: VideoExportOptions): Promise<Blob> {
  if (!canExportMp4()) {
    throw new Error('MP4 recording is not supported in this browser. Electron 41+ / Chrome 124+ required.')
  }
  const { canvas, runtime, durationMs, fps } = opts
  if (durationMs <= 0) throw new Error('Duration must be > 0.')

  // ── Build streams ───────────────────────────────────────────
  // Canvas: specify fps so MediaRecorder gets a predictable sample
  // rate even if the authoring render runs at rAF > fps.
  const videoStream = canvas.captureStream(fps)

  // Audio: an AudioContext + MediaStreamDestination that the runtime
  // will route every audio.play() through for the duration of the
  // recording. Destination output is NOT connected to ctx.destination
  // because the runtime's own Audio elements still .play() into the
  // speakers — we'd double-hear otherwise.
  const audioCtx = new AudioContext()
  const audioDest = audioCtx.createMediaStreamDestination()
  runtime.setRecordingAudioDestination(audioCtx, audioDest)

  const combined = new MediaStream([
    ...videoStream.getVideoTracks(),
    ...audioDest.stream.getAudioTracks(),
  ])

  // ── Set up the recorder ─────────────────────────────────────
  const recorder = new MediaRecorder(combined, {
    mimeType: MP4_MIME,
    // Bitrate tuned for 1080p60 — Chromium uses a sane default if
    // unset, but being explicit keeps size predictable.
    videoBitsPerSecond: 8_000_000,
    audioBitsPerSecond: 192_000,
  })
  const chunks: Blob[] = []
  recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data) }

  const done = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      cleanup()
      resolve(new Blob(chunks, { type: MP4_MIME.split(';')[0] }))
    }
    recorder.onerror = (e) => {
      cleanup()
      reject(e instanceof Error ? e : new Error('MediaRecorder error: ' + String(e)))
    }
  })

  function cleanup() {
    runtime.setRecordingAudioDestination(null, null)
    try { audioCtx.close() } catch { /* ignore */ }
    videoStream.getTracks().forEach(t => t.stop())
    audioDest.stream.getTracks().forEach(t => t.stop())
  }

  // ── Rewind, kick playback ───────────────────────────────────
  // We rewind the playhead to frame 1 so the recorded output has a
  // predictable start. We deliberately DON'T call runtime.reset() —
  // that would wipe any clone / listener state the user set up
  // before pressing Export (interactive scenes with pre-spawned
  // clones should survive the recording). Interactions during the
  // recording are captured automatically because canvas.captureStream
  // samples whatever Pixi drew last.
  const store = useStore.getState()
  store.setPlayhead(1)
  store.setSelectedFrame(1)
  runtime.onPlayStart()
  store.setPlaying(true)

  opts.onStart?.()
  // DO NOT pass a timeslice here. With MP4, Chromium interprets a
  // timeslice argument as a request for *fragmented MP4* (fMP4) —
  // every timeslice ms it emits a separate moof/mdat chunk, and
  // naive concatenation produces a file that many players read as
  // "only the last fragment" (the symptom: a 10s recording opens as
  // a 2s clip showing only the tail).
  // Calling start() with no args buffers internally and emits one
  // complete, non-fragmented MP4 on stop. Uses more memory but is
  // the only way to get a standard MP4 out of the Chromium recorder.
  recorder.start()

  // Progress ticker — rAF polls elapsed vs target and fires the
  // callback + stops when done. Using rAF (not setTimeout) so the
  // UI stays responsive and the stop happens on the same render
  // tick as the final visible frame.
  const startedAt = performance.now()
  return new Promise<Blob>((resolve, reject) => {
    let stopped = false
    function tick() {
      if (stopped) return
      const elapsed = performance.now() - startedAt
      const ratio = Math.min(1, elapsed / durationMs)
      opts.onProgress?.(ratio)
      if (elapsed >= durationMs) {
        stopped = true
        // Stop playback first so a frame-script at the final frame
        // doesn't kick off stuff after the recorder has stopped.
        useStore.getState().setPlaying(false)
        try { recorder.stop() } catch (e) { reject(e as Error); return }
        done.then(resolve, reject)
        return
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
}

/**
 * Trigger a browser file download for a Blob. Same pattern the HTML
 * export uses — create an object URL, click an anchor, revoke.
 */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
