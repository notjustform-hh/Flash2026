import { useEffect, useState } from 'react'
import { X, FileText, Film } from 'react-feather'
import { useStore } from '../engine/document/store'
import { exportToHTML } from '../engine/publish/exportHTML'
import { exportToVideo, canExportMp4, downloadBlob } from '../engine/publish/exportVideo'
import {
  exportToVideoWebCodecs,
  canExportMp4WebCodecs,
} from '../engine/publish/exportVideoWebCodecs'
import { getBridge, IS_ELECTRON } from '../services/electronBridge'
import type { ScriptRuntime } from '../engine/scripting/runtime'

/**
 * Export dialog — opens when Publish is pressed. Two modes:
 *
 * - HTML: single self-contained HTML with the movie + runtime.
 *   Identical output to what Publish used to produce directly.
 * - MP4:  MediaRecorder-based real-time capture. Plays the timeline
 *   from frame 1 for `duration` seconds, captures the canvas +
 *   any audio.play() calls into a MediaStream, encodes to MP4
 *   (H.264 + AAC). The dialog closes as soon as recording starts
 *   so the user can click / drag on stage during capture —
 *   interactions are reflected in the video.
 */
export function ExportDialog({
  runtime,
  open,
  onClose,
}: {
  runtime: ScriptRuntime
  open: boolean
  onClose: () => void
}) {
  const doc = useStore(s => s.doc)
  const [mode, setMode] = useState<'html' | 'mp4'>('html')
  // MP4 capture path. 'deterministic' uses WebCodecs — frame-accurate,
  // full fps, clean MP4, but no interaction capture. 'realtime' uses
  // MediaRecorder — real wall-clock playback, captures clicks + script
  // audio. We default to whichever is available; prefer deterministic.
  const webcodecsSupported = canExportMp4WebCodecs()
  const mediarecorderSupported = canExportMp4()
  const [mp4Mode, setMp4Mode] = useState<'deterministic' | 'realtime'>(
    webcodecsSupported ? 'deterministic' : 'realtime',
  )
  const [durationSec, setDurationSec] = useState(() => {
    // Default to one full loop of the root symbol.
    const sym = doc.symbols[doc.rootSymbolId]
    const fps = sym?.fps ?? doc.stage.fps ?? 24
    const frames = sym?.totalFrames ?? 60
    return Math.max(1, Math.round(frames / fps))
  })
  const mp4Supported = webcodecsSupported || mediarecorderSupported

  // Esc to close.
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [open, onClose])

  if (!open) return null

  const doExport = async () => {
    const safeName = (doc.name || 'movie').replace(/\s+/g, '_')
    if (mode === 'html') {
      const html = exportToHTML(doc)
      if (IS_ELECTRON) {
        // Electron path — native save dialog via preload bridge.
        const buf = new TextEncoder().encode(html).buffer as ArrayBuffer
        await getBridge().publishProject(doc.name || 'Untitled', [
          { name: `${safeName}.html`, buffer: buf },
        ])
      } else {
        const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
        downloadBlob(blob, `${safeName}.html`)
      }
      onClose()
      return
    }
    // MP4
    if (!runtime.canvas) {
      alert('Stage canvas not ready. Reload and try again.')
      return
    }
    const rootSym = doc.symbols[doc.rootSymbolId]
    const fps = rootSym?.fps ?? doc.stage.fps ?? 24
    // For the deterministic path the user-facing "duration" isn't used
    // — we render the whole root symbol's timeline. For real-time, we
    // honour the user's chosen duration.
    const frameCount = rootSym?.totalFrames ?? Math.round(durationSec * fps)
    const effectiveDurationMs = mp4Mode === 'deterministic'
      ? (frameCount / fps) * 1000
      : durationSec * 1000
    onClose()  // close dialog before recording so user can interact with stage
    // Hand off to the progress toast via a global event. Same events for
    // both modes — the indicator doesn't care how the frames are made.
    window.dispatchEvent(new CustomEvent('flash2026:record-start', {
      detail: { durationMs: effectiveDurationMs, deterministic: mp4Mode === 'deterministic' },
    }))
    try {
      let blob: Blob
      if (mp4Mode === 'deterministic' && webcodecsSupported) {
        blob = await exportToVideoWebCodecs({
          runtime,
          onProgress: (ratio) => {
            window.dispatchEvent(new CustomEvent('flash2026:record-progress', { detail: { ratio } }))
          },
        })
      } else {
        blob = await exportToVideo({
          canvas: runtime.canvas,
          runtime,
          durationMs: durationSec * 1000,
          fps,
          onProgress: (ratio) => {
            window.dispatchEvent(new CustomEvent('flash2026:record-progress', { detail: { ratio } }))
          },
        })
      }
      if (IS_ELECTRON) {
        const buf = await blob.arrayBuffer()
        await getBridge().publishProject(doc.name || 'Untitled', [
          { name: `${safeName}.mp4`, buffer: buf },
        ])
      } else {
        downloadBlob(blob, `${safeName}.mp4`)
      }
    } catch (err) {
      console.error('[Flash2026] video export failed', err)
      alert('Video export failed: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      window.dispatchEvent(new CustomEvent('flash2026:record-end'))
    }
  }

  return (
    <div
      // Modal backdrop — click outside to close.
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0,
        background: 'rgba(10, 12, 16, 0.45)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        zIndex: 100,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 420,
          background: 'var(--bg-float)',
          borderRadius: 12,
          boxShadow: 'var(--shadow-float)',
          padding: 20,
          display: 'flex', flexDirection: 'column', gap: 16,
        }}
      >
        <div className="flex items-center justify-between">
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>Export</div>
          <button className="pill icon-only" style={{ height: 22, width: 22 }} onClick={onClose} title="Close">
            <X size={12} />
          </button>
        </div>

        {/* Format picker — two cards */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <FormatCard
            icon={<FileText size={18} />}
            label="HTML"
            hint="Single self-contained file"
            active={mode === 'html'}
            onClick={() => setMode('html')}
          />
          <FormatCard
            icon={<Film size={18} />}
            label="MP4"
            hint={mp4Supported ? 'H.264 + AAC' : 'Not supported here'}
            active={mode === 'mp4'}
            disabled={!mp4Supported}
            onClick={() => setMode('mp4')}
          />
        </div>

        {/* Options per mode */}
        {mode === 'mp4' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {/* Deterministic ↔ real-time switch. Only show the toggle
               when WebCodecs is present — otherwise there's only one
               path and showing a disabled toggle just adds noise. */}
            {webcodecsSupported && (
              <div>
                <div style={{ fontSize: 11, color: 'var(--text-lo)', marginBottom: 6 }}>
                  Capture mode
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <ModePill
                    label="Deterministic"
                    hint="Offline render, full fps"
                    active={mp4Mode === 'deterministic'}
                    onClick={() => setMp4Mode('deterministic')}
                  />
                  <ModePill
                    label="Real-time"
                    hint="Captures interactions"
                    active={mp4Mode === 'realtime'}
                    disabled={!mediarecorderSupported}
                    onClick={() => setMp4Mode('realtime')}
                  />
                </div>
              </div>
            )}

            {/* Duration only matters for real-time capture. The
               deterministic path renders the full root-symbol timeline. */}
            {mp4Mode === 'realtime' && (
              <div>
                <div style={{ fontSize: 11, color: 'var(--text-lo)', marginBottom: 6 }}>
                  Duration (seconds)
                </div>
                <input
                  type="number"
                  value={durationSec}
                  min={1}
                  step={1}
                  onChange={(e) => setDurationSec(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
                  style={{
                    width: '100%', height: 28, padding: '0 10px',
                    background: 'var(--bg-input)', color: 'var(--text)',
                    border: '1px solid var(--border)', borderRadius: 6,
                    fontFamily: 'var(--mono), monospace', fontSize: 12,
                  }}
                />
              </div>
            )}

            <div style={{ fontSize: 11, color: 'var(--text-lo)', lineHeight: 1.5 }}>
              {mp4Mode === 'deterministic' ? (
                <>
                  Renders the root timeline frame-by-frame. Output always contains exactly
                  {' '}<strong>{doc.symbols[doc.rootSymbolId]?.totalFrames ?? '?'}</strong>
                  {' '}frames at <strong>{doc.symbols[doc.rootSymbolId]?.fps ?? doc.stage.fps}fps</strong>,
                  regardless of machine speed. Audio on the timeline is mixed in.
                  Stage interactions and <code>audio.play()</code> from scripts are NOT captured —
                  switch to Real-time for that.
                </>
              ) : (
                <>
                  Real-time capture — a {durationSec}s clip takes {durationSec}s to record.
                  Click and drag on stage during recording to include interactions in the video.
                  Audio played via <code>audio.play()</code> is captured. May drop frames on
                  slow machines.
                </>
              )}
            </div>
          </div>
        )}
        {mode === 'html' && (
          <div style={{ fontSize: 11, color: 'var(--text-lo)', lineHeight: 1.5 }}>
            Publishes a standalone HTML file you can host or open locally.
            {doc.settings?.export?.responsive
              ? <> Responsive mode is <strong>on</strong> — canvas fills 100vw/100vh.</>
              : <> Fixed mode — canvas is centred at its authored size.</>}
          </div>
        )}

        <div className="flex items-center justify-end gap-2" style={{ marginTop: 4 }}>
          <button
            className="pill"
            style={{ height: 28, padding: '0 14px', fontSize: 12 }}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className="pill primary"
            style={{
              height: 28, padding: '0 14px', fontSize: 12,
              background: 'var(--accent)', color: 'var(--bg)',
              border: '1px solid var(--accent)', fontWeight: 600,
            }}
            onClick={doExport}
            disabled={mode === 'mp4' && !mp4Supported}
          >
            Export {mode === 'html' ? 'HTML' : 'MP4'}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Compact pill used inside the MP4 options panel for the
    deterministic ↔ real-time switch. Visually smaller than FormatCard
    since it's a nested sub-choice, not the primary format decision. */
function ModePill({
  label, hint, active, disabled, onClick,
}: {
  label: string
  hint: string
  active: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        padding: '8px 10px',
        background: active ? 'var(--accent-muted)' : 'var(--bg)',
        border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
        borderRadius: 6,
        textAlign: 'left',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.45 : 1,
        color: active ? 'var(--accent)' : 'var(--text)',
        display: 'flex', flexDirection: 'column', gap: 2,
      }}
    >
      <span style={{ fontSize: 12, fontWeight: 600 }}>{label}</span>
      <span style={{ fontSize: 10, color: active ? 'var(--accent-dk)' : 'var(--text-lo)' }}>
        {hint}
      </span>
    </button>
  )
}

function FormatCard({
  icon, label, hint, active, disabled, onClick,
}: {
  icon: React.ReactNode
  label: string
  hint: string
  active: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        padding: '12px 14px',
        background: active ? 'var(--accent-muted)' : 'var(--bg)',
        border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
        borderRadius: 8,
        textAlign: 'left',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.45 : 1,
        color: active ? 'var(--accent)' : 'var(--text)',
        display: 'flex', flexDirection: 'column', gap: 4,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {icon}
        <span style={{ fontSize: 13, fontWeight: 600 }}>{label}</span>
      </div>
      <span style={{ fontSize: 11, color: active ? 'var(--accent-dk)' : 'var(--text-lo)' }}>
        {hint}
      </span>
    </button>
  )
}

/**
 * Small floating progress pill that appears during MP4 recording.
 * Listens for the three custom events exportVideo dispatches; the
 * dialog closes as soon as recording starts, so this is the only
 * indicator the user has that recording is active.
 */
export function RecordingIndicator() {
  const [state, setState] = useState<{
    on: boolean; ratio: number; durationMs: number; deterministic: boolean
  }>({ on: false, ratio: 0, durationMs: 0, deterministic: false })
  useEffect(() => {
    const onStart = (e: Event) => {
      const detail = (e as CustomEvent<{ durationMs: number; deterministic?: boolean }>).detail
      setState({
        on: true, ratio: 0, durationMs: detail.durationMs,
        deterministic: Boolean(detail.deterministic),
      })
    }
    const onProgress = (e: Event) => {
      const detail = (e as CustomEvent<{ ratio: number }>).detail
      setState(s => ({ ...s, ratio: detail.ratio }))
    }
    const onEnd = () => setState(s => ({ ...s, on: false }))
    window.addEventListener('flash2026:record-start', onStart)
    window.addEventListener('flash2026:record-progress', onProgress)
    window.addEventListener('flash2026:record-end', onEnd)
    return () => {
      window.removeEventListener('flash2026:record-start', onStart)
      window.removeEventListener('flash2026:record-progress', onProgress)
      window.removeEventListener('flash2026:record-end', onEnd)
    }
  }, [])

  if (!state.on) return null
  // In deterministic mode the "clock" is the encoding progress ratio,
  // not wall-clock elapsed. Label the indicator differently so the
  // user doesn't mistake a long encode for a bug.
  const pct = Math.round(state.ratio * 100)
  const totalSec = (state.durationMs / 1000)
  const label = state.deterministic
    ? `Rendering ${pct}% (${totalSec.toFixed(0)}s clip)`
    : `Recording ${(state.ratio * state.durationMs / 1000).toFixed(1)}s / ${totalSec.toFixed(0)}s`
  return (
    <div
      style={{
        position: 'fixed',
        top: 60, left: '50%', transform: 'translateX(-50%)',
        zIndex: 90,
        padding: '8px 14px',
        // Red dot for real-time capture (matches the familiar
        // record-button metaphor); muted accent for deterministic
        // render — it's not "live" so a recording red would mislead.
        background: state.deterministic
          ? 'rgba(46, 155, 250, 0.95)'
          : 'rgba(220, 38, 38, 0.95)',
        color: '#ffffff',
        borderRadius: 20,
        fontSize: 12,
        fontFamily: 'var(--mono), monospace',
        boxShadow: '0 4px 12px rgba(0,0,0,0.25)',
        display: 'flex', alignItems: 'center', gap: 10,
        pointerEvents: 'none',  // never block stage clicks
      }}
    >
      <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#fff' }} />
      {label}
    </div>
  )
}
