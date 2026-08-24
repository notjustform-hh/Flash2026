import { Plus, Box, MousePointer, Image as ImageIcon, Code, LogIn, Layers as LayersIcon, Volume2, Video as VideoIcon, Type as FontIcon } from 'react-feather'
import { useState } from 'react'
import type { ComponentType } from 'react'
import { useStore } from '../engine/document/store'
import type { SymbolType } from '../engine/document/types'

const SYMBOL_ICON: Record<SymbolType, ComponentType<{ size?: number }>> = {
  MovieClip: Box,
  Graphic: Box,
  Button: MousePointer,
  P5Sketch: Code,
  Bitmap: ImageIcon,
  Font: ImageIcon,
}

/**
 * Library panel. Symbol section on top (Movie clips, Buttons, Graphics);
 * Bitmap / Audio / Video / Font asset sections stacked below. Click
 * the section header to collapse; click a symbol's icon row to reveal
 * Enter (edit timeline) and Place (drop instance at stage center) — or
 * drag the row onto the stage.
 */
export function Library() {
  const symbols = useStore(s => s.doc.symbols)
  const assets  = useStore(s => s.doc.assets)
  const rootId = useStore(s => s.doc.rootSymbolId)
  const selectedId = useStore(s => s.selectedSymbolId)
  const addSymbol = useStore(s => s.addSymbol)
  const addButtonSymbol = useStore(s => s.addButtonSymbol)
  const enterSymbol = useStore(s => s.enterSymbol)
  const placeInstance = useStore(s => s.placeInstance)
  const renameSymbol = useStore(s => s.renameSymbol)
  // Double-click the name to open an inline text input. Enter / blur
  // commits, Escape cancels — same UX as the TopBar doc-name rename.
  const [renaming, setRenaming] = useState<{ id: string; draft: string } | null>(null)

  const symList = Object.values(symbols)
  const root = symbols[rootId]
  const current = symbols[selectedId] ?? root

  const assetList = Object.values(assets)
  const bitmaps = assetList.filter(a => a.kind === 'bitmap')
  const audios  = assetList.filter(a => a.kind === 'audio')
  const videos  = assetList.filter(a => a.kind === 'video')
  const fonts   = assetList.filter(a => a.kind === 'font')

  return (
    <div className="flex flex-col" style={{ height: '20%' }}>
      {/* Header — matches Inspector Section title typography (12/600)
         so the whole right panel uses a single label size. Top
         padding gives the header breathing room from the card edge. */}
      <div
        className="flex items-center justify-between"
        style={{
          padding: '14px 12px 4px',
          minHeight: 24,
        }}
      >
        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)' }}>Library</span>
        <div className="flex items-center gap-1">
          <button
            className="tool-btn"
            style={{ width: 24, height: 24 }}
            title="New Button symbol (Up / Over / Down / Hit)"
            onClick={() => addButtonSymbol()}
          >
            <MousePointer size={12} />
          </button>
          <button
            className="tool-btn"
            style={{ width: 24, height: 24 }}
            title="New MovieClip symbol"
            onClick={() => addSymbol()}
          >
            <Plus size={14} />
          </button>
        </div>
      </div>
      {current.id !== rootId && (
        <div
          className="flex items-center gap-1 px-4"
          style={{ fontSize: 10, color: 'var(--text-lo)', paddingBottom: 4 }}
        >
          <button
            className="no-drag"
            style={{ background: 'none', border: 'none', padding: 0, color: 'var(--accent)', fontSize: 10, cursor: 'pointer' }}
            onClick={() => enterSymbol(rootId)}
          >
            {root?.name ?? 'Root'}
          </button>
          <span style={{ color: 'var(--text-lo)' }}>›</span>
          <span style={{ color: 'var(--text-mid)' }}>{current.name}</span>
        </div>
      )}
      <div className="flex-1 overflow-y-auto">
        {/* Symbols list — no section label; the "Library" header
           already identifies the whole panel. Asset groups below
           (Bitmaps / Audio / Video / Fonts) keep their labels since
           they're distinct kinds. */}
        {symList.map(sym => {
          const Icon = SYMBOL_ICON[sym.type]
          const isSelected = sym.id === selectedId
          const isRoot = sym.id === rootId
          return (
            <div
              key={sym.id}
              className="flex items-center gap-2 px-4 h-8"
              draggable={!isRoot && !isSelected}
              onDragStart={(e) => {
                e.dataTransfer.setData('application/x-flash2026-symbol', sym.id)
                e.dataTransfer.setData('text/plain', sym.name)
                e.dataTransfer.effectAllowed = 'copy'
              }}
              style={{
                // Match the Timeline layer rows: accent tint when
                // this symbol is the one being edited, transparent
                // otherwise. No grey zebra stripe.
                background: isSelected ? 'var(--accent-muted)' : 'transparent',
                borderLeft: isSelected ? '2px solid var(--accent)' : '2px solid transparent',
                fontSize: 12,
                cursor: (!isRoot && !isSelected) ? 'grab' : 'default',
              }}
            >
              <LibraryIcon Icon={Icon} highlight={sym.type === 'P5Sketch'} />
              {renaming?.id === sym.id ? (
                <input
                  autoFocus
                  value={renaming.draft}
                  onChange={(e) => setRenaming({ id: sym.id, draft: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      renameSymbol(sym.id, renaming.draft)
                      setRenaming(null)
                    } else if (e.key === 'Escape') {
                      setRenaming(null)
                    }
                    e.stopPropagation()
                  }}
                  onBlur={() => {
                    renameSymbol(sym.id, renaming.draft)
                    setRenaming(null)
                  }}
                  onMouseDown={(e) => e.stopPropagation()}
                  style={{
                    flex: 1, minWidth: 0,
                    background: 'var(--bg)', color: 'var(--text)',
                    border: '1px solid var(--accent)',
                    borderRadius: 3, padding: '0 4px',
                    fontSize: 11, height: 18, outline: 'none',
                  }}
                />
              ) : (
                <span
                  style={{ color: 'var(--text)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: 'text' }}
                  onDoubleClick={(e) => {
                    e.stopPropagation()
                    setRenaming({ id: sym.id, draft: sym.name })
                  }}
                  title="Double-click to rename"
                >
                  {sym.name}
                </span>
              )}
              <button className="tool-btn" style={{ width: 20, height: 20 }} title="Enter (edit this symbol)"
                onClick={() => enterSymbol(sym.id)} disabled={isSelected}>
                <LogIn size={11} />
              </button>
              <button className="tool-btn" style={{ width: 20, height: 20 }}
                title={isSelected ? 'Cannot place a symbol inside itself' : isRoot ? 'Root symbol can\'t be placed as an instance' : 'Place instance on current frame (or drag onto stage)'}
                onClick={() => placeInstance(sym.id)} disabled={isSelected || isRoot}>
                <LayersIcon size={11} />
              </button>
            </div>
          )
        })}

        {/* Bitmaps */}
        {bitmaps.length > 0 && <SectionLabel>Bitmaps</SectionLabel>}
        {bitmaps.map(a => (
          <AssetRow key={a.id} a={a} Icon={ImageIcon} highlight={false} />
        ))}

        {/* Audio */}
        {audios.length > 0 && <SectionLabel>Audio</SectionLabel>}
        {audios.map(a => (
          <AssetRow key={a.id} a={a} Icon={Volume2} highlight={false} />
        ))}

        {/* Video */}
        {videos.length > 0 && <SectionLabel>Video</SectionLabel>}
        {videos.map(a => (
          <AssetRow key={a.id} a={a} Icon={VideoIcon} highlight={false} />
        ))}

        {/* Fonts */}
        {fonts.length > 0 && <SectionLabel>Fonts</SectionLabel>}
        {fonts.map(a => (
          <AssetRow key={a.id} a={a} Icon={FontIcon} highlight={false} />
        ))}
      </div>
    </div>
  )
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  // Same typography as Inspector's SubLabel — the whole right panel
  // uses one label size (12px); weight + color differentiate
  // section headers (600/text) from sub-labels (400/text-lo).
  return (
    <div
      style={{
        padding: '10px 12px 4px',
        fontSize: 12,
        fontWeight: 400,
        color: 'var(--text-lo)',
      }}
    >
      {children}
    </div>
  )
}

function LibraryIcon({ Icon, highlight }: { Icon: ComponentType<{ size?: number }>; highlight: boolean }) {
  return (
    <div
      className="flex items-center justify-center rounded"
      style={{
        width: 22, height: 22,
        background: 'var(--bg)',
        border: `1px solid ${highlight ? 'var(--accent)' : 'var(--border)'}`,
        color: highlight ? 'var(--accent)' : 'var(--text-mid)',
      }}
    >
      <Icon size={12} />
    </div>
  )
}

function AssetRow({ a, Icon, highlight }: { a: { id: string; name: string }; Icon: ComponentType<{ size?: number }>; highlight: boolean }) {
  return (
    <div
      className="flex items-center gap-2 px-4 h-8"
      title={a.name}
      style={{ fontSize: 11 }}
    >
      <LibraryIcon Icon={Icon} highlight={highlight} />
      <span style={{ color: 'var(--text)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {a.name}
      </span>
      <span className="mono" style={{ color: 'var(--text-lo)', fontSize: 9 }}>{a.id.slice(0, 6)}</span>
    </div>
  )
}
