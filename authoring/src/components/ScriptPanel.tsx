import { useEffect, useMemo, useRef, useState } from 'react'
import Editor from '@monaco-editor/react'
import type { editor } from 'monaco-editor'
import { X, Trash2, Zap, Plus } from 'react-feather'
import { useStore } from '../engine/document/store'
import type { ScriptSpan } from '../engine/document/types'
import { GENERATORS } from '../engine/scripting/generators'

/**
 * ScriptPanel — a docked Monaco editor that appears at the bottom of
 * the app when a script span is selected. Edits the span's `source`
 * live (debounced on Monaco's side). The surface here is a *preview*
 * of the Flash2026 frame-script API; at publish time the same source
 * becomes a compiled frame function (research.md §7.3).
 */

/** Ambient types exposed to user code inside frame scripts. */
const SCRIPT_AMBIENT = `
/* Flash2026 frame script ambient API. */

interface DisplayObject {
  x: number; y: number;
  scaleX: number; scaleY: number;
  rotation: number;
  alpha: number;
  visible: boolean;
  /** Text-node only. Reading on a shape returns "". */
  text: string;
  fontSize: number;
  fontFamily: string;
  fontWeight: number;
  fill: string;
  on(event: 'click' | 'pointerdown' | 'pointerup' | 'pointerover' | 'pointerout',
     fn: (ev?: unknown) => void): void;
  off(event: string, fn: (ev?: unknown) => void): void;
  /** Clone this node at runtime. The clone is transient — ⏮ restart
      wipes it. Pass a shallow patch to seed initial prop overrides.
      Example: self.exposed.label.duplicate({ x: 100, text: 'hi' }) */
  duplicate(patch?: Partial<DisplayObject> & { transform?: Partial<DisplayObject> }): DisplayObject | undefined;
  /** Remove this clone from the stage. Only works on nodes created
      by duplicate(); calling on authored nodes is a no-op + warning.
      Returns true if something was removed. Use visible = false to
      hide authored nodes instead. */
  remove(): boolean;
}

interface MovieClip {
  stop(): void; play(): void;
  gotoAndPlay(frame: number | string): void;
  gotoAndStop(frame: number | string): void;
  readonly currentFrame: number;
  readonly currentLabel: string | null;
  readonly exposed: Record<string, DisplayObject>;
  scope: Record<string, unknown>;
  on(event: 'enterFrame' | 'added' | 'removed', fn: () => void): void;
  off(event: string, fn: () => void): void;
  /** The document's main timeline — reachable from anywhere, including
      nested-clip scripts. Example, from inside a button handler:
        _root.gotoAndPlay('intro');
        _root.exposed.bg.alpha = 0.5;
      On root-timeline scripts this is equivalent to \`_this\`. */
  readonly root: MovieClip;

  // ─── Runtime primitive creation ──────────────────────────
  // Each spawns a transient node that's wiped on ⏮ / stop().
  // Returns a DisplayObject proxy for chaining (click handlers,
  // transform tweaks, later removal via .remove()).
  createRect(opts: {
    x?: number; y?: number;
    width: number; height: number;
    fill?: string | null;
    stroke?: string | null;
    strokeWidth?: number;
    cornerRadius?: number;
  }): DisplayObject | undefined;
  createEllipse(opts: {
    x?: number; y?: number;
    width: number; height: number;
    fill?: string | null;
    stroke?: string | null;
    strokeWidth?: number;
  }): DisplayObject | undefined;
  createLine(opts: {
    x1: number; y1: number;
    x2: number; y2: number;
    stroke?: string;
    strokeWidth?: number;
  }): DisplayObject | undefined;
  createPath(opts: {
    x?: number; y?: number;
    d: string;
    fill?: string | null;
    stroke?: string | null;
    strokeWidth?: number;
    bounds?: { x: number; y: number; width: number; height: number };
  }): DisplayObject | undefined;
  createText(opts: {
    x?: number; y?: number;
    text: string;
    fontSize?: number;
    fontFamily?: string;
    fontWeight?: number;
    fill?: string;
  }): DisplayObject | undefined;

  /** Freeze this MovieClip's rendered subtree into a Pixi
      RenderTexture. Subsequent frames blit the cached texture
      instead of re-rendering every child — huge win for scenes
      with hundreds of clones. Rendered at \`opts.resolution\`× the
      display size (default 2× for retina crispness), then
      downsampled by Pixi on draw. Call \`redraw()\` to force a
      refresh after mutating cached content. */
  cacheAsBitmap(on: boolean, opts?: { resolution?: number; antialias?: boolean }): void;
  /** Force a re-render of the cacheAsBitmap texture on the next
      draw. No-op if caching isn't enabled on this clip. */
  redraw(): void;
}

/* Flash-style names — prefer these in new code. */
/* The current MovieClip. On a nested-clip script, this is the
   instance; on the root timeline, it's the main timeline itself. */
declare const _this:   MovieClip;
/* The document's main timeline, always. Use from nested clips to
   reach the root: _root.gotoAndPlay('intro'). */
declare const _root:   MovieClip;

/* Silent aliases kept for back-compat — older scripts / fixtures. */
declare const self:    MovieClip;
declare const root:    MovieClip;

declare const globals: Record<string, unknown>;
declare const audio:   { play(clipId: string): void; stop(clipId: string): void; };
declare const video:   { seekAndPlay(clipId: string, timeSec: number): void; stop(clipId: string): void; };

/* Top-level conveniences — equivalent to the same call on \`self\`. */
declare function stop(): void;
declare function play(): void;
declare function gotoAndPlay(frame: number | string): void;
declare function gotoAndStop(frame: number | string): void;

/* Load a web font at runtime. Returns a Promise that resolves when
   the font is ready to paint. Pass CSS font-face descriptors in the
   third argument for variable fonts (weight/stretch ranges, etc).
   Example:
     loadFont('Inter', 'https://rsms.me/inter/font-files/InterVariable.woff2',
              { weight: '100 900' });
*/
declare function loadFont(
  family: string,
  url: string,
  descriptors?: {
    weight?: string;
    style?: string;
    stretch?: string;
    display?: string;
  }
): Promise<FontFace>;
`

export function ScriptPanel() {
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null)
  // "+" generator menu — tiny popover anchored to the header button.
  // Opens on click, closes on outside-click / Esc / generator pick.
  const [pickerOpen, setPickerOpen] = useState(false)

  const spanId = useStore(s => s.selectedScriptSpanId)
  const setSelected = useStore(s => s.setSelectedScriptSpan)
  const doc = useStore(s => s.doc)
  const symbolId = useStore(s => s.selectedSymbolId)
  const updateSource = useStore(s => s.updateScriptSource)
  const removeSpan = useStore(s => s.removeSpan)
  const theme = useStore(s => s.theme)

  const span: ScriptSpan | null = useMemo(() => {
    if (!spanId) return null
    const sym = doc.symbols[symbolId]
    if (!sym) return null
    for (const layer of sym.layers) {
      for (const s of layer.spans) {
        if (s.id === spanId && s.type === 'script') return s
      }
    }
    return null
  }, [spanId, doc, symbolId])

  // Sym/layer/frame context for header
  const ctx = useMemo(() => {
    if (!spanId) return null
    const sym = doc.symbols[symbolId]
    if (!sym) return null
    for (const layer of sym.layers) {
      for (const s of layer.spans) {
        if (s.id === spanId) return { symbolName: sym.name, layerName: layer.name, frame: s.start }
      }
    }
    return null
  }, [spanId, doc, symbolId])

  const handleMount = (editor: editor.IStandaloneCodeEditor, monaco: typeof import('monaco-editor')) => {
    editorRef.current = editor
    // Register ambient types so user gets autocomplete for the Flash2026 script API.
    monaco.languages.typescript.javascriptDefaults.addExtraLib(SCRIPT_AMBIENT, 'flash2026-ambient.d.ts')
    monaco.languages.typescript.javascriptDefaults.setCompilerOptions({
      target: monaco.languages.typescript.ScriptTarget.ES2020,
      allowNonTsExtensions: true,
      noSuggestionDiagnostics: false,
    })
  }

  /**
   * Insert a generator snippet at the cursor using Monaco's
   * SnippetController2. The controller parses `${N:default}` tab
   * stops and wires tab/shift-tab to move between them after insert.
   * `getContribution('snippetController2')` isn't part of Monaco's
   * public type surface — cast and check method existence at runtime
   * to fail softly on older Monaco builds rather than throwing.
   */
  const insertGenerator = (snippet: string) => {
    const ed = editorRef.current
    if (!ed) return
    ed.focus()
    interface SnippetCtl { insert: (s: string) => void }
    const ctl = ed.getContribution<SnippetCtl>('snippetController2')
    if (ctl && typeof ctl.insert === 'function') {
      ctl.insert(snippet)
    } else {
      // Fallback: raw insert at cursor with no tab-stop navigation.
      // Strip the snippet markers so the literal placeholders show up
      // instead of Monaco's syntax bleeding through.
      const plain = snippet.replace(/\$\{\d+:([^}]+)\}/g, '$1').replace(/\$\d+|\$0/g, '')
      const sel = ed.getSelection()
      if (!sel) return
      ed.executeEdits('insert-generator', [{ range: sel, text: plain, forceMoveMarkers: true }])
    }
    setPickerOpen(false)
  }

  // Close on Esc
  useEffect(() => {
    if (!spanId) return
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (e.target as HTMLElement)?.tagName !== 'INPUT') {
        setSelected(null)
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [spanId, setSelected])

  if (!span || !ctx) return null

  return (
    <div
      className="flex flex-col"
      style={{
        // Fill the parent column. App.tsx wraps this in a vertical
        // slot between Stage and the aside — the wrapper sets the
        // width, we fill the available height.
        height: '100%',
        background: 'var(--bg-float)',
      }}
    >
      {/* Header */}
      <div
        className="flex items-center gap-3 px-3"
        style={{ height: 36, background: 'var(--bg)' }}
      >
        <Zap size={12} style={{ color: 'var(--accent)' }} />
        <div className="caps" style={{ fontSize: 10, letterSpacing: '0.2em', color: 'var(--text-lo)' }}>
          Frame Script
        </div>
        <div className="mono" style={{ fontSize: 10, color: 'var(--text-mid)' }}>
          {ctx.symbolName} · {ctx.layerName} · frame {ctx.frame}
        </div>
        <div style={{ flex: 1 }} />
        {/* "+" generator menu — scaffolds procedural code blocks.
           Anchored relative so the popover aligns underneath. */}
        <div style={{ position: 'relative' }}>
          <button
            className="pill icon-only"
            style={{ height: 22, width: 22 }}
            title="Insert procedural snippet (grid, radial, wiggle, …)"
            onClick={() => setPickerOpen(o => !o)}
          >
            <Plus size={11} />
          </button>
          {pickerOpen && (
            <GeneratorPicker
              onPick={(s) => insertGenerator(s)}
              onClose={() => setPickerOpen(false)}
            />
          )}
        </div>
        <button
          className="pill icon-only"
          style={{ height: 22, width: 22 }}
          title="Delete script"
          onClick={() => {
            if (window.confirm('Delete this script?')) removeSpan(span.id)
          }}
        >
          <Trash2 size={11} />
        </button>
        <button
          className="pill icon-only"
          style={{ height: 22, width: 22 }}
          title="Close (Esc)"
          onClick={() => setSelected(null)}
        >
          <X size={12} />
        </button>
      </div>

      {/* Editor — `path` keyed by span id so Monaco keeps its own buffer
         per script; `defaultValue` seeds the initial content and is not
         re-applied after mount (avoids cursor jumps on keystroke). */}


      <div className="flex-1 overflow-hidden">
        <Editor
          height="100%"
          path={`script-${span.id}.js`}
          defaultLanguage="javascript"
          theme={theme === 'light' ? 'vs' : 'vs-dark'}
          defaultValue={span.source}
          onChange={(v) => updateSource(span.id, v ?? '')}
          onMount={handleMount}
          options={{
            minimap: { enabled: false },
            fontFamily: "'JetBrains Mono', ui-monospace, monospace",
            fontSize: 13,
            lineHeight: 20,
            scrollBeyondLastLine: false,
            automaticLayout: true,
            padding: { top: 8, bottom: 8 },
            wordWrap: 'on',
            renderLineHighlight: 'line',
          }}
        />
      </div>
    </div>
  )
}

/**
 * Popover listing procedural-snippet generators. Click a row to
 * insert that generator at the editor's cursor (tab stops active).
 * Clicks outside / Esc dismiss it — picker is transient, nothing
 * is persisted on the document.
 */
function GeneratorPicker({
  onPick, onClose,
}: {
  onPick: (snippet: string) => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    // Outside-click dismiss. Use `mousedown` so the popover closes
    // before other interactive elements receive the click (avoids
    // double-dismiss when re-clicking the "+" button).
    const down = (e: MouseEvent) => {
      if (!ref.current) return
      if (!ref.current.contains(e.target as Node)) onClose()
    }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('mousedown', down, true)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('mousedown', down, true)
      window.removeEventListener('keydown', esc)
    }
  }, [onClose])
  return (
    <div
      ref={ref}
      className="flex flex-col"
      style={{
        position: 'absolute',
        top: 26, right: 0,
        width: 260,
        background: 'var(--bg-float)',
        borderRadius: 8,
        boxShadow: 'var(--shadow-float)',
        zIndex: 50,
        padding: 4,
        gap: 1,
      }}
    >
      <div
        className="caps"
        style={{
          fontSize: 9, letterSpacing: '0.2em', color: 'var(--text-lo)',
          padding: '6px 8px 4px',
        }}
      >
        Insert snippet
      </div>
      {GENERATORS.map(g => (
        <button
          key={g.id}
          onClick={() => onPick(g.snippet)}
          className="flex flex-col items-start"
          style={{
            background: 'transparent',
            border: 'none',
            padding: '6px 8px',
            borderRadius: 3,
            cursor: 'pointer',
            textAlign: 'left',
            color: 'var(--text)',
          }}
          onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--bg-panel-alt)' }}
          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
        >
          <span style={{ fontSize: 11, fontWeight: 500 }}>{g.label}</span>
          <span style={{ fontSize: 10, color: 'var(--text-lo)', lineHeight: 1.4 }}>
            {g.description}
          </span>
        </button>
      ))}
    </div>
  )
}
