// Builds test-fixtures/nav-example.nj — a demo of a nested MovieClip
// that draws a list of nav items from an array (no pre-authored
// templates — everything spawned via _this.createRect / createText)
// and reports clicks back to `_root.scope.setNav(id)` on the main
// timeline.
//
// Run with: node test-fixtures/build-nav-example.mjs
//
// Showcases:
//   - Flash-style `_this` / `_root` naming
//   - Primitive-creation API (_this.createRect, _this.createText)
//   - Cross-timeline calls: a nested clip invoking _root.scope.setNav
//
// Structure:
//   root "navMain"    — main timeline, 720×450, 24fps, 1 frame
//     Actions layer   — frame 1 script: defines _root.scope.setNav
//     UI layer        — heading text, output text, nav instance
//   child "nav"       — MovieClip symbol, 200×260, no authored art
//     Actions layer   — frame 1 script: builds the nav list procedurally

import { zipSync, strToU8 } from '../dev/authoring/node_modules/fflate/esm/index.mjs'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))

const IDENTITY = {
  x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, skewX: 0, skewY: 0, alpha: 1, visible: true,
}

// --- scripts -------------------------------------------------------------

const ROOT_SCRIPT = `// Root timeline — defines the shared setNav() handler.
// Called by each nav item in the child MovieClip via
// _root.scope.setNav(id). Stops playback so this single frame
// holds indefinitely (like a classic Flash "actions layer" page).
stop();

_this.scope.setNav = function (id) {
  console.log('[nav] selected:', id);
  var out = _this.exposed.output;
  if (out) out.text = 'Selected: ' + id;
};

// Seed the output so users see state before clicking.
if (_this.exposed.output) _this.exposed.output.text = 'Click a nav item';
`

const NAV_SCRIPT = `// Nav MovieClip — builds a vertical list of buttons from an array.
// Uses the runtime primitive-creation API (_this.createRect,
// _this.createText) so no pre-authored art is needed. Clicks
// report back to the root via _root.scope.setNav(item.id).
var items = [
  { id: 'home',    label: 'Home' },
  { id: 'about',   label: 'About' },
  { id: 'work',    label: 'Work' },
  { id: 'contact', label: 'Contact' },
];
var rowW = 160, rowH = 32, gap = 6;

for (var i = 0; i < items.length; i++) {
  var item = items[i];
  var y = i * (rowH + gap);

  // Button background — rect with rounded corners.
  var bg = _this.createRect({
    x: 0, y: y,
    width: rowW, height: rowH,
    fill: '#2E9BFA',
    cornerRadius: 4,
  });

  // Label on top of the bg. Positioned inside with padding.
  _this.createText({
    x: 12, y: y + 8,
    text: item.label,
    fontSize: 14,
    fontWeight: 500,
    fill: '#0e0e0e',
  });

  // Wire the click handler. IIFE captures item.id by value so each
  // handler sees its own id rather than the loop's last value.
  if (bg) {
    (function (id) {
      bg.on('click', function () {
        if (_root.scope && typeof _root.scope.setNav === 'function') {
          _root.scope.setNav(id);
        } else {
          console.warn('[nav] _root.scope.setNav is not defined yet');
        }
      });
    })(item.id);
  }
}
`

// --- nav child symbol ----------------------------------------------------
// Nothing on the stage at rest — the frame-1 script paints everything.
// Needs a non-actions layer so the create* primitives have a place to
// land transient nodes (they pick the first non-actions layer by default).

const navSymbol = {
  id: 'navSym01',
  name: 'nav',
  type: 'MovieClip',
  fps: 24,
  totalFrames: 1,
  stage: { width: 200, height: 260 },
  layers: [
    {
      id: 'navLayAct',
      name: 'Actions',
      kind: 'actions',
      visible: true,
      locked: false,
      spans: [
        { type: 'keyframe', id: 'navKfAct1', start: 1, length: 1, nodes: [] },
        { type: 'script',   id: 'navScSetup', start: 1, length: 1, source: NAV_SCRIPT },
      ],
    },
    {
      id: 'navLayCanvas',
      name: 'Canvas',
      kind: 'normal',
      visible: true,
      locked: false,
      spans: [
        { type: 'keyframe', id: 'navKfCanvas1', start: 1, length: 1, nodes: [] },
      ],
    },
  ],
}

// --- root symbol ---------------------------------------------------------

const rootSymbol = {
  id: 'navMain001',
  name: 'MainTimeline',
  type: 'MovieClip',
  fps: 24,
  totalFrames: 1,
  layers: [
    {
      id: 'rootLayAct',
      name: 'Actions',
      kind: 'actions',
      visible: true,
      locked: false,
      spans: [
        { type: 'keyframe', id: 'rootKfAct1', start: 1, length: 1, nodes: [] },
        { type: 'script',   id: 'rootScSet',  start: 1, length: 1, source: ROOT_SCRIPT },
      ],
    },
    {
      id: 'rootLayUI',
      name: 'UI',
      kind: 'normal',
      visible: true,
      locked: false,
      spans: [
        {
          type: 'keyframe',
          id: 'rootKfUI1',
          start: 1,
          length: 1,
          nodes: [
            {
              kind: 'text',
              id: 'rootTxt001',
              instanceName: 'heading',
              transform: { ...IDENTITY, x: 280, y: 40 },
              text: 'Nav demo',
              fontSize: 32,
              fontFamily: 'Inter',
              fontWeight: 700,
              fill: '#0e0e0e',
              bounds: { x: 0, y: 0, width: 220, height: 42 },
            },
            {
              kind: 'text',
              id: 'rootOut001',
              instanceName: 'output',
              transform: { ...IDENTITY, x: 280, y: 90 },
              text: 'Click a nav item',
              fontSize: 16,
              fontFamily: 'Inter',
              fontWeight: 400,
              fill: '#5a5930',
              bounds: { x: 0, y: 0, width: 320, height: 24 },
            },
            {
              kind: 'instance',
              id: 'rootNav001',
              instanceName: 'nav',
              symbolId: navSymbol.id,
              transform: { ...IDENTITY, x: 60, y: 60 },
              bounds: { x: 0, y: 0, width: navSymbol.stage.width, height: navSymbol.stage.height },
            },
          ],
        },
      ],
    },
  ],
}

// --- document ------------------------------------------------------------

const doc = {
  version: 1,
  name: 'nav-example',
  stage: { width: 720, height: 450, background: '#ffffff', fps: 24 },
  symbols: {
    [rootSymbol.id]: rootSymbol,
    [navSymbol.id]:  navSymbol,
  },
  assets: {},
  rootSymbolId: rootSymbol.id,
  settings: {},
}

const manifest = {
  version: 1,
  createdWith: 'Flash2026 0.1.0',
  savedAt: new Date().toISOString(),
}

const zipped = zipSync({
  'manifest.json': strToU8(JSON.stringify(manifest, null, 2)),
  'movie.json':    strToU8(JSON.stringify(doc, null, 2)),
}, { level: 6 })

const out = resolve(__dirname, 'nav-example.nj')
writeFileSync(out, zipped)
console.log('wrote', out, '—', zipped.length, 'bytes')
