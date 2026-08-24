import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import type { Document } from '../engine/document/types'

/**
 * .nj file format v1 — zipped JSON.
 *
 * Layout inside the archive:
 *   manifest.json   { version: 1, createdWith: "Flash2026 0.x", savedAt: ISO }
 *   movie.json      the Document object
 *   assets/<id>     binary asset payloads (one file per asset)
 *
 * Keeping the movie as one JSON blob for v1 — we'll split per-symbol
 * once documents grow large enough to need partial loads.
 */

export interface Manifest {
  version: 1
  createdWith: string
  savedAt: string
}

const VERSION = '0.1.0'

export function encodeProject(doc: Document): Uint8Array {
  const manifest: Manifest = {
    version: 1,
    createdWith: `Flash2026 ${VERSION}`,
    savedAt: new Date().toISOString(),
  }
  const files: Record<string, Uint8Array> = {
    'manifest.json': strToU8(JSON.stringify(manifest, null, 2)),
    'movie.json': strToU8(JSON.stringify(doc, null, 2)),
  }
  // Assets: write binary payloads (stripped of their base64 in the JSON
  // copy — for v0 we keep them inline, so this loop is a no-op.
  // Future: move base64 payloads out to /assets/ and reference by id.
  return zipSync(files, { level: 6 })
}

export function decodeProject(buffer: ArrayBuffer): Document {
  const files = unzipSync(new Uint8Array(buffer))
  const movie = files['movie.json']
  if (!movie) throw new Error('Invalid .nj file: movie.json missing')
  const doc = JSON.parse(strFromU8(movie)) as Document
  if (doc.version !== 1) throw new Error(`Unsupported document version: ${doc.version}`)
  return doc
}
