import { useRef, useState } from 'react'
import { Eye, EyeOff, Plus, Minus, RotateCw, X } from 'react-feather'
import { useStore, locateNodeAt } from '../engine/document/store'
import type { Effect, Gradient, EaseId, TweenSpan, Anchor, AnchorX, AnchorY } from '../engine/document/types'
import { EASING_IDS } from '../engine/tween/easings'

/**
 * Inspector — Figma-style sectioned properties panel.
 *
 * Dense layout:
 *  - Section titles are bold, 12px. Contain multiple sub-labelled rows.
 *  - Sub-labels are 10px muted, above their row(s).
 *  - Inputs are 22px tall, pill-ish fills, letter-label inside.
 *  - 2–4px gap between rows inside a section.
 *  - 10-12px top padding on section titles.
 *  - No outline dividers — structure is typography + spacing only.
 */

const PX = 12
const ROW = 22

// ─── Top-level ────────────────────────────────────────────────────

export function Inspector() {
  const doc = useStore(s => s.doc)
  const symbolId = useStore(s => s.selectedSymbolId)
  const selectedIds = useStore(s => s.selectedNodeIds)
  const selectedFrame = useStore(s => s.selectedFrame)
  const selectedTweenSpanId = useStore(s => s.selectedTweenSpanId)

  // Resolve at selectedFrame so the Inspector tracks the keyframe the
  // user is authoring — mid-tween selections read from the tween's
  // `from` keyframe (matches where updateXxx actions route writes).
  const found = selectedIds.length === 1
    ? locateNodeAt(doc, symbolId, selectedIds[0], selectedFrame)
    : null
  const multi = selectedIds.length > 1
  // Tween-span selection takes precedence over node selection: it's a
  // modal Inspector surface (ease editor) that clears when the user
  // clicks anywhere else on the timeline or stage.
  const showTween = !!selectedTweenSpanId && !multi

  return (
    <div className="flex-1 flex flex-col overflow-y-auto">
      <Header />

      {showTween && <TweenProps spanId={selectedTweenSpanId!} />}

      {!showTween && multi && <MultiSelectionProps count={selectedIds.length} />}

      {!showTween && !multi && !found && <DocumentProps />}
      {!showTween && !multi && found && found.node.kind === 'shape'    && <ShapeProps    nodeId={found.node.id} />}
      {!showTween && !multi && found && found.node.kind === 'text'     && <TextProps     nodeId={found.node.id} />}
      {!showTween && !multi && found && found.node.kind === 'bitmap'   && <BitmapProps   nodeId={found.node.id} />}
      {!showTween && !multi && found && found.node.kind === 'instance' && <InstanceProps nodeId={found.node.id} />}
    </div>
  )
}

function Header() {
  return (
    <div
      className="flex items-center"
      style={{
        height: 32,
        padding: `0 ${PX}px`,
        // Match the aside's floating-panel surface so the sticky
        // header doesn't read as a separate tier.
        background: 'var(--bg-float)',
        position: 'sticky', top: 0, zIndex: 1,
      }}
    >
      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)' }}>Design</span>
    </div>
  )
}

// ─── Multi-selection (Align + Distribute) ────────────────────────

function MultiSelectionProps({ count }: { count: number }) {
  const align = useStore(s => s.alignSelection)
  type Op =
    | 'left' | 'center-x' | 'right'
    | 'top' | 'middle-y' | 'bottom'
    | 'distribute-x' | 'distribute-y'
  const btn = (op: Op, label: string, title: string, disabled = false) => (
    <button
      key={op}
      className="pill"
      style={{ height: 22, fontSize: 10, padding: '0 8px' }}
      onClick={() => align(op)}
      title={title}
      disabled={disabled}
    >
      {label}
    </button>
  )
  return (
    <>
      <Section title={`${count} selected`}>
        <SubLabel>Align horizontally</SubLabel>
        <InRow>
          <div className="flex flex-wrap" style={{ gap: 4, width: '100%' }}>
            {btn('left',     '◧',  'Align left edges')}
            {btn('center-x', '◼',  'Center horizontally')}
            {btn('right',    '◨',  'Align right edges')}
          </div>
        </InRow>
        <SubLabel>Align vertically</SubLabel>
        <InRow>
          <div className="flex flex-wrap" style={{ gap: 4, width: '100%' }}>
            {btn('top',      '⎺',  'Align top edges')}
            {btn('middle-y', '≡',  'Center vertically')}
            {btn('bottom',   '⎽',  'Align bottom edges')}
          </div>
        </InRow>
        <SubLabel>Distribute spacing</SubLabel>
        <InRow>
          <div className="flex flex-wrap" style={{ gap: 4, width: '100%' }}>
            {btn('distribute-x', '↔ H', 'Distribute horizontal spacing (needs ≥ 3)', count < 3)}
            {btn('distribute-y', '↕ V', 'Distribute vertical spacing (needs ≥ 3)',   count < 3)}
          </div>
        </InRow>
      </Section>
    </>
  )
}

// ─── Document (no selection) ──────────────────────────────────────

function DocumentProps() {
  // When editing a non-root symbol the "Canvas" section targets that
  // symbol's private stage (so button-sized clips can have tiny
  // canvases). On the root symbol it's the doc's stage.
  const doc = useStore(s => s.doc)
  const selectedSymbolId = useStore(s => s.selectedSymbolId)
  const updateStage = useStore(s => s.updateStage)
  const updateSymbolStage = useStore(s => s.updateSymbolStage)
  const setSymbolTotalFrames = useStore(s => s.setSymbolTotalFrames)
  const setExportResponsive  = useStore(s => s.setExportResponsive)
  const exportResponsive     = useStore(s => !!s.doc.settings?.export?.responsive)

  const isRoot = selectedSymbolId === doc.rootSymbolId
  const sym = doc.symbols[selectedSymbolId]
  const stage = isRoot
    ? doc.stage
    : {
        width: sym?.stage?.width ?? doc.stage.width,
        height: sym?.stage?.height ?? doc.stage.height,
        background: sym?.stage?.background ?? doc.stage.background,
        fps: sym?.fps ?? doc.stage.fps,
      }

  const patchStage = (p: { width?: number; height?: number; background?: string; fps?: number }) => {
    if (isRoot) {
      updateStage(p)
    } else {
      // Only width/height/background live on the symbol's stage; fps
      // stays on the symbol itself (separate field).
      if (p.width != null || p.height != null || p.background != null) {
        updateSymbolStage(selectedSymbolId, {
          width: p.width ?? stage.width,
          height: p.height ?? stage.height,
          ...(p.background != null ? { background: p.background } : {}),
        })
      }
      // fps on non-root symbols isn't wired yet — a tiny follow-up.
    }
  }

  return (
    <>
      <Section title={isRoot ? 'Canvas' : `Canvas · ${sym?.name}`}>
        <SubLabel>Dimensions</SubLabel>
        <Pair>
          <Field letter="W" value={stage.width}  onChange={(v) => patchStage({ width:  Math.max(1, Math.round(v)) })} />
          <Field letter="H" value={stage.height} onChange={(v) => patchStage({ height: Math.max(1, Math.round(v)) })} />
        </Pair>
        {isRoot && (
          <>
            <SubLabel>Frame rate</SubLabel>
            <Pair>
              <Field letter="fps" value={stage.fps} onChange={(v) => patchStage({ fps: Math.max(1, Math.round(v)) })} />
              <div />
            </Pair>
          </>
        )}
        <SubLabel>Duration</SubLabel>
        <Pair>
          <Field
            letter="frm"
            value={sym?.totalFrames ?? 1}
            onChange={(v) => setSymbolTotalFrames(selectedSymbolId, Math.max(1, Math.round(v)))}
            title="Total frames in this timeline"
          />
          <div />
        </Pair>
        <SubLabel>Background</SubLabel>
        <InRow>
          <ColorRow
            value={stage.background}
            onChange={(hex) => patchStage({ background: hex })}
          />
        </InRow>
        {isRoot && (
          <>
            <SubLabel>Export</SubLabel>
            <InRow>
              <SegToggle
                value={exportResponsive ? 'responsive' : 'fixed'}
                onChange={(v) => setExportResponsive(v === 'responsive')}
                options={[
                  { v: 'fixed',      label: 'Fixed' },
                  { v: 'responsive', label: 'Responsive' },
                ]}
              />
            </InRow>
          </>
        )}
      </Section>

      <Section title="Presets">
        <InRow>
          <div className="flex flex-wrap gap-1">
            {PRESETS.map(p => (
              <button
                key={p.label}
                className="no-drag"
                onClick={() => patchStage({ width: p.w, height: p.h })}
                title={`${p.w} × ${p.h}`}
                style={{
                  height: 22, padding: '0 8px',
                  borderRadius: 4,
                  background: 'var(--bg-input)',
                  border: '1px solid transparent',
                  color: 'var(--text-mid)',
                  fontSize: 10,
                  cursor: 'pointer',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--bg-hover)'; e.currentTarget.style.color = 'var(--text)' }}
                onMouseLeave={(e) => { e.currentTarget.style.background = 'var(--bg-input)';  e.currentTarget.style.color = 'var(--text-mid)' }}
              >
                {p.label}
              </button>
            ))}
          </div>
        </InRow>
      </Section>
    </>
  )
}

const PRESETS = [
  { label: '720 × 450',  w: 720,  h: 450  },
  { label: 'HD',         w: 1280, h: 720  },
  { label: 'Full HD',    w: 1920, h: 1080 },
  { label: 'Square',     w: 1080, h: 1080 },
  { label: 'Story',      w: 1080, h: 1920 },
  { label: 'Banner',     w: 1200, h: 630  },
]

// ─── Shape ────────────────────────────────────────────────────────

function ShapeProps({ nodeId }: { nodeId: string }) {
  const doc = useStore(s => s.doc)
  const symbolId = useStore(s => s.selectedSymbolId)
  const selectedFrame = useStore(s => s.selectedFrame)
  const updateTransform = useStore(s => s.updateNodeTransform)
  const updateStyle = useStore(s => s.updateShapeStyle)
  const setInstanceName = useStore(s => s.setInstanceName)

  const found = locateNodeAt(doc, symbolId, nodeId, selectedFrame)
  if (!found || found.node.kind !== 'shape') return null
  const node = found.node
  const t = node.transform
  const b = node.bounds

  const W = b.width  * Math.abs(t.scaleX)
  const H = b.height * Math.abs(t.scaleY)
  const rotDeg = Math.round(t.rotation * 180 / Math.PI)

  return (
    <>
      <Section title="Transform">
        <SubLabel>Name</SubLabel>
        <InRow>
          <TextField
            value={node.instanceName ?? ''}
            onChange={(v) => setInstanceName(nodeId, v)}
            placeholder="Instance name (for scripts)"
          />
        </InRow>
        <SubLabel>Position</SubLabel>
        <Pair>
          <Field letter="X" value={t.x} onChange={(v) => updateTransform(nodeId, { x: v })} />
          <Field letter="Y" value={t.y} onChange={(v) => updateTransform(nodeId, { y: v })} />
        </Pair>
        <SubLabel>Size</SubLabel>
        <Pair>
          <Field
            letter="W" value={W}
            onChange={(v) => updateTransform(nodeId, { scaleX: Math.sign(t.scaleX || 1) * Math.max(0.01, v / Math.max(1, b.width)) })}
          />
          <Field
            letter="H" value={H}
            onChange={(v) => updateTransform(nodeId, { scaleY: Math.sign(t.scaleY || 1) * Math.max(0.01, v / Math.max(1, b.height)) })}
          />
        </Pair>
        <SubLabel>Rotation</SubLabel>
        <InRow>
          <div style={{ flex: 1 }}>
            <Field
              icon={<RotateCw size={10} />}
              value={rotDeg}
              suffix="°"
              onChange={(v) => updateTransform(nodeId, { rotation: (v * Math.PI) / 180 })}
            />
          </div>
          <GhostBtn title="Flip horizontal" onClick={() => updateTransform(nodeId, { scaleX: -t.scaleX })}>
            <FlipHIcon />
          </GhostBtn>
          <GhostBtn title="Flip vertical" onClick={() => updateTransform(nodeId, { scaleY: -t.scaleY })}>
            <FlipVIcon />
          </GhostBtn>
        </InRow>
        <SubLabel>Skew</SubLabel>
        <Pair>
          <Field letter="sx" suffix="°" value={Math.round((t.skewX ?? 0) * 180 / Math.PI)}
            onChange={(v) => updateTransform(nodeId, { skewX: (v * Math.PI) / 180 })}
            title="Skew X" />
          <Field letter="sy" suffix="°" value={Math.round((t.skewY ?? 0) * 180 / Math.PI)}
            onChange={(v) => updateTransform(nodeId, { skewY: (v * Math.PI) / 180 })}
            title="Skew Y" />
        </Pair>
        <SubLabel>Anchor</SubLabel>
        <div style={{ padding: `0 ${PX}px` }}>
          <AnchorPicker nodeId={nodeId} anchor={t.anchor} />
        </div>
      </Section>

      <Section title="Appearance">
        <SubLabel>Opacity</SubLabel>
        <Pair>
          <Field
            letter="◐"
            value={Math.round(t.alpha * 100)}
            suffix="%"
            onChange={(v) => updateTransform(nodeId, { alpha: Math.max(0, Math.min(1, v / 100)) })}
            title="Opacity"
          />
          <VisibilityToggle on={t.visible} onToggle={() => updateTransform(nodeId, { visible: !t.visible })} />
        </Pair>

        {node.shapeKind === 'rect' && (
          <>
            <SubLabel>Corner radius</SubLabel>
            <Pair>
              <Field
                letter="⌓"
                value={node.cornerRadius ?? 0}
                onChange={(v) => updateStyle(nodeId, { cornerRadius: Math.max(0, v) })}
                title="Corner radius"
              />
              <div />
            </Pair>
          </>
        )}

        <SubLabel
          trailing={!node.fill && !node.gradientFill && (
            <div className="flex items-center" style={{ gap: 4 }}>
              <GhostBtn title="Add fill" onClick={() => updateStyle(nodeId, { fill: '#2E9BFA' })}>
                <Plus size={10} />
              </GhostBtn>
              <GhostBtn title="Add gradient fill" onClick={() => updateStyle(nodeId, {
                gradientFill: { kind: 'linear', angle: 90, stops: [
                  { offset: 0, color: '#2E9BFA' },
                  { offset: 1, color: '#0e0e0e' },
                ] },
              })}>
                <span style={{ fontSize: 9, fontWeight: 600 }}>G</span>
              </GhostBtn>
            </div>
          )}
        >
          Fill
        </SubLabel>
        {node.fill && !node.gradientFill && (
          <InRow>
            <ColorRow
              value={node.fill}
              onChange={(hex) => updateStyle(nodeId, { fill: hex })}
              onRemove={() => updateStyle(nodeId, { fill: null })}
            />
          </InRow>
        )}
        {node.gradientFill && (
          <GradientEditor
            gradient={node.gradientFill}
            onChange={(g) => updateStyle(nodeId, { gradientFill: g ?? undefined })}
          />
        )}

        <SubLabel
          trailing={!node.stroke && (
            <GhostBtn title="Add stroke" onClick={() => updateStyle(nodeId, { stroke: '#0e0e0e' })}>
              <Plus size={10} />
            </GhostBtn>
          )}
        >
          Stroke
        </SubLabel>
        {node.stroke && (
          <>
            <InRow>
              <ColorRow
                value={node.stroke}
                onChange={(hex) => updateStyle(nodeId, { stroke: hex })}
                onRemove={() => updateStyle(nodeId, { stroke: null })}
              />
            </InRow>
            <SubLabel>Weight</SubLabel>
            <InRow>
              <input
                type="range"
                min={0} max={20} step={0.5}
                value={node.strokeWidth}
                onChange={(e) => updateStyle(nodeId, { strokeWidth: Number(e.target.value) })}
                className="no-drag"
                style={{ flex: 1, accentColor: 'var(--accent)' }}
              />
              <span
                className="mono"
                style={{
                  fontSize: 10, color: 'var(--text-mid)',
                  minWidth: 28, textAlign: 'right', flexShrink: 0,
                }}
              >
                {Number(node.strokeWidth).toFixed(1)}
              </span>
            </InRow>
          </>
        )}
      </Section>

      <EffectsSection nodeId={nodeId} />
    </>
  )
}

// ─── Symbol Instance ──────────────────────────────────────────────

function InstanceProps({ nodeId }: { nodeId: string }) {
  const doc = useStore(s => s.doc)
  const symbolId = useStore(s => s.selectedSymbolId)
  const selectedFrame = useStore(s => s.selectedFrame)
  const updateTransform = useStore(s => s.updateNodeTransform)
  const setInstanceName = useStore(s => s.setInstanceName)
  const enterSymbol = useStore(s => s.enterSymbol)

  const found = locateNodeAt(doc, symbolId, nodeId, selectedFrame)
  if (!found || found.node.kind !== 'instance') return null
  const node = found.node
  const t = node.transform
  const ref = doc.symbols[node.symbolId]
  const b = node.bounds ?? { x: 0, y: 0, width: 0, height: 0 }

  const W = b.width  * Math.abs(t.scaleX)
  const H = b.height * Math.abs(t.scaleY)

  return (
    <>
      <Section title="Symbol">
        <SubLabel>Source</SubLabel>
        <InRow>
          <div
            className="mono"
            title={ref ? `Double-click 'Edit' to enter this symbol's timeline` : 'Missing symbol'}
            style={{
              width: '100%', height: ROW,
              background: 'var(--bg-input)',
              borderRadius: 4,
              padding: '0 8px',
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              fontSize: 11,
              color: ref ? 'var(--text)' : 'var(--error)',
              overflow: 'hidden',
            }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {ref ? ref.name : '(missing)'}
            </span>
            {ref && (
              <button
                className="no-drag"
                onClick={() => enterSymbol(node.symbolId)}
                style={{
                  background: 'none', border: 'none', padding: '0 4px',
                  color: 'var(--accent)', fontSize: 10, cursor: 'pointer',
                  letterSpacing: '0.04em',
                }}
              >
                Edit →
              </button>
            )}
          </div>
        </InRow>
        <SubLabel>Name</SubLabel>
        <InRow>
          <TextField
            value={node.instanceName ?? ''}
            onChange={(v) => setInstanceName(nodeId, v)}
            placeholder="Instance name (for scripts)"
          />
        </InRow>
      </Section>

      <Section title="Transform">
        <SubLabel>Position</SubLabel>
        <Pair>
          <Field letter="X" value={t.x} onChange={(v) => updateTransform(nodeId, { x: v })} />
          <Field letter="Y" value={t.y} onChange={(v) => updateTransform(nodeId, { y: v })} />
        </Pair>
        <SubLabel>Size</SubLabel>
        <Pair>
          <Field letter="W" value={W}
            onChange={(v) => updateTransform(nodeId, { scaleX: (v / (b.width  || 1)) * Math.sign(t.scaleX || 1) })} />
          <Field letter="H" value={H}
            onChange={(v) => updateTransform(nodeId, { scaleY: (v / (b.height || 1)) * Math.sign(t.scaleY || 1) })} />
        </Pair>
        <SubLabel>Rotation</SubLabel>
        <InRow>
          <Field letter="rot" suffix="°" value={Math.round(t.rotation * 180 / Math.PI)}
            onChange={(v) => updateTransform(nodeId, { rotation: (v * Math.PI) / 180 })} />
        </InRow>
        <SubLabel>Skew</SubLabel>
        <Pair>
          <Field letter="sx" suffix="°" value={Math.round((t.skewX ?? 0) * 180 / Math.PI)}
            onChange={(v) => updateTransform(nodeId, { skewX: (v * Math.PI) / 180 })} />
          <Field letter="sy" suffix="°" value={Math.round((t.skewY ?? 0) * 180 / Math.PI)}
            onChange={(v) => updateTransform(nodeId, { skewY: (v * Math.PI) / 180 })} />
        </Pair>
        <SubLabel>Anchor</SubLabel>
        <div style={{ padding: `0 ${PX}px` }}>
          <AnchorPicker nodeId={nodeId} anchor={t.anchor} />
        </div>
      </Section>

      <Section title="Appearance">
        <Pair>
          <Field letter="◐" value={Math.round(t.alpha * 100)} suffix="%"
            onChange={(v) => updateTransform(nodeId, { alpha: Math.max(0, Math.min(1, v / 100)) })} title="Opacity" />
          <VisibilityToggle on={t.visible} onToggle={() => updateTransform(nodeId, { visible: !t.visible })} />
        </Pair>
      </Section>
    </>
  )
}

// ─── Bitmap ───────────────────────────────────────────────────────

function BitmapProps({ nodeId }: { nodeId: string }) {
  const doc = useStore(s => s.doc)
  const symbolId = useStore(s => s.selectedSymbolId)
  const selectedFrame = useStore(s => s.selectedFrame)
  const updateTransform = useStore(s => s.updateNodeTransform)
  const updateBitmap = useStore(s => s.updateBitmapProps)
  const setInstanceName = useStore(s => s.setInstanceName)

  const found = locateNodeAt(doc, symbolId, nodeId, selectedFrame)
  if (!found || found.node.kind !== 'bitmap') return null
  const node = found.node
  const t = node.transform
  const b = node.bounds
  const asset = doc.assets[node.assetId]

  const W = b.width  * Math.abs(t.scaleX)
  const H = b.height * Math.abs(t.scaleY)

  return (
    <>
      <Section title="Image">
        <SubLabel>Name</SubLabel>
        <InRow>
          <TextField
            value={node.instanceName ?? ''}
            onChange={(v) => setInstanceName(nodeId, v)}
            placeholder="Instance name (for scripts)"
          />
        </InRow>
        <SubLabel>Source</SubLabel>
        <InRow>
          <div
            title={asset ? `${asset.name} · ${asset.mimeType}` : 'Missing asset'}
            className="mono"
            style={{
              width: '100%', height: ROW,
              background: 'var(--bg-input)',
              borderRadius: 4,
              padding: '0 8px',
              display: 'flex', alignItems: 'center',
              fontSize: 11, color: asset ? 'var(--text)' : 'var(--error)',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}
          >
            {asset ? asset.name : '(missing)'}
          </div>
        </InRow>
        <InRow>
          <span style={{ fontSize: 10, color: 'var(--text-lo)' }}>
            Double-click the image on stage to crop &amp; mask.
          </span>
        </InRow>
      </Section>

      <Section title="Transform">
        <SubLabel>Position</SubLabel>
        <Pair>
          <Field letter="X" value={t.x} onChange={(v) => updateTransform(nodeId, { x: v })} />
          <Field letter="Y" value={t.y} onChange={(v) => updateTransform(nodeId, { y: v })} />
        </Pair>
        <SubLabel>Size</SubLabel>
        <Pair>
          <Field letter="W" value={W}
            onChange={(v) => updateTransform(nodeId, { scaleX: (v / (b.width || 1)) * Math.sign(t.scaleX || 1) })} />
          <Field letter="H" value={H}
            onChange={(v) => updateTransform(nodeId, { scaleY: (v / (b.height || 1)) * Math.sign(t.scaleY || 1) })} />
        </Pair>
        <SubLabel>Rotation</SubLabel>
        <InRow>
          <Field letter="rot" suffix="°" value={Math.round(t.rotation * 180 / Math.PI)}
            onChange={(v) => updateTransform(nodeId, { rotation: (v * Math.PI) / 180 })} />
        </InRow>
        <SubLabel>Anchor</SubLabel>
        <div style={{ padding: `0 ${PX}px` }}>
          <AnchorPicker nodeId={nodeId} anchor={t.anchor} />
        </div>
      </Section>

      <Section title="Appearance">
        <Pair>
          <Field letter="◐" value={Math.round(t.alpha * 100)} suffix="%"
            onChange={(v) => updateTransform(nodeId, { alpha: Math.max(0, Math.min(1, v / 100)) })} title="Opacity" />
          <VisibilityToggle on={t.visible} onToggle={() => updateTransform(nodeId, { visible: !t.visible })} />
        </Pair>
        <SubLabel>Corner radius</SubLabel>
        <InRow>
          <Field letter="r" value={node.cornerRadius ?? 0}
            onChange={(v) => updateBitmap(nodeId, { cornerRadius: Math.max(0, v) })}
            title="Corner radius (px)" />
        </InRow>
      </Section>

      <EffectsSection nodeId={nodeId} />
    </>
  )
}

// ─── Text ─────────────────────────────────────────────────────────

function TextProps({ nodeId }: { nodeId: string }) {
  const doc = useStore(s => s.doc)
  const symbolId = useStore(s => s.selectedSymbolId)
  const selectedFrame = useStore(s => s.selectedFrame)
  const updateTransform = useStore(s => s.updateNodeTransform)
  const updateText = useStore(s => s.updateTextProps)
  const setInstanceName = useStore(s => s.setInstanceName)

  const found = locateNodeAt(doc, symbolId, nodeId, selectedFrame)
  if (!found || found.node.kind !== 'text') return null
  const node = found.node
  const t = node.transform

  return (
    <>
      <Section title="Text">
        <SubLabel>Name</SubLabel>
        <InRow>
          <TextField
            value={node.instanceName ?? ''}
            onChange={(v) => setInstanceName(nodeId, v)}
            placeholder="Instance name (for scripts)"
          />
        </InRow>
        <SubLabel>Content</SubLabel>
        <InRow>
          <textarea
            value={node.text}
            onChange={e => updateText(nodeId, { text: e.target.value })}
            rows={2}
            className="no-drag"
            style={{
              width: '100%',
              borderRadius: 4,
              background: 'var(--bg-input)',
              border: 'none',
              color: 'var(--text)',
              fontSize: 11,
              padding: '4px 6px',
              resize: 'vertical',
              minHeight: 40,
              fontFamily: 'var(--sans)',
              outline: 'none',
            }}
          />
        </InRow>
        <SubLabel>Font</SubLabel>
        <InRow>
          <TextField
            value={node.fontFamily}
            onChange={(v) => updateText(nodeId, { fontFamily: v })}
            placeholder="Font family"
          />
        </InRow>
        <Pair>
          <Field letter="Aa" value={node.fontSize} onChange={(v) => updateText(nodeId, { fontSize: Math.max(1, v) })} title="Font size" />
          <Field letter="Wt" value={node.fontWeight ?? 400}
            onChange={(v) => updateText(nodeId, { fontWeight: clampWeight(v) })}
            title="Font weight (100-900)" />
        </Pair>
        <SubLabel>Style</SubLabel>
        <InRow>
          <SegToggle
            value={node.fontStyle ?? 'normal'}
            options={[{ v: 'normal', label: 'Regular' }, { v: 'italic', label: 'Italic' }]}
            onChange={(v) => updateText(nodeId, { fontStyle: v as 'normal' | 'italic' })}
          />
        </InRow>
        <SubLabel>Case</SubLabel>
        <InRow>
          <SegToggle
            value={node.textTransform ?? 'none'}
            options={[
              { v: 'none',      label: 'Aa' },
              { v: 'uppercase', label: 'AA' },
              { v: 'lowercase', label: 'aa' },
            ]}
            onChange={(v) => updateText(nodeId, { textTransform: v as 'none' | 'uppercase' | 'lowercase' })}
          />
        </InRow>
        <SubLabel>Align</SubLabel>
        <InRow>
          <SegToggle
            value={node.textAlign ?? 'left'}
            options={[
              { v: 'left',   label: '◧' },
              { v: 'center', label: '≡' },
              { v: 'right',  label: '◨' },
            ]}
            onChange={(v) => updateText(nodeId, { textAlign: v as 'left' | 'center' | 'right' })}
          />
        </InRow>
        <SubLabel>Spacing</SubLabel>
        <Pair>
          <Field letter="LH" value={Number((node.lineHeight ?? 1.2).toFixed(2))}
            onChange={(v) => updateText(nodeId, { lineHeight: Math.max(0.6, v) })}
            title="Line height (multiplier)" />
          <Field letter="LS" value={node.letterSpacing ?? 0}
            onChange={(v) => updateText(nodeId, { letterSpacing: v })}
            title="Letter spacing (px)" />
        </Pair>
        <SubLabel>Rotation</SubLabel>
        <InRow>
          <Field letter="rot" suffix="°" value={Math.round(t.rotation * 180 / Math.PI)}
            onChange={(v) => updateTransform(nodeId, { rotation: (v * Math.PI) / 180 })} />
        </InRow>
        <SubLabel>Anchor</SubLabel>
        <div style={{ padding: `0 ${PX}px` }}>
          <AnchorPicker nodeId={nodeId} anchor={t.anchor} />
        </div>
      </Section>

      <Section title="Variable Axes">
        <VariationAxes
          value={node.fontVariationSettings}
          onChange={(settings) => updateText(nodeId, { fontVariationSettings: settings })}
        />
      </Section>

      <Section title="Transform">
        <SubLabel>Position</SubLabel>
        <Pair>
          <Field letter="X" value={t.x} onChange={(v) => updateTransform(nodeId, { x: v })} />
          <Field letter="Y" value={t.y} onChange={(v) => updateTransform(nodeId, { y: v })} />
        </Pair>
      </Section>

      <Section title="Appearance">
        <Pair>
          <Field letter="◐" value={Math.round(t.alpha * 100)} suffix="%"
            onChange={(v) => updateTransform(nodeId, { alpha: Math.max(0, Math.min(1, v / 100)) })} title="Opacity" />
          <VisibilityToggle on={t.visible} onToggle={() => updateTransform(nodeId, { visible: !t.visible })} />
        </Pair>
      </Section>

      <Section title="Fill">
        <InRow>
          <ColorRow value={node.fill} onChange={(hex) => updateText(nodeId, { fill: hex })} />
        </InRow>
      </Section>

      <EffectsSection nodeId={nodeId} />
    </>
  )
}

// ─── Tween / Ease editor ──────────────────────────────────────────
//
// Surfaced in the Inspector when a TweenSpan is selected in the
// Timeline (via store.setSelectedTweenSpan). Lets the user:
//   • pick a named preset from EASING_IDS, OR
//   • switch to a custom cubic-bezier editor with draggable control
//     points — same shape CSS uses (four numbers in a unit square,
//     with y allowed to overshoot for bounces).
//
// Serialized as either the preset id (e.g. 'easeInOutCubic') or
// 'bezier(x1,y1,x2,y2)' — engine already handles both forms.

function parseBezierId(id: string): [number, number, number, number] | null {
  const m = /^bezier\(\s*([^,]+)\s*,\s*([^,]+)\s*,\s*([^,]+)\s*,\s*([^)]+)\s*\)$/.exec(id)
  if (!m) return null
  const n = m.slice(1, 5).map(Number)
  if (n.some(x => !Number.isFinite(x))) return null
  return [n[0], n[1], n[2], n[3]]
}
function formatBezier(cp1: [number, number], cp2: [number, number]): EaseId {
  const f = (n: number) => Math.round(n * 1000) / 1000
  return `bezier(${f(cp1[0])},${f(cp1[1])},${f(cp2[0])},${f(cp2[1])})` as EaseId
}

function TweenProps({ spanId }: { spanId: string }) {
  const doc = useStore(s => s.doc)
  const symbolId = useStore(s => s.selectedSymbolId)
  const setTweenEase = useStore(s => s.setTweenEase)
  const setSelectedTweenSpan = useStore(s => s.setSelectedTweenSpan)

  // Find the tween span in the currently-selected symbol.
  let tween: TweenSpan | null = null
  const sym = doc.symbols[symbolId]
  if (sym) {
    for (const layer of sym.layers) {
      const sp = layer.spans.find(s => s.id === spanId && s.type === 'tween') as TweenSpan | undefined
      if (sp) { tween = sp; break }
    }
  }
  if (!tween) {
    // Span was deleted (undo, keyframe removal). Gracefully clear.
    return (
      <Section title="Tween" trailing={<GhostBtn title="Close tween editor" onClick={() => setSelectedTweenSpan(null)}>×</GhostBtn>}>
        <div style={{ padding: `4px ${PX}px`, fontSize: 11, color: 'var(--muted)' }}>
          Tween no longer exists.
        </div>
      </Section>
    )
  }

  const bz = parseBezierId(String(tween.ease))
  const mode: 'preset' | 'bezier' = bz ? 'bezier' : 'preset'
  const cp1: [number, number] = bz ? [bz[0], bz[1]] : [0.25, 0.1]
  const cp2: [number, number] = bz ? [bz[2], bz[3]] : [0.25, 1.0]

  return (
    <Section
      title="Tween"
      trailing={<GhostBtn title="Close tween editor" onClick={() => setSelectedTweenSpan(null)}>×</GhostBtn>}
    >
      <div style={{ padding: `0 ${PX}px`, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <SubLabel>Ease</SubLabel>
        <SegToggle
          value={mode}
          onChange={(m) => {
            if (m === 'preset') setTweenEase(spanId, 'easeInOutCubic')
            else                setTweenEase(spanId, formatBezier(cp1, cp2))
          }}
          options={[
            { v: 'preset', label: 'Preset' },
            { v: 'bezier', label: 'Custom' },
          ]}
        />
        {mode === 'preset' && (
          <select
            className="pill"
            style={{ height: ROW, fontSize: 11, fontFamily: 'var(--mono), monospace' }}
            value={tween.ease}
            onChange={(e) => setTweenEase(spanId, e.target.value as EaseId)}
          >
            {EASING_IDS.map(id => (
              <option key={id} value={id}>{id}</option>
            ))}
          </select>
        )}
        {mode === 'bezier' && (
          <BezierEasingEditor
            cp1={cp1}
            cp2={cp2}
            onChange={(a, b) => setTweenEase(spanId, formatBezier(a, b))}
          />
        )}
      </div>
    </Section>
  )
}

/**
 * Small draggable bezier curve editor — mirrors how CSS / Figma
 * display cubic-bezier(...) curves. A 1×1 unit square with the curve
 * drawn left-to-right; two draggable control points (cp1 red/tinted,
 * cp2 accent) with tangent lines back to the anchors.
 *
 * Handles overshoots: y is allowed to go outside [0, 1] (bounces /
 * anticipation ease). The editor size is fixed so the math is stable;
 * drag deltas are converted to unit space.
 */
function BezierEasingEditor({
  cp1, cp2, onChange,
}: {
  cp1: [number, number]
  cp2: [number, number]
  onChange: (cp1: [number, number], cp2: [number, number]) => void
}) {
  const BOX = 176
  const PAD = 14   // leave room for overshoot + handle bubble
  const W = BOX
  const H = BOX
  const svgRef = useRef<SVGSVGElement | null>(null)

  const toPx = (ux: number, uy: number): [number, number] => [
    PAD + ux * (W - 2 * PAD),
    PAD + (1 - uy) * (H - 2 * PAD), // flip Y: uy=1 → top
  ]
  const toUnit = (px: number, py: number): [number, number] => [
    (px - PAD) / (W - 2 * PAD),
    1 - (py - PAD) / (H - 2 * PAD),
  ]

  const [p0x, p0y] = toPx(0, 0)
  const [p3x, p3y] = toPx(1, 1)
  const [c1x, c1y] = toPx(cp1[0], cp1[1])
  const [c2x, c2y] = toPx(cp2[0], cp2[1])

  const startDrag = (which: 1 | 2) => (ev: React.MouseEvent) => {
    ev.preventDefault()
    const svg = svgRef.current
    if (!svg) return
    const move = (e: MouseEvent) => {
      const r = svg.getBoundingClientRect()
      const px = e.clientX - r.left
      const py = e.clientY - r.top
      let [ux, uy] = toUnit(px, py)
      // Lock X into [0, 1] — CSS spec; only Y is allowed to overshoot.
      ux = Math.max(0, Math.min(1, ux))
      // Gentle clamp on Y overshoot to keep the editor usable.
      uy = Math.max(-0.5, Math.min(1.5, uy))
      if (which === 1) onChange([ux, uy], cp2)
      else             onChange(cp1, [ux, uy])
    }
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  // Sampled polyline for the curve preview (40 segments is plenty).
  const samples: string[] = []
  for (let i = 0; i <= 40; i++) {
    const t = i / 40
    // Cubic-bezier evaluation in unit space, then project.
    const bx = 3 * (1 - t) * (1 - t) * t * cp1[0] + 3 * (1 - t) * t * t * cp2[0] + t * t * t
    const by = 3 * (1 - t) * (1 - t) * t * cp1[1] + 3 * (1 - t) * t * t * cp2[1] + t * t * t
    const [x, y] = toPx(bx, by)
    samples.push(`${x},${y}`)
  }

  return (
    <div style={{ paddingTop: 4 }}>
      <svg
        ref={svgRef}
        width={W} height={H}
        style={{
          background: 'var(--bg-panel-alt)',
          border: '1px solid var(--border)',
          borderRadius: 4,
          display: 'block',
        }}
      >
        {/* Unit-square guides */}
        {[0, 0.25, 0.5, 0.75, 1].map(g => {
          const [gx] = toPx(g, 0)
          const [, gy] = toPx(0, g)
          return (
            <g key={g}>
              <line x1={gx} y1={PAD} x2={gx} y2={H - PAD}
                stroke="var(--border)" strokeWidth={0.5} opacity={g === 0 || g === 1 ? 0.8 : 0.3} />
              <line x1={PAD} y1={gy} x2={W - PAD} y2={gy}
                stroke="var(--border)" strokeWidth={0.5} opacity={g === 0 || g === 1 ? 0.8 : 0.3} />
            </g>
          )
        })}
        {/* Tangent lines */}
        <line x1={p0x} y1={p0y} x2={c1x} y2={c1y}
          stroke="var(--accent)" strokeWidth={1} opacity={0.6} />
        <line x1={p3x} y1={p3y} x2={c2x} y2={c2y}
          stroke="var(--accent)" strokeWidth={1} opacity={0.6} />
        {/* The curve itself */}
        <polyline
          points={samples.join(' ')}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={1.5}
        />
        {/* Anchors (fixed 0,0 and 1,1) */}
        <circle cx={p0x} cy={p0y} r={3} fill="var(--muted)" />
        <circle cx={p3x} cy={p3y} r={3} fill="var(--muted)" />
        {/* Draggable control points */}
        <circle
          cx={c1x} cy={c1y} r={6}
          fill="var(--bg)"
          stroke="var(--accent)"
          strokeWidth={1.5}
          style={{ cursor: 'grab' }}
          onMouseDown={startDrag(1)}
        />
        <circle
          cx={c2x} cy={c2y} r={6}
          fill="var(--accent)"
          stroke="var(--bg)"
          strokeWidth={1.5}
          style={{ cursor: 'grab' }}
          onMouseDown={startDrag(2)}
        />
      </svg>
      <div style={{ display: 'flex', gap: 4, paddingTop: 6, fontSize: 10, color: 'var(--muted)', fontFamily: 'var(--mono), monospace' }}>
        cp1 ({cp1[0].toFixed(2)}, {cp1[1].toFixed(2)}) · cp2 ({cp2[0].toFixed(2)}, {cp2[1].toFixed(2)})
      </div>
    </div>
  )
}

// ─── Anchor picker ────────────────────────────────────────────────
//
// 3×3 grid of dots that sets a node's responsive anchor. Clicking a
// dot assigns { x, y } so the node stays pinned to that stage edge
// (or centre) when the stage resizes — both at authoring time and in
// responsive exports. An "unset" button in the corner clears it;
// unset means the node stays at absolute coords (same as 'left',
// 'top' for a same-sized stage, but won't follow resize moves).

function AnchorPicker({ nodeId, anchor }: { nodeId: string; anchor?: Anchor }) {
  const setNodeAnchor = useStore(s => s.setNodeAnchor)
  const xs: AnchorX[] = ['left', 'center', 'right']
  const ys: AnchorY[] = ['top',  'center', 'bottom']
  const CELL = 18
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(3, ${CELL}px)`,
          gridTemplateRows:    `repeat(3, ${CELL}px)`,
          gap: 2,
          padding: 3,
          background: 'var(--bg-input)',
          borderRadius: 4,
        }}
      >
        {ys.map(y => xs.map(x => {
          const active = !!anchor && anchor.x === x && anchor.y === y
          return (
            <button
              key={`${x}-${y}`}
              onClick={() => setNodeAnchor(nodeId, { x, y })}
              title={`Anchor ${y} ${x}`}
              className="no-drag"
              style={{
                width: CELL, height: CELL,
                padding: 0,
                borderRadius: 3,
                border: 'none',
                background: active ? 'var(--accent)' : 'transparent',
                cursor: 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}
              onMouseEnter={(e) => {
                if (!active) e.currentTarget.style.background = 'color-mix(in srgb, var(--accent) 20%, transparent)'
              }}
              onMouseLeave={(e) => {
                if (!active) e.currentTarget.style.background = 'transparent'
              }}
            >
              <span
                style={{
                  width: 5, height: 5,
                  borderRadius: '50%',
                  background: active ? 'var(--bg)' : 'var(--text-lo)',
                }}
              />
            </button>
          )
        }))}
      </div>
      <GhostBtn
        title="Clear anchor (free-floating)"
        onClick={() => setNodeAnchor(nodeId, null)}
      >
        ×
      </GhostBtn>
    </div>
  )
}

// ─── Layout primitives ────────────────────────────────────────────

function Section({
  title, trailing, children,
}: {
  title: string
  trailing?: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <div style={{ paddingBottom: 8 }}>
      <div
        className="flex items-center justify-between"
        style={{ padding: `10px ${PX}px 4px`, minHeight: 24 }}
      >
        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)' }}>
          {title}
        </span>
        {trailing}
      </div>
      {children}
    </div>
  )
}

/** Small grey label above a row (e.g. "Position", "Size", "Dimensions").
   Optional trailing slot for actions like a + button. */
function SubLabel({
  children, trailing,
}: {
  children: React.ReactNode
  trailing?: React.ReactNode
}) {
  if (!trailing) {
    return (
      <div
        style={{
          padding: `4px ${PX}px 2px`,
          fontSize: 10,
          color: 'var(--text-lo)',
          fontWeight: 400,
        }}
      >
        {children}
      </div>
    )
  }
  return (
    <div
      className="flex items-center justify-between"
      style={{
        padding: `4px ${PX}px 2px`,
        fontSize: 12,
        color: 'var(--text-lo)',
        fontWeight: 400,
        minHeight: 18,
      }}
    >
      <span>{children}</span>
      {trailing}
    </div>
  )
}

/** Two equal-width fields in a row. */
function Pair({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="grid grid-cols-2 gap-1"
      style={{ padding: `0 ${PX}px 2px` }}
    >
      {children}
    </div>
  )
}

/** Single-row container, used for color rows / sliders / wide inputs. */
function InRow({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="flex items-center gap-1"
      style={{ padding: `0 ${PX}px 2px` }}
    >
      {children}
    </div>
  )
}

// ─── Input primitives ─────────────────────────────────────────────

function Field({
  letter, icon, value, suffix, onChange, title,
}: {
  letter?: string
  icon?: React.ReactNode
  value: number
  suffix?: string
  onChange: (v: number) => void
  title?: string
}) {
  const display = Number.isFinite(value) ? Number(Number(value).toFixed(2)) : 0
  return (
    <label
      title={title}
      className="flex items-center"
      style={{
        height: ROW,
        background: 'var(--bg-input)',
        borderRadius: 4,
        paddingLeft: 6,
        paddingRight: 4,
        minWidth: 0,
      }}
    >
      {(letter || icon) && (
        <span
          style={{
            fontSize: 10, color: 'var(--text-lo)',
            minWidth: 14, textAlign: 'left',
            marginRight: 4,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          {icon ?? letter}
        </span>
      )}
      <input
        type="number"
        value={display}
        onChange={(e) => onChange(Number(e.target.value))}
        className="no-drag mono"
        style={{
          fontSize: 11,
          color: 'var(--text)',
          width: '100%', minWidth: 0,
          background: 'transparent',
          border: 'none',
          outline: 'none',
          padding: 0,
        }}
      />
      {suffix && (
        <span style={{ fontSize: 10, color: 'var(--text-lo)', marginLeft: 2 }}>
          {suffix}
        </span>
      )}
    </label>
  )
}

function TextField({
  value, onChange, placeholder,
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
}) {
  return (
    <input
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className="no-drag"
      style={{
        width: '100%',
        height: ROW,
        background: 'var(--bg-input)',
        borderRadius: 4,
        border: 'none',
        color: 'var(--text)',
        fontSize: 11,
        padding: '0 8px',
        outline: 'none',
      }}
    />
  )
}

/**
 * Segmented toggle — 2..n equal-width pills with the active one filled.
 * Used for style/case/align in the text Inspector.
 */
function SegToggle<V extends string>({
  value, options, onChange,
}: {
  value: V
  options: Array<{ v: V; label: string }>
  onChange: (v: V) => void
}) {
  return (
    <div
      className="no-drag"
      style={{
        display: 'flex',
        width: '100%',
        height: ROW,
        borderRadius: 4,
        background: 'var(--bg-input)',
        overflow: 'hidden',
      }}
    >
      {options.map((o, i) => {
        const on = value === o.v
        return (
          <button
            key={o.v}
            onClick={() => onChange(o.v)}
            style={{
              flex: 1,
              border: 'none',
              background: on ? 'var(--accent-muted)' : 'transparent',
              color: on ? 'var(--accent)' : 'var(--text-mid)',
              fontSize: 11,
              fontFamily: 'var(--sans)',
              fontWeight: on ? 600 : 400,
              cursor: 'pointer',
              borderLeft: i === 0 ? 'none' : '1px solid var(--bg-panel)',
            }}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

/** Clamp font-weight into the CSS-legal 1..1000 range, snapped to sane steps. */
function clampWeight(v: number): number {
  if (!Number.isFinite(v)) return 400
  return Math.max(1, Math.min(1000, Math.round(v)))
}

// ─── Gradient editor ──────────────────────────────────────────────

function GradientEditor({
  gradient, onChange,
}: {
  gradient: Gradient
  onChange: (next: Gradient | null) => void
}) {
  const setStop = (i: number, patch: Partial<{ offset: number; color: string }>) => {
    const stops = gradient.stops.slice()
    stops[i] = { ...stops[i], ...patch }
    onChange({ ...gradient, stops } as Gradient)
  }
  const addStop = () => {
    const stops = [...gradient.stops, { offset: 1, color: '#ffffff' }]
    onChange({ ...gradient, stops } as Gradient)
  }
  const removeStop = (i: number) => {
    if (gradient.stops.length <= 2) return   // need ≥2 stops
    const stops = gradient.stops.slice()
    stops.splice(i, 1)
    onChange({ ...gradient, stops } as Gradient)
  }
  const setKind = (kind: Gradient['kind']) => {
    if (kind === gradient.kind) return
    if (kind === 'linear') {
      onChange({ kind: 'linear', angle: 90, stops: gradient.stops })
    } else {
      onChange({ kind: 'radial', cx: 0.5, cy: 0.5, r: 0.5, stops: gradient.stops })
    }
  }

  const preview = gradient.kind === 'linear'
    ? `linear-gradient(${gradient.angle}deg, ${gradient.stops.map(s => `${s.color} ${Math.round(s.offset * 100)}%`).join(', ')})`
    : `radial-gradient(circle at ${Math.round(gradient.cx * 100)}% ${Math.round(gradient.cy * 100)}%, ${gradient.stops.map(s => `${s.color} ${Math.round(s.offset * 100)}%`).join(', ')})`

  return (
    <>
      <InRow>
        <div
          className="no-drag"
          style={{
            width: '100%', height: 24, borderRadius: 4,
            background: preview,
            border: '1px solid var(--border)',
          }}
        />
      </InRow>
      <SubLabel>Type</SubLabel>
      <InRow>
        <SegToggle
          value={gradient.kind}
          options={[{ v: 'linear', label: 'Linear' }, { v: 'radial', label: 'Radial' }]}
          onChange={setKind}
        />
      </InRow>
      {gradient.kind === 'linear' && (
        <>
          <SubLabel>Angle</SubLabel>
          <InRow>
            <Field letter="°" value={Math.round(gradient.angle)} suffix="°"
              onChange={(v) => onChange({ ...gradient, angle: v })}
              title="Gradient angle" />
          </InRow>
        </>
      )}
      {gradient.kind === 'radial' && (
        <>
          <SubLabel>Center</SubLabel>
          <Pair>
            <Field letter="cx" value={Number(gradient.cx.toFixed(2))}
              onChange={(v) => onChange({ ...gradient, cx: Math.max(0, Math.min(1, v)) })} />
            <Field letter="cy" value={Number(gradient.cy.toFixed(2))}
              onChange={(v) => onChange({ ...gradient, cy: Math.max(0, Math.min(1, v)) })} />
          </Pair>
          <SubLabel>Radius</SubLabel>
          <InRow>
            <Field letter="r" value={Number(gradient.r.toFixed(2))}
              onChange={(v) => onChange({ ...gradient, r: Math.max(0, v) })} />
          </InRow>
        </>
      )}
      <SubLabel>Stops</SubLabel>
      {gradient.stops.map((s, i) => (
        <InRow key={i}>
          <div className="flex items-center" style={{ gap: 4, width: '100%' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <ColorRow value={s.color} onChange={(hex) => setStop(i, { color: hex ?? '#000000' })} />
            </div>
            <div style={{ width: 48, flexShrink: 0 }}>
              <Field letter="%" value={Math.round(s.offset * 100)}
                onChange={(v) => setStop(i, { offset: Math.max(0, Math.min(1, v / 100)) })} />
            </div>
            <button
              className="tool-btn"
              style={{ width: 22, height: 22 }}
              disabled={gradient.stops.length <= 2}
              title="Remove stop"
              onClick={() => removeStop(i)}
            >
              <X size={10} />
            </button>
          </div>
        </InRow>
      ))}
      <InRow>
        <div className="flex" style={{ gap: 4, width: '100%' }}>
          <button className="pill" style={{ height: 22, fontSize: 10, padding: '0 8px', flex: 1 }} onClick={addStop}>+ Stop</button>
          <button className="pill" style={{ height: 22, fontSize: 10, padding: '0 8px' }} onClick={() => onChange(null)}>Remove</button>
        </div>
      </InRow>
    </>
  )
}

// ─── Effects (drop shadow / blur / glow) ──────────────────────────

function defaultForKind(kind: Effect['kind']): Effect {
  switch (kind) {
    case 'shadow':      return { kind: 'shadow',      color: '#000000', offsetX: 4, offsetY: 4, blur: 8, alpha: 0.35 }
    case 'blur':        return { kind: 'blur',        strength: 8, quality: 4 }
    case 'glow':        return { kind: 'glow',        color: '#ffffff', strength: 8, alpha: 0.6 }
    case 'innerShadow': return { kind: 'innerShadow', color: '#000000', offsetX: 0, offsetY: 0, blur: 8, alpha: 0.5 }
  }
}
function labelForKind(kind: Effect['kind']): string {
  return kind === 'innerShadow' ? 'Inner Shadow' : kind.charAt(0).toUpperCase() + kind.slice(1)
}

function EffectsSection({ nodeId }: { nodeId: string }) {
  const doc = useStore(s => s.doc)
  const symbolId = useStore(s => s.selectedSymbolId)
  const selectedFrame = useStore(s => s.selectedFrame)
  const setNodeEffects = useStore(s => s.setNodeEffects)

  const found = locateNodeAt(doc, symbolId, nodeId, selectedFrame)
  if (!found) return null
  // Type narrowing: only shape/text/bitmap carry effects.
  const node = found.node
  if (node.kind !== 'shape' && node.kind !== 'text' && node.kind !== 'bitmap') return null
  const effects = node.effects ?? []

  const addEffect = (kind: Effect['kind']) => {
    setNodeEffects(nodeId, [...effects, defaultForKind(kind)])
  }
  const removeEffect = (index: number) => {
    const next = effects.slice()
    next.splice(index, 1)
    setNodeEffects(nodeId, next)
  }
  const updateEffect = (index: number, patch: Partial<Effect>) => {
    const next = effects.slice()
    next[index] = { ...next[index], ...patch } as Effect
    setNodeEffects(nodeId, next)
  }

  return (
    <Section title="Effects">
      {effects.length === 0 && (
        <InRow>
          <span style={{ fontSize: 10, color: 'var(--text-lo)' }}>
            No effects. Add one below.
          </span>
        </InRow>
      )}
      {effects.map((fx, i) => (
        <div
          key={i}
          style={{
            marginBottom: 6, padding: '6px 8px',
            background: 'var(--bg-panel-alt)',
            borderRadius: 4,
          }}
        >
          <div className="flex items-center justify-between" style={{ marginBottom: 4 }}>
            <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-mid)', letterSpacing: '0.04em' }}>
              {labelForKind(fx.kind)}
            </span>
            <button
              className="tool-btn"
              style={{ width: 20, height: 20 }}
              onClick={() => removeEffect(i)}
              title="Remove effect"
            >
              <X size={10} />
            </button>
          </div>
          <EffectFields effect={fx} onChange={(p) => updateEffect(i, p)} />
        </div>
      ))}
      <SubLabel>Add effect</SubLabel>
      <InRow>
        <div className="flex flex-wrap" style={{ gap: 4, width: '100%' }}>
          {(['shadow','blur','glow','innerShadow'] as const).map(k => (
            <button
              key={k}
              className="pill"
              style={{ height: 22, fontSize: 10, padding: '0 8px' }}
              onClick={() => addEffect(k)}
            >
              + {labelForKind(k)}
            </button>
          ))}
        </div>
      </InRow>
    </Section>
  )
}

function EffectFields({ effect, onChange }: { effect: Effect; onChange: (patch: Partial<Effect>) => void }) {
  if (effect.kind === 'blur') {
    return (
      <>
        <SubLabel>Strength</SubLabel>
        <InRow>
          <Field letter="σ" value={effect.strength}
            onChange={(v) => onChange({ strength: Math.max(0, v) } as Partial<Effect>)}
            title="Blur radius (px)" />
        </InRow>
      </>
    )
  }
  if (effect.kind === 'shadow' || effect.kind === 'innerShadow') {
    return (
      <>
        <Pair>
          <Field letter="X" value={effect.offsetX} onChange={(v) => onChange({ offsetX: v } as Partial<Effect>)} />
          <Field letter="Y" value={effect.offsetY} onChange={(v) => onChange({ offsetY: v } as Partial<Effect>)} />
        </Pair>
        <Pair>
          <Field letter="σ" value={effect.blur} onChange={(v) => onChange({ blur: Math.max(0, v) } as Partial<Effect>)} title="Blur" />
          <Field letter="α" value={Math.round(effect.alpha * 100)} suffix="%"
            onChange={(v) => onChange({ alpha: Math.max(0, Math.min(1, v / 100)) } as Partial<Effect>)}
            title="Opacity" />
        </Pair>
        <SubLabel>Color</SubLabel>
        <InRow>
          <ColorRow
            value={effect.color}
            onChange={(hex) => onChange({ color: hex ?? '#000000' } as Partial<Effect>)}
          />
        </InRow>
      </>
    )
  }
  if (effect.kind === 'glow') {
    return (
      <>
        <Pair>
          <Field letter="d" value={effect.strength} onChange={(v) => onChange({ strength: Math.max(0, v) } as Partial<Effect>)} title="Distance" />
          <Field letter="α" value={Math.round(effect.alpha * 100)} suffix="%"
            onChange={(v) => onChange({ alpha: Math.max(0, Math.min(1, v / 100)) } as Partial<Effect>)} title="Intensity" />
        </Pair>
        <SubLabel>Color</SubLabel>
        <InRow>
          <ColorRow
            value={effect.color}
            onChange={(hex) => onChange({ color: hex ?? '#ffffff' } as Partial<Effect>)}
          />
        </InRow>
      </>
    )
  }
  return null
}

// ─── Variable-font axes editor ────────────────────────────────────
//
// Variable fonts expose named 4-character axis tags (e.g. wght, wdth,
// slnt, opsz). This editor lets the user add any axis by tag and give
// it a numeric value. Presets for the four common ones; the "+ axis"
// row takes a custom 4-letter tag so uncommon axes (GRAD, MONO, CASL…)
// are supported without hard-coding them.

const PRESET_AXES: Array<{ tag: string; label: string; min: number; max: number; default: number }> = [
  { tag: 'wght', label: 'Weight',  min: 1,    max: 1000, default: 400 },
  { tag: 'wdth', label: 'Width',   min: 25,   max: 200,  default: 100 },
  { tag: 'slnt', label: 'Slant',   min: -20,  max: 20,   default: 0   },
  { tag: 'opsz', label: 'Opt. size', min: 6,  max: 144,  default: 14  },
]

function VariationAxes({
  value, onChange,
}: {
  value: Record<string, number> | undefined
  onChange: (next: Record<string, number> | undefined) => void
}) {
  const current = value ?? {}
  const [customTag, setCustomTag] = useState('')

  const setAxis = (tag: string, v: number) => {
    const next = { ...current, [tag]: v }
    onChange(next)
  }
  const removeAxis = (tag: string) => {
    const next = { ...current }
    delete next[tag]
    onChange(Object.keys(next).length === 0 ? undefined : next)
  }
  const addPreset = (tag: string, defaultValue: number) => {
    if (tag in current) return
    setAxis(tag, defaultValue)
  }
  const addCustom = () => {
    const tag = customTag.trim().toLowerCase()
    if (tag.length !== 4 || !/^[a-z0-9]{4}$/i.test(tag)) return
    if (tag in current) { setCustomTag(''); return }
    setAxis(tag, 0)
    setCustomTag('')
  }

  // Axes currently active — rendered as editable rows
  const activeTags = Object.keys(current)
  // Presets NOT yet active — rendered as add-buttons
  const availablePresets = PRESET_AXES.filter(p => !(p.tag in current))

  return (
    <>
      {activeTags.length === 0 && (
        <InRow>
          <span style={{ fontSize: 10, color: 'var(--text-lo)' }}>
            No axes set. Works only with variable fonts.
          </span>
        </InRow>
      )}
      {activeTags.map(tag => {
        const preset = PRESET_AXES.find(p => p.tag === tag)
        const label = preset ? preset.label : tag
        return (
          <InRow key={tag}>
            <div className="flex items-center" style={{ gap: 4, width: '100%' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Field
                  letter={label.slice(0, 4)}
                  value={current[tag]}
                  onChange={(v) => setAxis(tag, v)}
                  title={`${label} (${tag})`}
                />
              </div>
              <button
                className="tool-btn"
                style={{ width: 22, height: 22 }}
                title={`Remove ${tag}`}
                onClick={() => removeAxis(tag)}
              >
                <X size={10} />
              </button>
            </div>
          </InRow>
        )
      })}

      {availablePresets.length > 0 && (
        <>
          <SubLabel>Add axis</SubLabel>
          <InRow>
            <div className="flex flex-wrap" style={{ gap: 4, width: '100%' }}>
              {availablePresets.map(p => (
                <button
                  key={p.tag}
                  className="pill"
                  style={{ height: 22, fontSize: 10, padding: '0 8px' }}
                  onClick={() => addPreset(p.tag, p.default)}
                  title={`${p.label} — ${p.min}..${p.max}`}
                >
                  + {p.tag}
                </button>
              ))}
            </div>
          </InRow>
        </>
      )}

      <SubLabel>Custom axis</SubLabel>
      <InRow>
        <div className="flex items-center" style={{ gap: 4, width: '100%' }}>
          <input
            className="no-drag mono"
            value={customTag}
            onChange={(e) => setCustomTag(e.target.value.slice(0, 4))}
            onKeyDown={(e) => { if (e.key === 'Enter') addCustom() }}
            placeholder="wght"
            maxLength={4}
            style={{
              flex: 1, minWidth: 0,
              height: ROW,
              background: 'var(--bg-input)',
              border: 'none', borderRadius: 4,
              outline: 'none',
              color: 'var(--text)', fontSize: 11,
              padding: '0 8px',
              textTransform: 'lowercase',
            }}
          />
          <button
            className="tool-btn"
            style={{ width: 22, height: 22 }}
            title="Add custom axis"
            onClick={addCustom}
            disabled={customTag.trim().length !== 4}
          >
            <Plus size={12} />
          </button>
        </div>
      </InRow>
    </>
  )
}

function VisibilityToggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      className="flex items-center justify-center"
      style={{
        height: ROW,
        background: 'var(--bg-input)',
        border: 'none',
        borderRadius: 4,
        cursor: 'pointer',
        color: on ? 'var(--text)' : 'var(--text-lo)',
      }}
      title={on ? 'Visible' : 'Hidden'}
    >
      {on ? <Eye size={11} /> : <EyeOff size={11} />}
    </button>
  )
}

// ─── ColorRow — compact inline paint row ─────────────────────────

function ColorRow({
  value, onChange, onRemove,
}: {
  value: string | null
  onChange: (hex: string) => void
  onRemove?: () => void
}) {
  const pickerRef = useRef<HTMLInputElement | null>(null)
  const hex = value ?? '#000000'
  const alpha = hexToAlphaPercent(hex)
  const rgb = hexRgbPart(hex).toUpperCase()

  return (
    <div
      className="flex items-center gap-1.5"
      style={{
        background: 'var(--bg-input)',
        borderRadius: 4,
        padding: '0 4px 0 6px',
        height: ROW,
        flex: 1,
      }}
    >
      <label
        className="relative no-drag"
        style={{
          width: 14, height: 14,
          borderRadius: 3,
          background: hex.length === 9 ? hex.slice(0, 7) : hex,
          boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.25)',
          cursor: 'pointer',
          flexShrink: 0,
        }}
        title={hex}
      >
        <input
          ref={pickerRef}
          type="color"
          value={hex.slice(0, 7)}
          onChange={(e) => onChange(combineHex(e.target.value, alpha))}
          style={{
            position: 'absolute', inset: 0,
            width: '100%', height: '100%',
            opacity: 0, cursor: 'pointer',
            border: 'none', padding: 0,
          }}
        />
      </label>

      <input
        className="no-drag mono"
        value={rgb}
        onChange={(e) => {
          const v = e.target.value.replace(/[^0-9A-Fa-f]/g, '').slice(0, 6)
          if (v.length === 6) onChange(combineHex('#' + v, alpha))
        }}
        style={{
          flex: 1, minWidth: 0,
          background: 'transparent',
          border: 'none',
          color: 'var(--text)',
          fontSize: 11,
          outline: 'none',
          textTransform: 'uppercase',
          letterSpacing: 0.2,
        }}
      />

      <div className="flex items-center" style={{ flexShrink: 0 }}>
        <input
          type="number"
          min={0} max={100}
          className="no-drag mono"
          value={alpha}
          onChange={(e) => {
            const a = Math.max(0, Math.min(100, Number(e.target.value)))
            onChange(combineHex(hex.slice(0, 7), a))
          }}
          style={{
            width: 28,
            background: 'transparent',
            border: 'none',
            color: 'var(--text)',
            fontSize: 11,
            outline: 'none',
            textAlign: 'right',
            padding: 0,
          }}
        />
        <span style={{ fontSize: 10, color: 'var(--text-lo)', marginLeft: 1 }}>%</span>
      </div>

      <GhostBtn
        title={alpha === 0 ? 'Show' : 'Hide'}
        onClick={() => onChange(combineHex(hex.slice(0, 7), alpha === 0 ? 100 : 0))}
      >
        {alpha === 0 ? <EyeOff size={10} /> : <Eye size={10} />}
      </GhostBtn>

      {onRemove && (
        <GhostBtn title="Remove" onClick={onRemove}>
          <Minus size={10} />
        </GhostBtn>
      )}
    </div>
  )
}

// ─── Ghost buttons ────────────────────────────────────────────────

function IconBtn({
  title, onClick, children,
}: {
  title: string; onClick: () => void; children: React.ReactNode
}) {
  return (
    <button
      title={title}
      onClick={onClick}
      className="no-drag flex items-center justify-center"
      style={{
        width: 20, height: 20,
        background: 'transparent',
        border: 'none',
        borderRadius: 4,
        color: 'var(--text-lo)',
        cursor: 'pointer',
      }}
      onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--text)'; e.currentTarget.style.background = 'var(--bg-hover)' }}
      onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--text-lo)'; e.currentTarget.style.background = 'transparent' }}
    >
      {children}
    </button>
  )
}

function GhostBtn({
  title, onClick, children,
}: {
  title: string; onClick: () => void; children: React.ReactNode
}) {
  return (
    <button
      title={title}
      onClick={onClick}
      className="no-drag flex items-center justify-center"
      style={{
        width: 18, height: 18,
        background: 'transparent',
        border: 'none',
        borderRadius: 3,
        color: 'var(--text-lo)',
        cursor: 'pointer',
        flexShrink: 0,
      }}
      onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--text)' }}
      onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--text-lo)' }}
    >
      {children}
    </button>
  )
}

// ─── Flip icons (feather doesn't ship them) ──────────────────────

function FlipHIcon() {
  return (
    <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 3v18" strokeDasharray="2 2" />
      <path d="M3 7l5-4v18l-5-4z" />
      <path d="M21 7l-5-4v18l5-4z" />
    </svg>
  )
}
function FlipVIcon() {
  return (
    <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 8h18" strokeDasharray="2 2" />
      <path d="M7 3l-4 5h18l-4-5z" />
      <path d="M7 21l-4-5h18l-4 5z" />
    </svg>
  )
}

// ─── Hex/alpha helpers ────────────────────────────────────────────

function hexToAlphaPercent(hex: string): number {
  if (!hex.startsWith('#')) return 100
  if (hex.length === 9) {
    const n = parseInt(hex.slice(7, 9), 16)
    if (Number.isFinite(n)) return Math.round((n / 255) * 100)
  }
  return 100
}
function hexRgbPart(hex: string): string {
  if (hex.length >= 7) return hex.slice(1, 7)
  return hex.replace('#', '').padEnd(6, '0')
}
function combineHex(rgbHex: string, alphaPct: number): string {
  const rgb = rgbHex.startsWith('#') ? rgbHex.slice(0, 7) : '#' + rgbHex.slice(0, 6)
  if (alphaPct >= 100) return rgb
  const a = Math.max(0, Math.min(100, alphaPct))
  const byte = Math.round((a / 100) * 255).toString(16).padStart(2, '0')
  return rgb + byte
}
