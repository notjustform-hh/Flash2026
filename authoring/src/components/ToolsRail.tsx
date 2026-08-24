import {
  MousePointer, Move, Edit2, Edit3, Square, Circle, Type, Droplet,
} from 'react-feather'
import type { ComponentType } from 'react'
import { useStore } from '../engine/document/store'

type ToolId =
  | 'select' | 'transform' | 'pen' | 'pencil'
  | 'rect' | 'ellipse' | 'text' | 'eyedrop'

interface ToolDef {
  id: ToolId
  label: string
  shortcut: string
  Icon: ComponentType<{ size?: number }>
}

const TOOLS: ToolDef[] = [
  { id: 'select',    label: 'Select',         shortcut: 'V', Icon: MousePointer },
  { id: 'transform', label: 'Free Transform', shortcut: 'T', Icon: Move },
  { id: 'pen',       label: 'Pen',            shortcut: 'P', Icon: Edit2 },
  { id: 'pencil',    label: 'Pencil',         shortcut: 'B', Icon: Edit3 },
  { id: 'rect',      label: 'Rectangle',      shortcut: 'R', Icon: Square },
  { id: 'ellipse',   label: 'Ellipse',        shortcut: 'O', Icon: Circle },
  { id: 'text',      label: 'Text',           shortcut: 'A', Icon: Type },
  { id: 'eyedrop',   label: 'Eyedropper',     shortcut: 'I', Icon: Droplet },
]

export function ToolsRail() {
  const active = useStore(s => s.activeTool)
  const setActive = useStore(s => s.setActiveTool)
  const fill = useStore(s => s.fillColor)
  const stroke = useStore(s => s.strokeColor)
  const setFill = useStore(s => s.setFillColor)
  const setStroke = useStore(s => s.setStrokeColor)

  // Rail swatches are ONLY paint defaults for newly-drawn shapes.
  // Editing the colour of an existing selection happens in the
  // Inspector's Fill / Stroke rows, not here.

  return (
    <div
      // Floating vertical rail — shadow + rounded corners so it
      // reads as a single chip on top of the unified --bg. Inset
      // 10px from the edge; height auto from its contents.
      className="flex flex-col items-center"
      style={{
        width: 44,
        margin: '8px 10px 8px 10px',
        padding: '10px 4px',
        background: 'var(--bg-float)',
        borderRadius: 14,
        boxShadow: 'var(--shadow-float)',
        alignSelf: 'flex-start',
      }}
    >
      <div className="flex flex-col gap-1.5 flex-1">
        {TOOLS.map(t => (
          <button
            key={t.id}
            className={`tool-btn ${active === t.id ? 'active' : ''}`}
            onClick={() => setActive(t.id)}
            title={`${t.label} (${t.shortcut})`}
          >
            <t.Icon size={18} />
          </button>
        ))}
      </div>

      {/* Paint defaults for the next shape drawn (not the selection) */}
      <div className="flex flex-col items-center gap-2 pb-1">
        <ColorSquare
          value={fill}
          onChange={setFill}
          title={`Fill (for next shape) — ${fill}`}
        />
        <ColorSquare
          value={stroke}
          onChange={setStroke}
          title={`Stroke (for next shape) — ${stroke}`}
          ring
        />
      </div>
    </div>
  )
}

function ColorSquare({
  value, onChange, title, ring,
}: {
  value: string; onChange: (v: string) => void; title: string; ring?: boolean
}) {
  return (
    <label
      className="relative no-drag"
      style={{
        width: 28, height: 28,
        borderRadius: 6,
        background: ring ? 'transparent' : value,
        boxShadow: ring
          ? `inset 0 0 0 3px ${value}, inset 0 0 0 4px var(--border)`
          : 'inset 0 0 0 1px rgba(0,0,0,0.2)',
        border: '1px solid var(--border)',
        cursor: 'pointer',
        overflow: 'hidden',
        display: 'block',
      }}
      title={title}
    >
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{
          position: 'absolute', inset: 0,
          width: '100%', height: '100%',
          opacity: 0, cursor: 'pointer',
          border: 'none', padding: 0,
        }}
      />
    </label>
  )
}
