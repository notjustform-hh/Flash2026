import { useEffect, useRef, useState } from 'react'
import { Play, Square, SkipBack, SkipForward, Repeat, Save, Upload, Folder, Sun, Moon, Layers, Terminal } from 'react-feather'
import { useStore } from '../engine/document/store'
import { getBridge, IS_ELECTRON } from '../services/electronBridge'
import { encodeProject, decodeProject } from '../services/projectFile'
import type { ScriptRuntime } from '../engine/scripting/runtime'
import { ExportDialog } from './ExportDialog'

export function TopBar({ runtime }: { runtime?: ScriptRuntime } = {}) {
  const name = useStore(s => s.doc.name)
  const dirty = useStore(s => s.dirty)
  const playhead = useStore(s => s.playhead)
  const isPlaying = useStore(s => s.isPlaying)
  const totalFrames = useStore(s => s.doc.symbols[s.selectedSymbolId]?.totalFrames ?? 1)
  const togglePlaying = useStore(s => s.togglePlaying)
  const setPlayhead = useStore(s => s.setPlayhead)
  const setSelectedFrame = useStore(s => s.setSelectedFrame)
  const theme = useStore(s => s.theme)
  const toggleTheme = useStore(s => s.toggleTheme)
  const onionSkinOn = useStore(s => s.onionSkinOn)
  const toggleOnionSkin = useStore(s => s.toggleOnionSkin)
  const consoleOpen = useStore(s => s.consoleOpen)
  const toggleConsole = useStore(s => s.toggleConsole)
  const renameDocument = useStore(s => s.renameDocument)

  // Inline project-name editor — mirrors the layer rename UX. Enter
  // commits, Escape cancels, blur commits. Click-drag + global V/T/...
  // shortcuts are neutralised while typing.
  const [editingName, setEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState(name)
  const nameInputRef = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (!editingName) setNameDraft(name)
  }, [name, editingName])
  useEffect(() => {
    if (editingName && nameInputRef.current) {
      nameInputRef.current.focus()
      nameInputRef.current.select()
    }
  }, [editingName])
  const commitName = () => {
    if (nameDraft.trim() && nameDraft !== name) renameDocument(nameDraft.trim())
    setEditingName(false)
  }
  const cancelName = () => { setNameDraft(name); setEditingName(false) }

  const setPlaying = useStore(s => s.setPlaying)
  const goStart = () => {
    // ⏮ behaviour:
    //   - If already playing: rewind to frame 1, reset runtime, and
    //     keep going from the top (re-run from scratch).
    //   - If stopped: rewind to frame 1 and stay stopped. Only Play
    //     (Space / the Play button) starts playback — the ⏮ button is
    //     a navigation aid, not a trigger. Matches testing.md bug 9.
    const wasPlaying = useStore.getState().isPlaying
    setPlayhead(1); setSelectedFrame(1)
    runtime?.reset()
    if (wasPlaying) setPlaying(true)
  }
  const goEnd   = () => { setPlayhead(totalFrames); setSelectedFrame(totalFrames) }

  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const openFile = () => {
    // In Electron, File → Open from the menu is the authoritative path
    // (shows the native dialog). The inline <input type="file"> is a
    // browser fallback, but we expose it in both so users don't have
    // to hunt for the menu.
    fileInputRef.current?.click()
  }

  const handleFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // allow re-selecting the same file later
    if (!file) return
    try {
      const buf = await file.arrayBuffer()
      const doc = decodeProject(buf)
      useStore.getState().loadDocument(doc, null)
    } catch (err) {
      console.error('Failed to open project:', err)
      window.alert(`Couldn't open project: ${(err as Error).message}`)
    }
  }

  const save = async () => {
    const s = useStore.getState()
    const buf = encodeProject(s.doc)
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer
    if (IS_ELECTRON) {
      const bridge = getBridge()
      if (s.filePath) await bridge.saveProject(s.filePath, ab)
      else            await bridge.saveProjectAs(s.doc.name, ab)
    } else {
      // Browser fallback: download the .nj
      const blob = new Blob([new Uint8Array(ab)], { type: 'application/zip' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${(s.doc.name || 'Untitled').replace(/\s+/g, '_')}.nj`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
  }

  // Export dialog — opens on Publish click. The dialog handles both
  // the HTML and MP4 paths and routes through the Electron bridge
  // when available (native save dialog).
  const [exportOpen, setExportOpen] = useState(false)

  return (
    <div
      className="drag-region flex items-center h-12"
      // Transparent on top of the unified --bg workspace. Buttons
      // float as pills; no solid strip.
      style={{ background: 'transparent', paddingLeft: 8, paddingRight: 14 }}
    >
      {/* macOS traffic light reservation */}
      <div style={{ width: 80, height: '100%' }} />

      {/* Project name — double-click to rename. */}
      <div className="no-drag flex items-center gap-2 text-xs" style={{ color: 'var(--text)' }}>
        {editingName ? (
          <input
            ref={nameInputRef}
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === 'Enter')  { e.preventDefault(); commitName() }
              if (e.key === 'Escape') { e.preventDefault(); cancelName() }
              e.stopPropagation()
            }}
            onMouseDown={(e) => e.stopPropagation()}
            className="no-drag"
            style={{
              height: 22,
              background: 'var(--bg-input)',
              border: '1px solid var(--accent)',
              borderRadius: 3,
              outline: 'none',
              padding: '0 6px',
              fontSize: 12,
              fontFamily: 'var(--sans)',
              color: 'var(--text)',
              fontWeight: 500,
              minWidth: 140,
            }}
          />
        ) : (
          <span
            onDoubleClick={() => { setNameDraft(name); setEditingName(true) }}
            title="Double-click to rename"
            style={{ fontWeight: 500, cursor: 'text', userSelect: 'none' }}
          >
            {name}.nj
          </span>
        )}
        {dirty && !editingName && (
          <>
            <span style={{ color: 'var(--text-lo)' }}>•</span>
            <span style={{ color: 'var(--text-lo)' }}>modified</span>
          </>
        )}
      </div>

      {/* Center transport */}
      <div className="no-drag flex-1 flex items-center justify-center gap-2">
        <button className="pill icon-only" onClick={goStart} title="Restart (rewind to frame 1, re-arm all scripts)">
          <SkipBack size={14} />
        </button>
        <button
          className={`pill icon-only ${isPlaying ? '' : 'primary'}`}
          onClick={togglePlaying}
          title={isPlaying ? 'Stop (Space)' : 'Play (Space)'}
        >
          {isPlaying ? <Square size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
        </button>
        <button className="pill icon-only" onClick={goEnd} title="Go to end">
          <SkipForward size={14} />
        </button>
        <div
          className="pill mono"
          style={{ minWidth: 110, justifyContent: 'center', cursor: 'default' }}
        >
          {Math.floor(playhead)} / {totalFrames}
        </div>
        <button className="pill icon-only" title="Loop">
          <Repeat size={13} />
        </button>
        <button
          className="pill icon-only"
          onClick={toggleOnionSkin}
          title={onionSkinOn ? 'Onion skin: ON' : 'Onion skin: OFF'}
          style={{
            background: onionSkinOn ? 'var(--accent-muted)' : undefined,
            color: onionSkinOn ? 'var(--accent)' : undefined,
            borderColor: onionSkinOn ? 'var(--accent)' : undefined,
          }}
        >
          <Layers size={13} />
        </button>
        <button
          className="pill icon-only"
          onClick={toggleConsole}
          title={consoleOpen ? 'Console: open (click to close)' : 'Console: closed (click to open)'}
          style={{
            background: consoleOpen ? 'var(--accent-muted)' : undefined,
            color: consoleOpen ? 'var(--accent)' : undefined,
            borderColor: consoleOpen ? 'var(--accent)' : undefined,
          }}
        >
          <Terminal size={13} />
        </button>
      </div>

      {/* Right side */}
      <div className="no-drag flex items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept=".nj"
          style={{ display: 'none' }}
          onChange={handleFileInput}
        />
        <button className="pill icon-only" title="Open (⌘O)" onClick={openFile}>
          <Folder size={13} />
        </button>
        <button className="pill icon-only" title="Save (⌘S)" onClick={save}>
          <Save size={13} />
        </button>
        <button
          className="pill icon-only"
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          onClick={toggleTheme}
        >
          {theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
        </button>
        <button
          className="pill primary caps"
          style={{ paddingLeft: 14, paddingRight: 14 }}
          onClick={() => setExportOpen(true)}
          title="Export — HTML or MP4"
        >
          <Upload size={12} />
          Publish
        </button>
      </div>
      {runtime && (
        <ExportDialog
          runtime={runtime}
          open={exportOpen}
          onClose={() => setExportOpen(false)}
        />
      )}
    </div>
  )
}
