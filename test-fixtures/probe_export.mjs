// Probe: build an export HTML from the test fixture and sanity-check it.
// Runs via node, not bundlers — dodges typescript by reading runtimeTemplate as text.

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { unzipSync, strFromU8 } from '../dev/authoring/node_modules/fflate/esm/index.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repo = join(here, '..', 'dev', 'authoring')

// 1. Load the test .nj
const njBuf = readFileSync(join(here, 'play-race-test.nj'))
const files = unzipSync(new Uint8Array(njBuf))
const doc = JSON.parse(strFromU8(files['movie.json']))

// 2. Extract the RUNTIME_TEMPLATE string by reading the source verbatim.
const tplSrc = readFileSync(join(repo, 'src/engine/publish/runtimeTemplate.ts'), 'utf8')
const match = tplSrc.match(/export const RUNTIME_TEMPLATE = \/\* javascript \*\/ `([\s\S]*?)`\s*$/m)
if (!match) {
  console.error('Could not extract RUNTIME_TEMPLATE from source')
  process.exit(1)
}
// Evaluate the template literal so escape sequences (e.g. `\\(` →
// `\(`) get resolved the same way the actual module loader does.
// Without this we'd be parsing the RAW source between backticks,
// which differs from what ships in the emitted JS.
const runtime = new Function('return `' + match[1] + '`')()

// 3. Build the HTML (same shape as exportHTML.ts).
const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>probe</title>
<style>
  html, body { margin: 0; padding: 0; height: 100%; background: ${doc.stage.background}; }
  body { display: flex; align-items: center; justify-content: center; }
  #flash2026-stage canvas { max-width: 100%; max-height: 100vh; display: block; }
  #flash2026-stage { line-height: 0; }
</style>
</head>
<body>
<div id="flash2026-stage"></div>
<script src="https://cdn.jsdelivr.net/npm/pixi.js@8.6.6/dist/pixi.min.js"></script>
<script>window.__FLASH2026_DOC__ = ${JSON.stringify(doc)};</script>
<script>${runtime}</script>
</body>
</html>
`

writeFileSync(join(here, 'probe-export.html'), html)

// 4. Sanity-check the runtime syntax by putting it through Function().
try {
  // The template is an IIFE that references window — can't actually run it
  // in Node without a DOM, but we can check it parses.
  new Function(runtime)
  console.log('Runtime parses OK. Size:', runtime.length, 'chars')
} catch (e) {
  console.error('SYNTAX ERROR in runtime template:')
  console.error(e.message)
  process.exit(1)
}

console.log('Wrote probe-export.html')
