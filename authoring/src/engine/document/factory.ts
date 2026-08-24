import { nanoid } from 'nanoid'
import type {
  Document, KeyframeSpan, Layer, Symbol,
} from './types'

/** Build a minimal empty document with a single MainTimeline. */
export function newDocument(name = 'Untitled'): Document {
  const rootSymbolId = nanoid(8)
  const actionsLayer: Layer = {
    id: nanoid(8),
    name: 'Actions',
    kind: 'actions',
    visible: true,
    locked: false,
    spans: [],
  }
  const startKeyframe: KeyframeSpan = {
    type: 'keyframe',
    id: nanoid(8),
    start: 1,
    length: 60,
    nodes: [],
  }
  const drawLayer: Layer = {
    id: nanoid(8),
    name: 'Layer 1',
    kind: 'normal',
    visible: true,
    locked: false,
    spans: [startKeyframe],
  }
  const main: Symbol = {
    id: rootSymbolId,
    name: 'MainTimeline',
    type: 'MovieClip',
    fps: 24,
    totalFrames: 60,
    layers: [actionsLayer, drawLayer],
  }
  return {
    version: 1,
    name,
    stage: { width: 720, height: 450, background: '#ffffff', fps: 24 },
    symbols: { [rootSymbolId]: main },
    assets: {},
    rootSymbolId,
    settings: {},
  }
}

export const newId = (): string => nanoid(8)
