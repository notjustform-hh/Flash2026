import { useRef, useEffect, useState } from 'react'
import { Eye, EyeOff, Lock, Unlock, Plus, Trash2, TrendingUp, FileText, Code, Volume2, Circle } from 'react-feather'
import { useStore, getActiveSymbol } from '../engine/document/store'
import type { Document, Layer, FrameSpan, KeyframeSpan } from '../engine/document/types'

const LAYER_COL_W = 200
const FRAME_W = 14
const ROW_H = 26
const HEADER_H = 28

export function Timeline() {
  const doc = useStore(s => s.doc)
  const symbolId = useStore(s => s.selectedSymbolId)
  const selectedLayerId = useStore(s => s.selectedLayerId)
  const setSelectedLayer = useStore(s => s.setSelectedLayer)
  const selectedFrame = useStore(s => s.selectedFrame)
  const setSelectedFrame = useStore(s => s.setSelectedFrame)
  const playhead = useStore(s => s.playhead)

  const addLayer = useStore(s => s.addLayer)
  const deleteLayer = useStore(s => s.deleteLayer)
  const reorderLayer = useStore(s => s.reorderLayer)
  const insertKeyframe = useStore(s => s.insertKeyframe)
  const insertBlankKeyframe = useStore(s => s.insertBlankKeyframe)
  const toggleTweenAt = useStore(s => s.toggleTweenAt)
  const addScriptSpan = useStore(s => s.addScriptSpan)
  const setSelectedScriptSpan = useStore(s => s.setSelectedScriptSpan)
  const addAudioSpan = useStore(s => s.addAudioSpan)

  const sym = getActiveSymbol(doc, symbolId)
  const totalFrames = sym.totalFrames
  const ruler = useRef<HTMLDivElement>(null)
  const [scrubbing, setScrubbing] = useState(false)

  // ── Span drag state (keyframe / script drag on timeline) ─────
  const dragRef = useRef<{
    layerId: string
    spanId: string
    originStart: number
    startClientX: number
    docBefore: Document
    didMove: boolean
  } | null>(null)

  // ── Layer drag state (reorder) ────────────────────────────────
  const [layerDrag, setLayerDrag] = useState<{
    layerId: string
    startClientY: number
    currentIndex: number
    hoverIndex: number
  } | null>(null)

  const startLayerDrag = (e: React.MouseEvent, layerId: string) => {
    e.stopPropagation()
    const idx = sym.layers.findIndex(l => l.id === layerId)
    if (idx === -1) return
    setLayerDrag({
      layerId,
      startClientY: e.clientY,
      currentIndex: idx,
      hoverIndex: idx,
    })
  }

  useEffect(() => {
    if (!layerDrag) return
    const move = (e: MouseEvent) => {
      const dy = e.clientY - layerDrag.startClientY
      const delta = Math.round(dy / ROW_H)
      const newIndex = Math.max(0, Math.min(sym.layers.length - 1, layerDrag.currentIndex + delta))
      if (newIndex !== layerDrag.hoverIndex) {
        setLayerDrag(d => d ? { ...d, hoverIndex: newIndex } : d)
      }
    }
    const up = () => {
      if (layerDrag.hoverIndex !== layerDrag.currentIndex) {
        reorderLayer(layerDrag.layerId, layerDrag.hoverIndex)
      }
      setLayerDrag(null)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
    return () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
  }, [layerDrag, sym.layers.length, reorderLayer])

  const onSpanMouseDown = (
    e: React.MouseEvent, layerId: string, span: FrameSpan
  ) => {
    if (span.type === 'tween') return   // tweens follow endpoints
    e.stopPropagation()
    dragRef.current = {
      layerId,
      spanId: span.id,
      originStart: span.start,
      startClientX: e.clientX,
      docBefore: useStore.getState().doc,
      didMove: false,
    }
  }

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const d = dragRef.current
      if (!d) return
      const deltaFrames = Math.round((e.clientX - d.startClientX) / FRAME_W)
      if (deltaFrames === 0) return
      const newStart = d.originStart + deltaFrames
      useStore.getState().moveSpanTo(d.layerId, d.spanId, newStart)
      // Read back current start to check if move actually applied
      const latest = useStore.getState().doc
      const layer = latest.symbols[useStore.getState().selectedSymbolId]
        ?.layers.find(l => l.id === d.layerId)
      const span = layer?.spans.find(s => s.id === d.spanId)
      if (span && span.start !== d.originStart) d.didMove = true
    }
    const onUp = () => {
      const d = dragRef.current
      if (!d) return
      if (d.didMove) {
        useStore.getState().pushUndoEntry('moveSpan', d.docBefore, useStore.getState().doc)
      } else {
        // Simple click — navigate to the span's start frame
        useStore.getState().setSelectedLayer(d.layerId)
        useStore.getState().setSelectedFrame(d.originStart)
      }
      dragRef.current = null
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [])

  const onRulerDown = (e: React.MouseEvent) => {
    if (!ruler.current) return
    const r = ruler.current.getBoundingClientRect()
    const f = clampFrame(Math.floor((e.clientX - r.left) / FRAME_W) + 1, totalFrames)
    setSelectedFrame(f)
    setScrubbing(true)
  }

  useEffect(() => {
    if (!scrubbing) return
    const move = (e: MouseEvent) => {
      if (!ruler.current) return
      const r = ruler.current.getBoundingClientRect()
      const f = clampFrame(Math.floor((e.clientX - r.left) / FRAME_W) + 1, totalFrames)
      setSelectedFrame(f)
    }
    const up = () => setScrubbing(false)
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
    return () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
  }, [scrubbing, totalFrames, setSelectedFrame])

  const onFrameCell = (layerId: string, frame: number) => {
    setSelectedLayer(layerId)
    setSelectedFrame(frame)
    // If this frame has a script span on an actions-type layer, open it.
    const layer = sym.layers.find(l => l.id === layerId)
    if (!layer) return
    const script = layer.spans.find(s => s.type === 'script' && frame === s.start)
    if (script) setSelectedScriptSpan(script.id)
    else setSelectedScriptSpan(null)
  }

  const activeLayerSelected = Boolean(selectedLayerId)
  const selLayer = sym.layers.find(l => l.id === selectedLayerId)

  // The button enables when there's EITHER a tween to remove here or
  // a from+to pair to span. Toggle semantics mean both states need the
  // same enabled condition.
  const tweenHere = selLayer ? coveringTween(selLayer, selectedFrame) : null
  const canTween = selLayer
    ? !!tweenHere || hasTweenablePair(selLayer, selectedFrame)
    : false
  const isActionsLayer = selLayer?.kind === 'actions'

  return (
    <div
      className="flex flex-col"
      style={{
        height: 240,
        // Timeline shares --bg with the workspace. Only the layer
        // rows sit on a subtle strip (--bg-float), so the layer
        // column visually separates from the frame grid even though
        // the chrome is gone. 10px left inset matches the ToolsRail.
        background: 'var(--bg)',
        paddingLeft: 10,
      }}
    >
      {/* Header strip with frame ruler — transparent, blends into
         the workspace. */}
      <div
        className="flex"
        style={{ height: HEADER_H, background: 'transparent' }}
      >
        {/* Spacer matches the layer column width so the frame ruler
           lines up with the frame grid below. No "Timeline" label
           here — the panel identifies itself via layout. */}
        <div style={{ width: LAYER_COL_W }} />
        <div
          ref={ruler}
          onMouseDown={onRulerDown}
          className="relative flex-1 mono cursor-col-resize overflow-hidden"
          style={{ fontSize: 9, color: 'var(--text-lo)' }}
        >
          {Array.from({ length: totalFrames }, (_, i) => {
            const f = i + 1
            const isMajor = f === 1 || f % 5 === 0
            if (!isMajor) return null
            return (
              <span
                key={f}
                style={{
                  position: 'absolute',
                  left: i * FRAME_W,
                  width: FRAME_W,
                  textAlign: 'center',
                  top: '50%',
                  transform: 'translateY(-50%)',
                }}
              >
                {f}
              </span>
            )
          })}
          <Playhead x={(playhead - 1) * FRAME_W + FRAME_W / 2} totalH={HEADER_H} accent />
          {selectedFrame !== Math.floor(playhead) && (
            <Playhead x={(selectedFrame - 1) * FRAME_W + FRAME_W / 2} totalH={HEADER_H} dim />
          )}
        </div>
      </div>

      {/* Body: layer list + frames grid. The whole body sits on a
         subtle --bg-float strip so the layer rows separate from the
         workspace backdrop without a hard divider. Rounded top
         corners + shadow give it the same floating-card feel as
         the Library / Inspector aside. */}
      <div
        className="flex-1 flex relative overflow-hidden"
        style={{
          background: 'var(--bg-float)',
          borderRadius: 10,
          boxShadow: 'var(--shadow-float)',
          marginRight: 10,
        }}
      >
        <div
          className="flex flex-col overflow-y-auto"
          style={{ width: LAYER_COL_W }}
        >
          {sym.layers.map((layer, idx) => {
            const isDragging = layerDrag?.layerId === layer.id
            const dragging = layerDrag
            // While dragging, visually offset the dragged row and the
            // rows it's displacing so the reorder reads immediately.
            let yOffset = 0
            if (dragging) {
              if (layer.id === dragging.layerId) {
                yOffset = (dragging.hoverIndex - dragging.currentIndex) * ROW_H
              } else if (
                dragging.hoverIndex > dragging.currentIndex &&
                idx > dragging.currentIndex && idx <= dragging.hoverIndex
              ) {
                yOffset = -ROW_H
              } else if (
                dragging.hoverIndex < dragging.currentIndex &&
                idx < dragging.currentIndex && idx >= dragging.hoverIndex
              ) {
                yOffset = ROW_H
              }
            }
            return (
              <LayerRow
                key={layer.id}
                layer={layer}
                selected={layer.id === selectedLayerId}
                alt={idx % 2 === 1}
                dragging={isDragging}
                yOffset={yOffset}
                onSelect={() => setSelectedLayer(layer.id)}
                onDragStart={(e) => startLayerDrag(e, layer.id)}
              />
            )
          })}
        </div>

        <div className="flex-1 relative overflow-auto">
          <div style={{ width: totalFrames * FRAME_W, position: 'relative' }}>
            {sym.layers.map((layer, idx) => (
              <FramesRow
                key={layer.id}
                layer={layer}
                totalFrames={totalFrames}
                alt={idx % 2 === 1}
                selected={layer.id === selectedLayerId}
                selectedFrame={selectedFrame}
                onFrameCell={onFrameCell}
                onSpanMouseDown={onSpanMouseDown}
              />
            ))}
            <div
              style={{
                position: 'absolute',
                top: 0, bottom: 0,
                left: (playhead - 1) * FRAME_W + FRAME_W / 2 - 0.5,
                width: 1,
                background: 'var(--accent)',
                pointerEvents: 'none',
              }}
            />
            {selectedFrame !== Math.floor(playhead) && (
              <div
                style={{
                  position: 'absolute',
                  top: 0, bottom: 0,
                  left: (selectedFrame - 1) * FRAME_W + FRAME_W / 2 - 0.5,
                  width: 1,
                  background: 'var(--text-lo)',
                  opacity: 0.6,
                  pointerEvents: 'none',
                }}
              />
            )}
          </div>
        </div>
      </div>

      {/* Toolbar — transparent so pills float over --bg. Same height
         as before, same spacing, only the solid background is gone. */}
      <div
        className="flex items-center gap-1"
        style={{ height: 36, background: 'transparent', paddingLeft: 12, paddingRight: 14, paddingTop: 6 }}
      >
        <button
          className="pill icon-only"
          style={{ height: 22, width: 22 }}
          onClick={() => addLayer()}
          title="New layer"
        >
          <Plus size={12} />
        </button>
        <button
          className="pill icon-only"
          style={{ height: 22, width: 22 }}
          onClick={() => selectedLayerId && deleteLayer(selectedLayerId)}
          title="Delete layer"
          disabled={!selectedLayerId}
        >
          <Trash2 size={12} />
        </button>

        <div style={{ width: 1, height: 16, background: 'var(--border)', margin: '0 4px' }} />

        <button
          className="pill"
          style={{ height: 22, padding: '0 10px', fontSize: 10 }}
          disabled={!activeLayerSelected}
          onClick={() => selectedLayerId && insertKeyframe(selectedLayerId, selectedFrame)}
          title="Insert Keyframe (F6)"
        >
          <span className="mono">◆</span> Keyframe
        </button>
        <button
          className="pill"
          style={{ height: 22, padding: '0 10px', fontSize: 10 }}
          disabled={!activeLayerSelected}
          onClick={() => selectedLayerId && insertBlankKeyframe(selectedLayerId, selectedFrame)}
          title="Insert Blank Keyframe (F7)"
        >
          <span className="mono">◇</span> Blank
        </button>
        <button
          className="pill"
          style={{
            height: 22, padding: '0 10px', fontSize: 10,
            // Highlight when a tween already exists here — the click
            // action is "remove" rather than "create", and the label
            // flips accordingly.
            background: tweenHere ? 'var(--accent)' : undefined,
            color:      tweenHere ? 'var(--bg)'     : undefined,
          }}
          disabled={!canTween}
          onClick={() => {
            if (!selectedLayerId) return
            toggleTweenAt(selectedLayerId, selectedFrame)
          }}
          title={tweenHere
            ? 'Remove tween — restores the gap between keyframes'
            : 'Create Motion Tween between this keyframe and the next'}
        >
          <TrendingUp size={10} /> {tweenHere ? 'Un-tween' : 'Tween →'}
        </button>

        <div style={{ width: 1, height: 16, background: 'var(--border)', margin: '0 4px' }} />

        <button
          className="pill"
          style={{ height: 22, padding: '0 10px', fontSize: 10 }}
          onClick={() => {
            if (!selectedLayerId) return
            const id = addScriptSpan(selectedLayerId, selectedFrame)
            if (id) setSelectedScriptSpan(id)
          }}
          disabled={!activeLayerSelected}
          title={isActionsLayer ? 'Add script on current frame' : 'Add script (creates on any layer; Actions layer recommended)'}
        >
          <Code size={10} /> + Script
        </button>

        <button
          className="pill"
          style={{ height: 22, padding: '0 10px', fontSize: 10 }}
          onClick={() => {
            // Pick an audio asset: first audio asset in library, or
            // prompt the user to drop one if there are none yet.
            if (!selectedLayerId) return
            const audioAssets = Object.values(doc.assets).filter(a => a.kind === 'audio')
            if (audioAssets.length === 0) {
              window.alert('No audio assets yet — drag an .mp3 / .wav onto the stage first.')
              return
            }
            // If more than one, prompt. Otherwise take the first.
            let assetId = audioAssets[0].id
            if (audioAssets.length > 1) {
              const list = audioAssets.map((a, i) => `${i + 1}. ${a.name}`).join('\n')
              const choice = window.prompt(`Which audio?\n${list}\n\nEnter a number:`, '1')
              const n = choice ? parseInt(choice, 10) - 1 : -1
              if (!Number.isFinite(n) || n < 0 || n >= audioAssets.length) return
              assetId = audioAssets[n].id
            }
            addAudioSpan(selectedLayerId, selectedFrame, assetId)
          }}
          disabled={!activeLayerSelected}
          title="Add audio trigger on current frame — fires when playhead crosses"
        >
          <Volume2 size={10} /> + Audio
        </button>

        <div style={{ flex: 1 }} />
        <div className="mono" style={{ fontSize: 10, color: 'var(--text-lo)' }}>
          {selectedFrame} / {totalFrames}
        </div>
      </div>
    </div>
  )
}

function LayerRow({
  layer, selected, alt, dragging, yOffset, onSelect, onDragStart,
}: {
  layer: Layer
  selected: boolean
  alt: boolean
  dragging: boolean
  yOffset: number
  onSelect: () => void
  onDragStart: (e: React.MouseEvent) => void
}) {
  const renameLayer = useStore(s => s.renameLayer)
  const toggleLayerMask = useStore(s => s.toggleLayerMask)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(layer.name)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    }
  }, [editing])

  // Keep the draft in sync if the layer name changes from elsewhere
  // (undo/redo, multi-user, etc) while we're not editing.
  useEffect(() => {
    if (!editing) setDraft(layer.name)
  }, [layer.name, editing])

  const commit = () => {
    if (draft.trim() && draft !== layer.name) renameLayer(layer.id, draft)
    else setDraft(layer.name)
    setEditing(false)
  }
  const cancel = () => {
    setDraft(layer.name)
    setEditing(false)
  }

  return (
    <div
      onClick={editing ? undefined : onSelect}
      onMouseDown={editing ? (e) => e.stopPropagation() : onDragStart}
      className="flex items-center gap-2"
      style={{
        // Leave room on the left for the 2px accent bar + breathing
        // gap before the eye icon. Right side matches the rest of
        // the panel's PX padding.
        paddingLeft: 14,
        paddingRight: 8,
        height: ROW_H,
        // Selected = accent tint. Unselected = fully transparent
        // (no zebra striping — the `alt` prop is kept on the
        // signature for callers but intentionally unused here).
        background: selected ? 'var(--accent-muted)' : 'transparent',
        borderLeft: selected ? '2px solid var(--accent)' : '2px solid transparent',
        cursor: editing ? 'text' : (dragging ? 'grabbing' : 'grab'),
        transform: yOffset ? `translateY(${yOffset}px)` : undefined,
        transition: dragging ? 'none' : 'transform 120ms ease',
        opacity: dragging ? 0.85 : 1,
        zIndex: dragging ? 2 : undefined,
        position: dragging ? 'relative' : undefined,
      }}
    >
      {layer.visible ? <Eye size={12} style={{ color: 'var(--text-mid)' }} /> : <EyeOff size={12} style={{ color: 'var(--text-lo)' }} />}
      {layer.locked ? <Lock size={12} style={{ color: 'var(--accent)' }} /> : <Unlock size={12} style={{ color: 'var(--text-lo)' }} />}
      {layer.kind === 'actions' && <FileText size={12} style={{ color: 'var(--accent)' }} />}
      {/* Mask toggle — filled circle on mask layers, hollow outline on
         masked layers (for clarity at a glance). Click to toggle. */}
      {(layer.kind === 'mask' || layer.kind === 'masked') && (
        <Circle
          size={11}
          onClick={(e) => { e.stopPropagation(); toggleLayerMask(layer.id) }}
          style={{
            color: 'var(--accent)',
            fill: layer.kind === 'mask' ? 'var(--accent)' : 'transparent',
            cursor: 'pointer',
          }}
        />
      )}
      {layer.kind === 'normal' && (
        <Circle
          size={11}
          onClick={(e) => { e.stopPropagation(); toggleLayerMask(layer.id) }}
          style={{ color: 'var(--text-lo)', cursor: 'pointer', opacity: 0.5 }}
          aria-label="Click to mask"
        />
      )}
      {editing ? (
        <input
          ref={inputRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter')  { e.preventDefault(); commit() }
            if (e.key === 'Escape') { e.preventDefault(); cancel() }
            // Keep the event local — global keyboard shortcuts (V/T/…)
            // would otherwise swallow single letters while we type.
            e.stopPropagation()
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          className="no-drag"
          style={{
            flex: 1, minWidth: 0,
            height: ROW_H - 6,
            background: 'var(--bg-input)',
            border: '1px solid var(--accent)',
            borderRadius: 3,
            outline: 'none',
            padding: '0 6px',
            fontSize: 11,
            fontFamily: 'var(--sans)',
            color: 'var(--text)',
            fontWeight: layer.kind === 'actions' ? 600 : 400,
          }}
        />
      ) : (
        <span
          onDoubleClick={(e) => {
            e.stopPropagation()
            setDraft(layer.name)
            setEditing(true)
          }}
          title="Double-click to rename"
          style={{
            flex: 1, fontSize: 11,
            color: 'var(--text)',
            fontWeight: layer.kind === 'actions' ? 600 : 400,
            userSelect: 'none',
          }}
        >
          {layer.name}
        </span>
      )}
    </div>
  )
}

function FramesRow({
  layer, totalFrames, selected, selectedFrame, onFrameCell, onSpanMouseDown,
}: {
  layer: Layer; totalFrames: number; alt: boolean;
  selected: boolean
  selectedFrame: number
  onFrameCell: (layerId: string, frame: number) => void
  onSpanMouseDown: (e: React.MouseEvent, layerId: string, span: FrameSpan) => void
}) {
  return (
    <div
      className="relative"
      style={{
        height: ROW_H,
        // Match the LayerRow: accent tint when this row's layer is
        // selected, otherwise transparent (no zebra striping).
        background: selected ? 'var(--accent-muted)' : 'transparent',
      }}
      onMouseDown={(e) => {
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
        const f = clampFrame(Math.floor((e.clientX - r.left) / FRAME_W) + 1, totalFrames)
        onFrameCell(layer.id, f)
      }}
    >
      {Array.from({ length: Math.floor(totalFrames / 5) }, (_, i) => (
        <div
          key={i}
          style={{
            position: 'absolute',
            top: 0, bottom: 0,
            left: (i + 1) * 5 * FRAME_W,
            width: 1,
            background: 'var(--border)',
            opacity: 0.5,
          }}
        />
      ))}
      {layer.spans.map(span => (
        <SpanGlyph
          key={span.id}
          span={span}
          onMouseDown={(e) => onSpanMouseDown(e, layer.id, span)}
        />
      ))}
    </div>
  )
}

function SpanGlyph({ span, onMouseDown }: { span: FrameSpan; onMouseDown: (e: React.MouseEvent) => void }) {
  const setSelectedScriptSpan = useStore(s => s.setSelectedScriptSpan)
  const selectedTweenSpanId = useStore(s => s.selectedTweenSpanId)
  const setSelectedTweenSpan = useStore(s => s.setSelectedTweenSpan)
  const left = (span.start - 1) * FRAME_W
  const width = span.length * FRAME_W
  // Keyframes / scripts / audio spans are directly draggable. Tweens
  // follow their endpoint keyframes and aren't draggable on their own.
  const draggable = span.type === 'keyframe' || span.type === 'script' || span.type === 'audio'
  const cursor = draggable ? 'grab' : 'default'

  if (span.type === 'keyframe') {
    const empty = span.nodes.length === 0
    const hasLabel = Boolean(span.label)
    return (
      <>
        {span.length > 1 && (
          <div
            onMouseDown={onMouseDown}
            style={{
              position: 'absolute',
              top: 4, height: ROW_H - 8,
              left: left + 1, width: width - 2,
              background: empty ? 'transparent' : 'var(--bg)',
              border: '1px solid var(--border)',
              borderRadius: 2,
              cursor,
            }}
          />
        )}
        <div
          onMouseDown={onMouseDown}
          onDoubleClick={(e) => {
            // Alt+dblclick or plain dblclick on an empty cell has no
            // competing action; open a prompt to set the label.
            e.stopPropagation()
            const current = span.label ?? ''
            const next = window.prompt('Keyframe label (leave empty to remove):', current)
            if (next === null) return  // cancelled
            useStore.getState().setKeyframeLabel(span.id, next)
          }}
          title={hasLabel ? `Label: ${span.label} — double-click to edit` : 'Double-click to label this keyframe'}
          style={{
            position: 'absolute',
            // Larger hit target — 12×ROW_H invisible area centered on the dot
            top: 0, height: ROW_H,
            left: left, width: FRAME_W,
            cursor,
            zIndex: 2,
          }}
        >
          {/* Visible dot inside the hit area */}
          <div
            style={{
              position: 'absolute',
              top: ROW_H / 2 - 3,
              left: FRAME_W / 2 - 3,
              width: 6, height: 6,
              borderRadius: '50%',
              background: empty ? 'transparent' : 'var(--text)',
              border: empty ? '1px solid var(--text-lo)' : 'none',
              pointerEvents: 'none',
            }}
          />
        </div>
        {hasLabel && (
          <div
            title={`Label: ${span.label}`}
            style={{
              position: 'absolute',
              top: 2, height: ROW_H - 4,
              left: left + FRAME_W + 2,
              padding: '0 4px',
              background: 'var(--accent)',
              color: 'var(--bg)',
              fontSize: 9,
              fontWeight: 600,
              fontFamily: 'var(--mono)',
              borderRadius: 2,
              display: 'flex', alignItems: 'center',
              pointerEvents: 'none',
              whiteSpace: 'nowrap',
              zIndex: 3,
            }}
          >
            {span.label}
          </div>
        )}
      </>
    )
  }
  if (span.type === 'tween') {
    const selected = selectedTweenSpanId === span.id
    return (
      <div
        onMouseDown={(e) => {
          // Click selects the tween → Inspector shows its ease editor.
          // Stop propagation so the row scrubber doesn't eat the click.
          e.stopPropagation()
          setSelectedTweenSpan(selected ? null : span.id)
        }}
        title="Click to edit ease"
        style={{
          position: 'absolute',
          top: 4, height: ROW_H - 8,
          left: left + 1, width: width - 2,
          background: selected ? 'var(--accent)' : 'var(--accent-dk)',
          border: '1px solid var(--accent)',
          borderRadius: 2,
          cursor: 'pointer',
        }}
      />
    )
  }
  if (span.type === 'audio') {
    return (
      <div
        onMouseDown={onMouseDown}
        title="Audio trigger — fires when playhead crosses"
        style={{
          position: 'absolute',
          top: 4, height: ROW_H - 8,
          left: left + 1, width: FRAME_W - 2,
          background: 'var(--accent-muted)',
          border: '1px solid var(--accent)',
          borderRadius: 2,
          color: 'var(--accent)',
          fontSize: 9,
          fontWeight: 600,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontFamily: 'var(--mono)',
          cursor,
          zIndex: 2,
        }}
      >♪</div>
    )
  }
  if (span.type === 'script') {
    return (
      <div
        onMouseDown={onMouseDown}
        onDoubleClick={(e) => {
          // Double-click opens the script editor, regardless of layer
          // kind. Stop propagation so the row's onMouseDown doesn't
          // swallow the selection or move the playhead.
          e.stopPropagation()
          setSelectedScriptSpan(span.id)
        }}
        title="Double-click to edit script"
        style={{
          position: 'absolute',
          top: 4, height: ROW_H - 8,
          left: left + 1, width: FRAME_W - 2,
          background: 'transparent',
          border: '1px solid var(--accent)',
          borderRadius: 2,
          color: 'var(--accent)',
          fontSize: 9,
          fontWeight: 600,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontFamily: 'var(--mono)',
          cursor,
          zIndex: 2,
        }}
      >a</div>
    )
  }
  return null
}

function Playhead({ x, totalH, accent, dim }: { x: number; totalH: number; accent?: boolean; dim?: boolean }) {
  // Small downward-pointing triangle at the very top, then a 1px line
  // for the remaining height. Keeps the marker visually light so the
  // timeline ruler stays readable.
  const color = dim ? 'var(--text-lo)' : (accent ? 'var(--accent)' : 'var(--text)')
  const opacity = dim ? 0.4 : 1
  const TRI_W = 8
  const TRI_H = 7
  return (
    <>
      <div style={{
        position: 'absolute', left: x - TRI_W / 2, top: 0,
        width: TRI_W, height: TRI_H,
        background: color,
        opacity,
        clipPath: 'polygon(50% 100%, 0 0, 100% 0)',
      }} />
      <div style={{
        position: 'absolute', left: x - 0.5, top: 0, width: 1, height: totalH,
        background: color,
        opacity,
      }} />
    </>
  )
}

function clampFrame(f: number, total: number) {
  return Math.max(1, Math.min(total, f))
}

/** A tween span whose range contains `frame`, or null. */
function coveringTween(layer: Layer, frame: number) {
  return layer.spans.find(s =>
    s.type === 'tween' &&
    frame >= s.start &&
    frame < s.start + s.length
  ) ?? null
}

function hasTweenablePair(layer: Layer, frame: number): boolean {
  const kfs = layer.spans
    .filter((s): s is KeyframeSpan => s.type === 'keyframe')
    .sort((a, b) => a.start - b.start)
  let from: KeyframeSpan | null = null
  let to: KeyframeSpan | null = null
  for (let i = 0; i < kfs.length; i++) {
    if (kfs[i].start <= frame) from = kfs[i]
    else { to = kfs[i]; break }
  }
  if (!from || !to) return false
  // No existing tween on this range
  const overlap = layer.spans.find(s => s.type === 'tween' && s.fromKeyframeId === from!.id)
  return !overlap
}
