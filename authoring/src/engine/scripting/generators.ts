/**
 * Procedural-generation snippet registry.
 *
 * Each entry is a ready-to-insert Monaco snippet using the standard
 * tab-stop syntax (`${1:default}`, `${2:default}`, …). ScriptPanel
 * exposes these via a "+" menu; picking one calls Monaco's
 * SnippetController2 with the template string so the cursor lands on
 * the first tab stop after insertion and the user can tab through
 * the numeric parameters.
 *
 * Philosophy: generators are one-shot code scaffolds, not live
 * objects. Once inserted, the code is fully editable and owns itself
 * — there is no round-trip back into the generator. If the user
 * wants to tweak later, they edit the numbers or re-insert a fresh
 * copy. This matches "scripts are the source of truth for procedural
 * behaviour" without introducing a new data-model node kind.
 *
 * Targets: the first tab stop is typically an `instanceName` — users
 * must have named a node via the Inspector ("Name" field on shape /
 * text / bitmap / instance) before a cloner can find it via
 * `_this.exposed.<name>`. If there's no target yet, the snippet still
 * inserts — the user sees "myShape" as the placeholder and can
 * correct it after naming something.
 *
 * Why snippet-string rather than a template function: snippet-string
 * means Monaco's tab-stop navigation works out-of-the-box. Adding a
 * compile step would force us to implement our own tab-stop parser.
 */

export interface Generator {
  id: string
  label: string
  /** Short tagline shown in the picker — keep it < 60 chars. */
  description: string
  /** Monaco snippet. `${N:default}` marks tab stops. `$0` marks the
      final cursor landing. Newlines are preserved verbatim. */
  snippet: string
}

/**
 * Shared header comment on every generator — a breadcrumb for the
 * user reading back their own code and a hint that this block came
 * from the "+" menu. `$BLOCK_COMMENT_START` / `END` isn't used here
 * because Monaco treats `//` snippets fine for JavaScript.
 */
const BANNER = (name: string) =>
  `// ${name} — inserted from Script > + menu. Edit freely.\n`

export const GENERATORS: Generator[] = [
  {
    id: 'grid',
    label: 'Grid cloner',
    description: 'Clone a named shape into a rows × cols grid',
    snippet:
      BANNER('Grid cloner') +
      `var target = _this.exposed.\${1:myShape};
var rows = \${2:4}, cols = \${3:5}, spacing = \${4:40};
for (var r = 0; r < rows; r++) {
  for (var c = 0; c < cols; c++) {
    target.duplicate({
      x: c * spacing,
      y: r * spacing,
    });
  }
}
\$0`,
  },

  {
    id: 'radial',
    label: 'Radial cloner',
    description: 'Clone around a center point in a circle',
    snippet:
      BANNER('Radial cloner') +
      `var target = _this.exposed.\${1:myShape};
var count = \${2:12};
var cx = \${3:360}, cy = \${4:225}, radius = \${5:120};
for (var i = 0; i < count; i++) {
  var a = (i / count) * Math.PI * 2;
  target.duplicate({
    x: cx + Math.cos(a) * radius,
    y: cy + Math.sin(a) * radius,
    rotation: a,
  });
}
\$0`,
  },

  {
    id: 'line',
    label: 'Line cloner',
    description: 'Clone evenly along a vector from start to end',
    snippet:
      BANNER('Line cloner') +
      `var target = _this.exposed.\${1:myShape};
var count = \${2:10};
var startX = \${3:40},  startY = \${4:100};
var endX   = \${5:680}, endY   = \${6:100};
for (var i = 0; i < count; i++) {
  var t = count === 1 ? 0 : i / (count - 1);
  target.duplicate({
    x: startX + (endX - startX) * t,
    y: startY + (endY - startY) * t,
  });
}
\$0`,
  },

  {
    id: 'scatter',
    label: 'Random scatter',
    description: 'Clone randomly inside a bounding rectangle',
    snippet:
      BANNER('Random scatter') +
      `var target = _this.exposed.\${1:myShape};
var count = \${2:30};
var minX = \${3:0}, minY = \${4:0};
var maxX = \${5:720}, maxY = \${6:450};
for (var i = 0; i < count; i++) {
  target.duplicate({
    x: minX + Math.random() * (maxX - minX),
    y: minY + Math.random() * (maxY - minY),
    rotation: Math.random() * Math.PI * 2,
  });
}
\$0`,
  },

  {
    id: 'wiggle',
    label: 'Wiggle on tick',
    description: 'Jitter a named shape\'s x/y every frame',
    snippet:
      BANNER('Wiggle on tick') +
      `var target = _this.exposed.\${1:myShape};
var amplitude = \${2:10};
var speed = \${3:0.05};
// Cache the rest position so wiggle is additive, not drifting.
var baseX = target.x, baseY = target.y;
_this.scope.t = _this.scope.t || 0;
_this.on('enterFrame', function () {
  _this.scope.t += speed;
  target.x = baseX + Math.sin(_this.scope.t) * amplitude;
  target.y = baseY + Math.cos(_this.scope.t * 1.3) * amplitude;
});
\$0`,
  },

  {
    id: 'spin',
    label: 'Continuous rotate',
    description: 'Spin a named shape at N degrees per frame',
    snippet:
      BANNER('Continuous rotate') +
      `var target = _this.exposed.\${1:myShape};
var degPerFrame = \${2:2};
_this.on('enterFrame', function () {
  target.rotation += degPerFrame * Math.PI / 180;
});
\$0`,
  },

  {
    id: 'emitter',
    label: 'Particle emitter',
    description: 'Spawn short-lived clones with velocity + fade',
    snippet:
      BANNER('Particle emitter') +
      `var target = _this.exposed.\${1:myShape};
var rateMs = \${2:100};          // spawn interval
var lifeMs = \${3:1200};         // per-particle lifetime
var originX = \${4:360}, originY = \${5:420};
setInterval(function () {
  // Random upward cone; tune speed + angleSpread to taste.
  var speed = 2 + Math.random() * 3;
  var angle = -Math.PI / 2 + (Math.random() - 0.5) * 0.8;
  var vx = Math.cos(angle) * speed;
  var vy = Math.sin(angle) * speed;
  var p = target.duplicate({ x: originX, y: originY, alpha: 1 });
  if (!p) return;
  var steps = Math.max(1, Math.ceil(lifeMs / 16));
  var step = 0;
  var id = setInterval(function () {
    step++;
    p.x += vx;
    p.y += vy;
    p.alpha = 1 - step / steps;
    if (step >= steps) {
      clearInterval(id);
      p.remove();
    }
  }, 16);
}, rateMs);
\$0`,
  },
]
