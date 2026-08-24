/**
 * Self-contained runtime JavaScript, delivered as a single string.
 *
 * This runs INSIDE the exported HTML document, not in the authoring
 * app. It re-implements the minimum of the authoring engine needed
 * to play a `.nj` document:
 *
 *   - PixiJS via `window.PIXI` (loaded from CDN as a UMD script)
 *   - Timeline resolver (tween-aware)
 *   - Shape + Text drawing
 *   - rAF playhead loop with loop-on-end
 *   - Script runtime (stop/play/goto + self.exposed.<name>.on('click'))
 *   - Pointer-event dispatch for script click handlers
 *
 * The authoring and exported rendering paths are intentionally kept in
 * sync by convention — whenever an authoring rendering rule changes
 * (new node kind, new easing, new span type), update this template.
 *
 * Deliberately not supported yet: P5Sketch, audio spans, video spans,
 * SymbolInstance (these aren't in the authoring runtime either).
 */
export const RUNTIME_TEMPLATE = /* javascript */ `
(async function () {
  'use strict';

  var doc = window.__FLASH2026_DOC__;
  if (!doc) { console.error('[flash2026] no document'); return; }
  if (!window.PIXI) { console.error('[flash2026] PIXI not loaded'); return; }

  var PIXI_NS = window.PIXI;
  var Application = PIXI_NS.Application;
  var Container = PIXI_NS.Container;
  var Graphics = PIXI_NS.Graphics;
  var Text = PIXI_NS.Text;
  var TextStyle = PIXI_NS.TextStyle;
  var Sprite = PIXI_NS.Sprite;
  var Rectangle = PIXI_NS.Rectangle;
  var Assets = PIXI_NS.Assets;
  var BlurFilter = PIXI_NS.BlurFilter;
  // pixi-filters ships as window.filters (UMD) — fall back gracefully.
  var PIXI_FX = window.filters || window.PixiFilters || {};

  function __parseHex(css) {
    if (!css) return 0;
    var s = String(css).replace(/^#/, '');
    if (s.length === 3) s = s.split('').map(function (c) { return c + c; }).join('');
    if (s.length === 8) s = s.slice(0, 6);
    var n = parseInt(s, 16);
    return isFinite(n) ? n : 0;
  }
  function buildFilters(effects) {
    if (!effects || effects.length === 0) return null;
    var out = [];
    for (var i = 0; i < effects.length; i++) {
      var fx = effects[i];
      try {
        if (fx.kind === 'blur') {
          out.push(new BlurFilter({ strength: Math.max(0, fx.strength), quality: Math.max(1, Math.min(8, fx.quality || 4)) }));
        } else if (fx.kind === 'shadow' && PIXI_FX.DropShadowFilter) {
          out.push(new PIXI_FX.DropShadowFilter({
            color: __parseHex(fx.color),
            offset: { x: fx.offsetX, y: fx.offsetY },
            blur: Math.max(0, fx.blur),
            alpha: Math.max(0, Math.min(1, fx.alpha)),
          }));
        } else if (fx.kind === 'glow' && PIXI_FX.GlowFilter) {
          out.push(new PIXI_FX.GlowFilter({
            color: __parseHex(fx.color),
            distance: Math.max(0, fx.strength),
            outerStrength: Math.max(0, Math.min(1, fx.alpha)) * 4,
            innerStrength: 0,
            quality: 0.2,
          }));
        } else if (fx.kind === 'innerShadow' && PIXI_FX.GlowFilter) {
          out.push(new PIXI_FX.GlowFilter({
            color: __parseHex(fx.color),
            distance: Math.max(0, fx.blur),
            outerStrength: 0,
            innerStrength: Math.max(0, Math.min(1, fx.alpha)) * 4,
            quality: 0.2,
          }));
        }
      } catch (e) { console.warn('[flash2026] effect build failed', fx, e); }
    }
    return out.length === 0 ? null : out;
  }

  // ── Easings (Penner, public domain) ──────────────────────────────
  var E = {
    linear: function (t) { return t; },
    easeInQuad:    function (t) { return t * t; },
    easeOutQuad:   function (t) { return t * (2 - t); },
    easeInOutQuad: function (t) { return t < .5 ? 2 * t * t : -1 + (4 - 2 * t) * t; },
    easeInCubic:   function (t) { return t * t * t; },
    easeOutCubic:  function (t) { return (--t) * t * t + 1; },
    easeInOutCubic:function (t) { return t < .5 ? 4 * t * t * t : (t - 1) * (2 * t - 2) * (2 * t - 2) + 1; },
    easeInQuart:   function (t) { return t * t * t * t; },
    easeOutQuart:  function (t) { return 1 - (--t) * t * t * t; },
    easeInOutQuart:function (t) { return t < .5 ? 8 * t * t * t * t : 1 - 8 * (--t) * t * t * t; },
  };
  var bezierCache = {};
  function makeBezier(x1, y1, x2, y2) {
    var key = x1 + ',' + y1 + ',' + x2 + ',' + y2;
    if (bezierCache[key]) return bezierCache[key];
    function A(a, b) { return 1 - 3 * b + 3 * a; }
    function B(a, b) { return 3 * b - 6 * a; }
    function C(a)    { return 3 * a; }
    function calc(t, a, b) { return ((A(a, b) * t + B(a, b)) * t + C(a)) * t; }
    function slope(t, a, b){ return 3 * A(a, b) * t * t + 2 * B(a, b) * t + C(a); }
    function solveX(x) {
      var t = x;
      for (var i = 0; i < 8; i++) {
        var s = slope(t, x1, x2);
        if (s === 0) return t;
        t -= (calc(t, x1, x2) - x) / s;
      }
      return t;
    }
    var fn = function (t) {
      if (t <= 0) return 0;
      if (t >= 1) return 1;
      return calc(solveX(t), y1, y2);
    };
    bezierCache[key] = fn;
    return fn;
  }
  function parseBezier(id) {
    var m = /^bezier\(\s*([^,]+)\s*,\s*([^,]+)\s*,\s*([^,]+)\s*,\s*([^)]+)\s*\)$/.exec(id);
    if (!m) return null;
    var n = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
    for (var i = 0; i < 4; i++) if (!isFinite(n[i])) return null;
    return n;
  }
  function ease(id, t) {
    var c = Math.max(0, Math.min(1, t));
    if (E[id]) return E[id](c);
    var bez = parseBezier(id);
    if (bez) return makeBezier(bez[0], bez[1], bez[2], bez[3])(c);
    return c;
  }

  // ── Transform interpolation ──────────────────────────────────────
  function lerp(a, b, t) { return a + (b - a) * t; }
  function lerpAngle(a, b, t) {
    var TAU = Math.PI * 2;
    var diff = ((b - a) % TAU + TAU) % TAU;
    if (diff > Math.PI) diff -= TAU;
    return a + diff * t;
  }
  function interpTransform(a, b, t, easeId) {
    var k = ease(easeId || 'linear', t);
    return {
      x: lerp(a.x, b.x, k),
      y: lerp(a.y, b.y, k),
      scaleX: lerp(a.scaleX, b.scaleX, k),
      scaleY: lerp(a.scaleY, b.scaleY, k),
      rotation: lerpAngle(a.rotation, b.rotation, k),
      skewX: lerpAngle(a.skewX || 0, b.skewX || 0, k),
      skewY: lerpAngle(a.skewY || 0, b.skewY || 0, k),
      alpha: lerp(a.alpha, b.alpha, k),
      visible: k < 1 ? a.visible : b.visible,
    };
  }

  // ── Structural lerps (colors + optional numerics + axis maps) ──
  function __parseRgba(s) {
    if (!s || s.charAt(0) !== '#') return null;
    var hex = s.slice(1);
    if (hex.length === 3) hex = hex.split('').map(function (c) { return c + c; }).join('');
    if (hex.length === 6) hex += 'ff';
    if (hex.length !== 8) return null;
    var r = parseInt(hex.slice(0,2), 16);
    var g = parseInt(hex.slice(2,4), 16);
    var b = parseInt(hex.slice(4,6), 16);
    var a = parseInt(hex.slice(6,8), 16);
    if (isNaN(r) || isNaN(g) || isNaN(b) || isNaN(a)) return null;
    return { r: r, g: g, b: b, a: a };
  }
  function __hex2(n) {
    n = Math.max(0, Math.min(255, Math.round(n)));
    var s = n.toString(16);
    return s.length === 1 ? '0' + s : s;
  }
  function lerpColor(a, b, t) {
    if (a == null && b == null) return null;
    if (a == null || b == null) return t < 0.5 ? a : b;
    var pa = __parseRgba(a), pb = __parseRgba(b);
    if (!pa || !pb) return t < 0.5 ? a : b;
    var r = lerp(pa.r, pb.r, t), g = lerp(pa.g, pb.g, t), bl = lerp(pa.b, pb.b, t), al = lerp(pa.a, pb.a, t);
    var hex = '#' + __hex2(r) + __hex2(g) + __hex2(bl);
    return al >= 254.5 ? hex : hex + __hex2(al);
  }
  function lerpMaybe(a, b, t, fb) {
    if (a === undefined && b === undefined) return undefined;
    if (fb === undefined) fb = 0;
    return lerp(a === undefined ? fb : a, b === undefined ? fb : b, t);
  }
  function lerpAxisMap(a, b, t) {
    if (!a && !b) return undefined;
    var out = {};
    var k;
    if (a) for (k in a) out[k] = (b && k in b) ? lerp(a[k], b[k], t) : a[k];
    if (b) for (k in b) if (!(k in out)) out[k] = b[k];
    return out;
  }
  function lerpBounds(a, b, t) {
    if (!a && !b) return undefined;
    if (!a || !b) return a || b;
    return {
      x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t),
      width: lerp(a.width, b.width, t), height: lerp(a.height, b.height, t),
    };
  }

  /** Extension of interpTransform: blend every numeric Inspector prop
      per node kind, plus fill/stroke colors. Structural props that
      don't blend (text content, path d, effect arrays, gradients)
      fall through to the 'from' side until t ≥ 1. */
  function interpNode(a, b, t, easeId) {
    var k = ease(easeId || 'linear', t);
    var tr = interpTransform(a.transform, b.transform, t, easeId);
    if (a.kind !== b.kind) return t < 1 ? a : b;
    if (a.kind === 'shape') {
      return Object.assign({}, a, {
        transform: tr,
        fill: lerpColor(a.fill, b.fill, k),
        stroke: lerpColor(a.stroke, b.stroke, k),
        strokeWidth: lerp(a.strokeWidth || 0, b.strokeWidth || 0, k),
        cornerRadius: lerpMaybe(a.cornerRadius, b.cornerRadius, k, 0),
      });
    }
    if (a.kind === 'text') {
      return Object.assign({}, a, {
        transform: tr,
        text: k < 1 ? a.text : b.text,
        fill: lerpColor(a.fill, b.fill, k) || a.fill,
        fontSize: lerp(a.fontSize, b.fontSize, k),
        fontWeight: lerpMaybe(a.fontWeight, b.fontWeight, k, 400),
        lineHeight: lerpMaybe(a.lineHeight, b.lineHeight, k, 1.2),
        letterSpacing: lerpMaybe(a.letterSpacing, b.letterSpacing, k, 0),
        fontVariationSettings: lerpAxisMap(a.fontVariationSettings, b.fontVariationSettings, k),
      });
    }
    if (a.kind === 'bitmap') {
      return Object.assign({}, a, {
        transform: tr,
        cornerRadius: lerpMaybe(a.cornerRadius, b.cornerRadius, k, 0),
        crop: lerpBounds(a.crop, b.crop, k),
      });
    }
    if (a.kind === 'video') {
      return Object.assign({}, a, {
        transform: tr,
        cornerRadius: lerpMaybe(a.cornerRadius, b.cornerRadius, k, 0),
        volume: lerpMaybe(a.volume, b.volume, k, 1),
      });
    }
    return Object.assign({}, a, { transform: tr });
  }

  // ── Resolver ─────────────────────────────────────────────────────
  function findCoveringKeyframe(spans, frame) {
    var best = null;
    for (var i = 0; i < spans.length; i++) {
      var s = spans[i];
      if (s.type !== 'keyframe') continue;
      if (frame >= s.start && frame < s.start + s.length) {
        if (!best || s.start > best.start) best = s;
      }
    }
    return best;
  }
  function findCoveringTween(spans, frame) {
    for (var i = 0; i < spans.length; i++) {
      var s = spans[i];
      if (s.type !== 'tween') continue;
      if (frame >= s.start && frame < s.start + s.length) return s;
    }
    return null;
  }
  function kfById(spans, id) {
    for (var i = 0; i < spans.length; i++) {
      if (spans[i].id === id && spans[i].type === 'keyframe') return spans[i];
    }
    return null;
  }
  /** Flatten a spans array into the nodes visible at a given frame.
      Shared between the main draw and applyLayerMasks. */
  function resolveLayer(layer, frame) {
    if (!layer.visible) return [];
    var tween = findCoveringTween(layer.spans, frame);
    if (tween) {
      var from = kfById(layer.spans, tween.fromKeyframeId);
      var to   = kfById(layer.spans, tween.toKeyframeId);
      if (from && to) {
        var rawT = (frame - tween.start) / Math.max(1, tween.length - 1);
        var t = Math.max(0, Math.min(1, rawT));
        var fromMap = {}, toMap = {}, ids = {};
        for (var i = 0; i < from.nodes.length; i++) { fromMap[from.nodes[i].id] = from.nodes[i]; ids[from.nodes[i].id] = true; }
        for (var j = 0; j < to.nodes.length;   j++) { toMap[to.nodes[j].id]     = to.nodes[j];     ids[to.nodes[j].id]     = true; }
        var out = [];
        for (var id in ids) {
          var a = fromMap[id], b = toMap[id];
          if (a && b) {
            out.push(interpNode(a, b, t, tween.ease));
          } else if (a) out.push(a);
          else if (b)  out.push(b);
        }
        return out;
      }
    }
    var kf = findCoveringKeyframe(layer.spans, frame);
    return kf ? kf.nodes : [];
  }

  // ── Runtime state (overrides, listeners, compiled scripts) ──────
  var overrides = {};        // nodeId -> partial Transform
  var textOverrides = {};    // nodeId -> partial TextNode (text/fontSize/...)
  var transientNodes = {};   // nodeId -> { layerId, node }  (proxy.duplicate)
  var nodeListeners = {};    // nodeId -> event -> [fn]
  var movieListeners = {};   // event -> [fn]  (MovieClip-level: enterFrame)
  var compiledCache = {};    // spanId -> { source, fn }
  var spanListeners = {};    // spanId -> [{nodeId, event, fn} | {movie,event,fn}]
  var executingSpanId = null;
  var lastFiredFrame = -1;
  var globals = {};

  function cloneRandomId() {
    return 'c' + Math.random().toString(36).slice(2, 10);
  }
  function duplicateNode(sourceId, patch) {
    // Find source on transient map first (clone-of-clone), then the doc.
    var src = null;
    var layerId = null;
    if (transientNodes[sourceId]) {
      src = transientNodes[sourceId].node;
      layerId = transientNodes[sourceId].layerId;
    } else {
      var sym = doc.symbols[doc.rootSymbolId];
      if (sym) outer: for (var i = 0; i < sym.layers.length; i++) {
        var layer = sym.layers[i];
        for (var j = 0; j < layer.spans.length; j++) {
          var sp = layer.spans[j];
          if (sp.type !== 'keyframe') continue;
          for (var k = 0; k < sp.nodes.length; k++) {
            if (sp.nodes[k].id === sourceId) {
              src = sp.nodes[k]; layerId = layer.id; break outer;
            }
          }
        }
      }
    }
    if (!src) return null;
    var nid = cloneRandomId();
    // Auto-route transform keys (x/y/scaleX/...) from the patch into
    // clone.transform so duplicate({ x: 100 }) actually moves the
    // clone. Other keys (text / fontSize / fill / etc) go on top.
    var TRANSFORM_KEYS = { x: 1, y: 1, scaleX: 1, scaleY: 1, rotation: 1, skewX: 1, skewY: 1, alpha: 1, visible: 1 };
    var patchTr = {};
    var patchRest = {};
    if (patch) {
      for (var kk in patch) {
        if (kk === 'id' || kk === 'kind') continue;
        if (kk === 'transform' && patch[kk] && typeof patch[kk] === 'object') {
          for (var tk in patch[kk]) patchTr[tk] = patch[kk][tk];
          continue;
        }
        if (TRANSFORM_KEYS[kk]) { patchTr[kk] = patch[kk]; continue; }
        patchRest[kk] = patch[kk];
      }
    }
    var clone = Object.assign({}, src, {
      id: nid,
      transform: Object.assign({}, src.transform, patchTr),
      instanceName: undefined,
    }, patchRest);
    transientNodes[nid] = { layerId: layerId, node: clone };
    return nid;
  }

  // ─── Runtime primitive creation ────────────────────────────
  // These mirror the toolbar drawing tools. Each builds a minimal
  // DisplayNode and registers it as a transient (same lifecycle as
  // duplicate() — wiped on stop / gotoAndStop / ⏮). Layer is picked
  // automatically: first non-actions layer of the target symbol.
  function _rectPath(x, y, w, h, r) {
    if (!r || r <= 0) return 'M' + x + ',' + y + ' H' + (x + w) + ' V' + (y + h) + ' H' + x + ' Z';
    var cr = Math.min(r, Math.min(w, h) / 2);
    return 'M' + (x + cr) + ',' + y +
      ' H' + (x + w - cr) + ' A' + cr + ',' + cr + ' 0 0 1 ' + (x + w) + ',' + (y + cr) +
      ' V' + (y + h - cr) + ' A' + cr + ',' + cr + ' 0 0 1 ' + (x + w - cr) + ',' + (y + h) +
      ' H' + (x + cr) + ' A' + cr + ',' + cr + ' 0 0 1 ' + x + ',' + (y + h - cr) +
      ' V' + (y + cr) + ' A' + cr + ',' + cr + ' 0 0 1 ' + (x + cr) + ',' + y + ' Z';
  }
  function _ellipsePath(cx, cy, rx, ry) {
    return 'M' + (cx - rx) + ',' + cy +
      ' A' + rx + ',' + ry + ' 0 1 0 ' + (cx + rx) + ',' + cy +
      ' A' + rx + ',' + ry + ' 0 1 0 ' + (cx - rx) + ',' + cy + ' Z';
  }
  function _linePath(x1, y1, x2, y2) {
    return 'M' + x1 + ',' + y1 + ' L' + x2 + ',' + y2;
  }
  function _pickLayer(symbolId) {
    var sym = doc.symbols[symbolId];
    if (!sym) return null;
    for (var i = 0; i < sym.layers.length; i++) {
      if (sym.layers[i].kind !== 'actions') return sym.layers[i].id;
    }
    return sym.layers[0] && sym.layers[0].id;
  }
  function _registerTransient(node, symbolId) {
    var layerId = _pickLayer(symbolId);
    if (!layerId) return null;
    transientNodes[node.id] = { layerId: layerId, node: node };
    return node.id;
  }
  var _IDENTITY = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, skewX: 0, skewY: 0, alpha: 1, visible: true };
  function _createRect(symbolId, o) {
    var w = Math.max(0, +o.width || 0), h = Math.max(0, +o.height || 0);
    var r = Math.max(0, Math.min(Math.min(w, h) / 2, +o.cornerRadius || 0));
    return _registerTransient({
      kind: 'shape', id: cloneRandomId(),
      transform: Object.assign({}, _IDENTITY, { x: +o.x || 0, y: +o.y || 0 }),
      d: _rectPath(0, 0, w, h, r),
      fill:   o.fill   === null ? null : (o.fill   != null ? o.fill   : '#2E9BFA'),
      stroke: o.stroke === null ? null : (o.stroke != null ? o.stroke : null),
      strokeWidth: +o.strokeWidth || 0,
      bounds: { x: 0, y: 0, width: w, height: h },
      shapeKind: 'rect', cornerRadius: r,
    }, symbolId);
  }
  function _createEllipse(symbolId, o) {
    var w = Math.max(0, +o.width || 0), h = Math.max(0, +o.height || 0);
    return _registerTransient({
      kind: 'shape', id: cloneRandomId(),
      transform: Object.assign({}, _IDENTITY, { x: +o.x || 0, y: +o.y || 0 }),
      d: _ellipsePath(w / 2, h / 2, w / 2, h / 2),
      fill:   o.fill   === null ? null : (o.fill   != null ? o.fill   : '#2E9BFA'),
      stroke: o.stroke === null ? null : (o.stroke != null ? o.stroke : null),
      strokeWidth: +o.strokeWidth || 0,
      bounds: { x: 0, y: 0, width: w, height: h },
      shapeKind: 'ellipse',
    }, symbolId);
  }
  function _createLine(symbolId, o) {
    var x1 = +o.x1 || 0, y1 = +o.y1 || 0, x2 = +o.x2 || 0, y2 = +o.y2 || 0;
    var minX = Math.min(x1, x2), minY = Math.min(y1, y2);
    var w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
    return _registerTransient({
      kind: 'shape', id: cloneRandomId(),
      transform: Object.assign({}, _IDENTITY, { x: minX, y: minY }),
      d: _linePath(x1 - minX, y1 - minY, x2 - minX, y2 - minY),
      fill: null,
      stroke: o.stroke != null ? o.stroke : '#0e0e0e',
      strokeWidth: Math.max(1, +o.strokeWidth || 1),
      bounds: { x: 0, y: 0, width: w, height: h },
      shapeKind: 'polyline',
    }, symbolId);
  }
  function _createPath(symbolId, o) {
    return _registerTransient({
      kind: 'shape', id: cloneRandomId(),
      transform: Object.assign({}, _IDENTITY, { x: +o.x || 0, y: +o.y || 0 }),
      d: String(o.d || ''),
      fill:   o.fill   === null ? null : (o.fill   != null ? o.fill   : '#2E9BFA'),
      stroke: o.stroke === null ? null : (o.stroke != null ? o.stroke : null),
      strokeWidth: +o.strokeWidth || 0,
      bounds: o.bounds || { x: 0, y: 0, width: 0, height: 0 },
      shapeKind: 'polyline',
    }, symbolId);
  }
  function _createText(symbolId, o) {
    // Published runtime can't re-measure text; seed coarse bounds and
    // let the Pixi Text auto-layout handle actual glyph extents.
    var fontSize = +o.fontSize || 24;
    var text = String(o.text != null ? o.text : '');
    return _registerTransient({
      kind: 'text', id: cloneRandomId(),
      transform: Object.assign({}, _IDENTITY, { x: +o.x || 0, y: +o.y || 0 }),
      text: text,
      fontSize: fontSize,
      fontFamily: String(o.fontFamily || 'Inter'),
      fontWeight: +o.fontWeight || 400,
      fill: String(o.fill || '#0e0e0e'),
      bounds: { x: 0, y: 0, width: Math.max(40, text.length * fontSize * 0.55), height: fontSize * 1.3 },
    }, symbolId);
  }

  function removeTransientNode(nid) {
    if (!transientNodes[nid]) {
      console.warn('[flash2026] remove(): ' + nid + ' is not a transient clone — authored nodes cannot be removed at runtime.');
      return false;
    }
    delete transientNodes[nid];
    if (overrides[nid])     delete overrides[nid];
    if (textOverrides[nid]) delete textOverrides[nid];
    if (nodeListeners[nid]) delete nodeListeners[nid];
    return true;
  }

  // Runtime-tracked timers. Scripts call the wrapped setInterval /
  // setTimeout injected at compile time; we keep their IDs here so a
  // self.stop() halts them instead of letting them fire forever.
  var intervals = {};   // id -> true
  var timeouts  = {};
  function scriptSetInterval(fn, ms) {
    var id = window.setInterval(function () {
      try { fn(); } catch (e) { console.warn('[flash2026] setInterval handler error', e); }
    }, ms);
    intervals[id] = true;
    return id;
  }
  function scriptClearInterval(id) {
    if (intervals[id]) { delete intervals[id]; window.clearInterval(id); }
  }
  function scriptSetTimeout(fn, ms) {
    var id = window.setTimeout(function () {
      delete timeouts[id];
      try { fn(); } catch (e) { console.warn('[flash2026] setTimeout handler error', e); }
    }, ms);
    timeouts[id] = true;
    return id;
  }
  function scriptClearTimeout(id) {
    if (timeouts[id]) { delete timeouts[id]; window.clearTimeout(id); }
  }
  function clearAllTimers() {
    for (var k in intervals) window.clearInterval(Number(k));
    for (var k2 in timeouts)  window.clearTimeout(Number(k2));
    intervals = {}; timeouts = {};
  }
  function clearTransientNodes() { transientNodes = {}; }

  // Script-exposed font loader. Same API as authoring: loadFont(family, url, [descriptors]).
  var loadedFonts = {};
  function scriptLoadFont(family, url, descriptors) {
    var key = family + '|' + url;
    if (loadedFonts[key]) return loadedFonts[key].loaded.then(function () { return loadedFonts[key]; });
    if (typeof FontFace === 'undefined' || !document.fonts) {
      return Promise.reject(new Error('FontFace API not available'));
    }
    var src = /^url\\(/.test(url) ? url : 'url(' + JSON.stringify(url) + ')';
    var face = new FontFace(family, src, descriptors || {});
    loadedFonts[key] = face;
    document.fonts.add(face);
    return face.load().then(function (loaded) {
      console.log('[flash2026] loaded font "' + family + '" from ' + url);
      return loaded;
    }).catch(function (err) {
      console.warn('[flash2026] loadFont failed for "' + family + '"', err);
      throw err;
    });
  }

  function clearSpanListeners(spanId) {
    var list = spanListeners[spanId];
    if (!list) return;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      var bucket;
      if (e.movie) {
        bucket = movieListeners[e.event];
      } else {
        bucket = (nodeListeners[e.nodeId] || {})[e.event];
      }
      if (bucket) {
        var idx = bucket.indexOf(e.fn);
        if (idx !== -1) bucket.splice(idx, 1);
      }
    }
    spanListeners[spanId] = null;
  }

  function splitHex(paint) {
    if (!paint) return { color: 'none', opacity: 0 };
    if (paint.charAt && paint.charAt(0) === '#' && paint.length === 9) {
      var a = parseInt(paint.slice(7, 9), 16);
      return { color: paint.slice(0, 7), opacity: isFinite(a) ? a / 255 : 1 };
    }
    return { color: paint, opacity: 1 };
  }
  function applyOverride(node) {
    var ov  = overrides[node.id];
    var tex = textOverrides[node.id];
    if (!ov && !tex) return node;
    var next = node;
    if (ov)  next = Object.assign({}, next, { transform: Object.assign({}, next.transform, ov) });
    if (tex && next.kind === 'text') next = Object.assign({}, next, tex);
    return next;
  }

  // ── Exposed child + DisplayObject proxy ──────────────────────────
  function findNodeById(id) {
    var sym = doc.symbols[doc.rootSymbolId];
    if (!sym) return null;
    var f = Math.floor(playhead);
    for (var i = 0; i < sym.layers.length; i++) {
      var resolved = resolveLayer(sym.layers[i], f);
      for (var j = 0; j < resolved.length; j++) {
        if (resolved[j].id === id) return resolved[j];
      }
    }
    return null;
  }
  function makeDisplayProxy(nodeId) {
    var props = ['x','y','scaleX','scaleY','rotation','alpha','visible'];
    var p = {};
    props.forEach(function (k) {
      Object.defineProperty(p, k, {
        get: function () {
          var n = findNodeById(nodeId);
          return n ? n.transform[k] : undefined;
        },
        set: function (v) {
          var cur = overrides[nodeId] || {};
          cur[k] = v; overrides[nodeId] = cur;
        },
      });
    });
    // Text-node props: read from the doc (falling back through text
    // override), write into textOverrides. Harmless on shapes — the
    // applyOverride path only merges textOverrides onto text nodes.
    var textProps = ['text','fontSize','fontFamily','fontWeight','fill'];
    textProps.forEach(function (k) {
      Object.defineProperty(p, k, {
        get: function () {
          var ov = textOverrides[nodeId];
          if (ov && ov[k] !== undefined) return ov[k];
          var n = findNodeById(nodeId);
          return n ? n[k] : undefined;
        },
        set: function (v) {
          var cur = textOverrides[nodeId] || {};
          cur[k] = v; textOverrides[nodeId] = cur;
        },
      });
    });
    p.on = function (evt, fn) {
      if (typeof fn !== 'function') return;
      nodeListeners[nodeId] = nodeListeners[nodeId] || {};
      nodeListeners[nodeId][evt] = nodeListeners[nodeId][evt] || [];
      nodeListeners[nodeId][evt].push(fn);
      if (executingSpanId) {
        spanListeners[executingSpanId] = spanListeners[executingSpanId] || [];
        spanListeners[executingSpanId].push({ nodeId: nodeId, event: evt, fn: fn });
      }
    };
    p.off = function (evt, fn) {
      var list = (nodeListeners[nodeId] || {})[evt];
      if (!list) return;
      var idx = list.indexOf(fn);
      if (idx !== -1) list.splice(idx, 1);
    };
    p.duplicate = function (patch) {
      var nid = duplicateNode(nodeId, patch);
      if (!nid) return undefined;
      return makeDisplayProxy(nid);
    };
    p.remove = function () { return removeTransientNode(nodeId); };
    return p;
  }

  // ── Self (MovieClip) proxy ───────────────────────────────────────
  function resolveFrameLabel(target) {
    if (typeof target === 'number') return Math.max(1, Math.floor(target));
    var sym = doc.symbols[doc.rootSymbolId];
    if (!sym) return 1;
    for (var i = 0; i < sym.layers.length; i++) {
      var spans = sym.layers[i].spans;
      for (var j = 0; j < spans.length; j++) {
        if (spans[j].type === 'keyframe' && spans[j].label === target) return spans[j].start;
      }
    }
    return 1;
  }
  var self_ = {
    // On the root timeline, self.root === self; keeps the API uniform
    // so self.root.gotoAndPlay(...) reads the same on every layer.
    get root() { return self_; },
    get currentFrame() { return Math.floor(playhead); },
    get currentLabel() { return null; },
    get exposed() {
      return new Proxy({}, {
        get: function (_t, name) {
          if (typeof name !== 'string') return undefined;
          var sym = doc.symbols[doc.rootSymbolId];
          if (!sym) return undefined;
          var f = Math.floor(playhead);
          for (var i = 0; i < sym.layers.length; i++) {
            var nodes = resolveLayer(sym.layers[i], f);
            for (var j = 0; j < nodes.length; j++) {
              if (nodes[j].instanceName === name) return makeDisplayProxy(nodes[j].id);
            }
          }
          return undefined;
        },
      });
    },
    scope: {},
    stop:        function () { console.log('[flash2026] stop() — isPlaying → false, frame', Math.floor(playhead)); isPlaying = false; clearAllTimers(); stopAllAudio(); clearTransientNodes(); },
    play:        function () { console.log('[flash2026] play() — isPlaying → true, frame', Math.floor(playhead));  isPlaying = true; lastMs = performance.now(); },
    gotoAndPlay: function (f) { console.log('[flash2026] gotoAndPlay(', f, ')'); playhead = resolveFrameLabel(f); isPlaying = true; lastMs = performance.now(); },
    gotoAndStop: function (f) { console.log('[flash2026] gotoAndStop(', f, ')'); playhead = resolveFrameLabel(f); isPlaying = false; clearAllTimers(); clearTransientNodes(); },
    // MovieClip-level events. Only 'enterFrame' is wired for now —
    // fires once per integer frame advance from tick() below.
    on:  function (evt, fn) {
      if (typeof fn !== 'function') return;
      movieListeners[evt] = movieListeners[evt] || [];
      movieListeners[evt].push(fn);
      if (executingSpanId) {
        spanListeners[executingSpanId] = spanListeners[executingSpanId] || [];
        spanListeners[executingSpanId].push({ movie: true, event: evt, fn: fn });
      }
    },
    off: function (evt, fn) {
      var list = movieListeners[evt];
      if (!list) return;
      var idx = list.indexOf(fn);
      if (idx !== -1) list.splice(idx, 1);
    },
    // Primitive creators — transient, wiped on stop / gotoAndStop / reset.
    createRect:    function (o) { var id = _createRect(doc.rootSymbolId, o || {});    return id ? makeDisplayProxy(id) : undefined; },
    createEllipse: function (o) { var id = _createEllipse(doc.rootSymbolId, o || {}); return id ? makeDisplayProxy(id) : undefined; },
    createLine:    function (o) { var id = _createLine(doc.rootSymbolId, o || {});    return id ? makeDisplayProxy(id) : undefined; },
    createPath:    function (o) { var id = _createPath(doc.rootSymbolId, o || {});    return id ? makeDisplayProxy(id) : undefined; },
    createText:    function (o) { var id = _createText(doc.rootSymbolId, o || {});    return id ? makeDisplayProxy(id) : undefined; },
    // cacheAsBitmap on the root — freezes the main timeline's
    // render. Use with care; the root usually has live tweens.
    cacheAsBitmap: function (on, opts) { _setCacheAsBitmap(null, on, opts); },
    redraw:        function () { _invalidateCache(null); },
  };

  // cacheAsBitmap state — keyed by instanceId ('' or null = root).
  // Script calls route to setCacheAsBitmap; the draw loop reads via
  // _getCacheAsBitmap() for the root + each nested instance.
  var _cacheState = {};
  function _cacheKey(instanceId) { return instanceId == null ? '' : instanceId; }
  function _setCacheAsBitmap(instanceId, on, opts) {
    var key = _cacheKey(instanceId);
    if (!on) { delete _cacheState[key]; return; }
    _cacheState[key] = {
      resolution: Math.max(1, Math.min(4, (opts && opts.resolution) || 2)),
      antialias:  !(opts && opts.antialias === false),
      dirty: true,
    };
  }
  function _invalidateCache(instanceId) {
    var c = _cacheState[_cacheKey(instanceId)];
    if (c) c.dirty = true;
  }
  function _getCacheAsBitmap(instanceId) {
    var c = _cacheState[_cacheKey(instanceId)];
    return c || null;
  }
  // Apply cacheAsTexture / updateCacheTexture / disable to a Pixi
  // container based on the current state for key. Mirrors the
  // authoring pixiStage's post-draw cache block.
  function _applyCacheAsBitmap(container, instanceId) {
    var state = _getCacheAsBitmap(instanceId);
    if (state) {
      if (!container.__cacheOn) {
        try { container.cacheAsTexture({ resolution: state.resolution, antialias: state.antialias }); } catch (e) { /* older Pixi */ }
        container.__cacheOn = true;
      } else if (state.dirty) {
        try { container.updateCacheTexture(); } catch (e) { /* ignore */ }
      }
      if (state.dirty) state.dirty = false;
    } else if (container.__cacheOn) {
      try { container.cacheAsTexture(false); } catch (e) { /* ignore */ }
      container.__cacheOn = false;
    }
  }

  // Audio playback — mirror of authoring runtime. Track HTMLAudioElement
  // instances so self.stop() / clearAllTimers() can halt them.
  var audioEls = {};
  function resolveAudioSrc(src) {
    if (!src) return null;
    if (/^(https?:|data:|blob:|file:)/.test(src)) return src;
    var a = doc.assets && doc.assets[src];
    if (a && a.kind === 'audio') return a.data;
    return src;
  }
  function stopAllAudio() {
    for (var k in audioEls) {
      try { audioEls[k].pause(); audioEls[k].currentTime = 0; } catch (e) {}
    }
    audioEls = {};
  }
  var audio = {
    play: function (src, opts) {
      var url = resolveAudioSrc(src);
      if (!url) return;
      var existing = audioEls[src];
      if (existing) { existing.currentTime = 0; existing.play().catch(function(){}); return; }
      try {
        var el = new Audio(url);
        el.loop = Boolean(opts && opts.loop);
        el.volume = Math.max(0, Math.min(1, (opts && opts.volume) != null ? opts.volume : 1));
        audioEls[src] = el;
        el.play().catch(function (err) { console.warn('[flash2026] audio.play failed', err); });
      } catch (e) { console.warn('[flash2026] audio create failed', e); }
    },
    stop: function (src) {
      var el = audioEls[src];
      if (!el) return;
      try { el.pause(); el.currentTime = 0; } catch (e) {}
      delete audioEls[src];
    },
  };
  var video = { seekAndPlay: function () {}, stop: function () {} };

  function compileScript(src, spanId) {
    try {
      return new Function(
        '_this','_root','self','root','globals','audio','video',
        'stop','play','gotoAndPlay','gotoAndStop',
        'setInterval','clearInterval','setTimeout','clearTimeout',
        'loadFont',
        src
      );
    } catch (e) {
      console.warn('[flash2026] script compile error', spanId, e);
      return function () {};
    }
  }
  function runScript(span) {
    clearSpanListeners(span.id);
    var c = compiledCache[span.id];
    if (!c || c.source !== span.source) {
      c = { source: span.source, fn: compileScript(span.source, span.id) };
      compiledCache[span.id] = c;
    }
    executingSpanId = span.id;
    try {
      // _this and _root are the Flash-style primaries. self / root are
      // silent aliases so pre-rename scripts still run.
      c.fn(
        self_, self_, self_, self_, globals, audio, video,
        function () { self_.stop(); },
        function () { self_.play(); },
        function (f) { self_.gotoAndPlay(f); },
        function (f) { self_.gotoAndStop(f); },
        scriptSetInterval, scriptClearInterval,
        scriptSetTimeout,  scriptClearTimeout,
        scriptLoadFont
      );
    } catch (e) {
      console.warn('[flash2026] script runtime error', span.id, e);
    } finally {
      executingSpanId = null;
    }
  }

  /** Compile + run a script in the context of a specific instance, so
      _this.stop() / _this.play() / _this.currentFrame map to the
      instance's local playhead rather than the root timeline.
      _root is always self_ (the main timeline), giving nested clips
      _root.gotoAndPlay('label') / _root.exposed.bg access. */
  function runNestedScript(span, instanceId, symbolId) {
    clearSpanListeners(span.id);
    var c = compiledCache[span.id];
    if (!c || c.source !== span.source) {
      c = { source: span.source, fn: compileScript(span.source, span.id) };
      compiledCache[span.id] = c;
    }
    var instSelf = makeInstanceSelf(instanceId, symbolId);
    executingSpanId = span.id;
    try {
      c.fn(
        instSelf, self_, instSelf, self_, globals, audio, video,
        function () { instSelf.stop(); },
        function () { instSelf.play(); },
        function (f) { instSelf.gotoAndPlay(f); },
        function (f) { instSelf.gotoAndStop(f); },
        scriptSetInterval, scriptClearInterval,
        scriptSetTimeout,  scriptClearTimeout,
        scriptLoadFont
      );
    } catch (e) {
      console.warn('[flash2026] nested script error', span.id, e);
    } finally {
      executingSpanId = null;
    }
  }

  function makeInstanceSelf(instanceId, symbolId) {
    return {
      // From a nested clip, _this.root is the main timeline — so
      // _this.root.gotoAndPlay('intro') jumps the main playhead
      // while the clip's own _this.play()/_this.stop() stays local.
      get root() { return self_; },
      get currentFrame() {
        var s = instanceState[instanceId];
        return s ? Math.floor(s.playhead) : 1;
      },
      get currentLabel() { return null; },
      // exposed names are resolved against the NESTED symbol so
      // _this.exposed.foo finds children inside the nested timeline
      // rather than the root stage. Scope lookup on the root goes
      // through _root.exposed instead.
      get exposed() {
        return new Proxy({}, {
          get: function (_t, name) {
            if (typeof name !== 'string') return undefined;
            var sym = doc.symbols[symbolId];
            if (!sym) return undefined;
            var st = instanceState[instanceId];
            var localF = st ? Math.floor(st.playhead) : 1;
            for (var i = 0; i < sym.layers.length; i++) {
              var nodes = resolveLayer(sym.layers[i], localF);
              for (var j = 0; j < nodes.length; j++) {
                if (nodes[j].instanceName === name) return makeDisplayProxy(nodes[j].id);
              }
            }
            return undefined;
          },
        });
      },
      scope: {},
      stop: function () { if (instanceState[instanceId]) instanceState[instanceId].isPlaying = false; },
      play: function () { if (instanceState[instanceId]) instanceState[instanceId].isPlaying = true; },
      gotoAndPlay: function (f) {
        var s = instanceState[instanceId]; if (!s) return;
        s.playhead = Math.max(1, Math.floor(f)); s.isPlaying = true; s.lastFiredFrame = -1;
      },
      gotoAndStop: function (f) {
        var s = instanceState[instanceId]; if (!s) return;
        s.playhead = Math.max(1, Math.floor(f)); s.isPlaying = false; s.lastFiredFrame = -1;
      },
      on:  function () {},
      off: function () {},
      // Primitives land on the nested symbol's first normal layer
      // when called from inside a nested clip — keeps the created
      // node local to the clip that spawned it.
      createRect:    function (o) { var id = _createRect(symbolId, o || {});    return id ? makeDisplayProxy(id) : undefined; },
      createEllipse: function (o) { var id = _createEllipse(symbolId, o || {}); return id ? makeDisplayProxy(id) : undefined; },
      createLine:    function (o) { var id = _createLine(symbolId, o || {});    return id ? makeDisplayProxy(id) : undefined; },
      createPath:    function (o) { var id = _createPath(symbolId, o || {});    return id ? makeDisplayProxy(id) : undefined; },
      createText:    function (o) { var id = _createText(symbolId, o || {});    return id ? makeDisplayProxy(id) : undefined; },
      // cacheAsBitmap — freezes this instance's rendered subtree
      // into a Pixi RenderTexture so subsequent frames blit a
      // single sprite instead of re-rendering N children.
      cacheAsBitmap: function (on, opts) { _setCacheAsBitmap(instanceId, on, opts); },
      redraw:        function () { _invalidateCache(instanceId); },
    };
  }

  function fireNestedScriptsAt(instanceId, sym, f) {
    for (var i = 0; i < sym.layers.length; i++) {
      var spans = sym.layers[i].spans;
      for (var j = 0; j < spans.length; j++) {
        var sp = spans[j];
        if (sp.start !== f) continue;
        if (sp.type === 'script') runNestedScript(sp, instanceId, sym.id);
        else if (sp.type === 'audio') audio.play(sp.assetId, { loop: Boolean(sp.loop), volume: sp.volume != null ? sp.volume : 1 });
      }
    }
  }

  function advanceInstancePlayheads(dtFrames) {
    for (var iid in instanceState) {
      var s = instanceState[iid];
      if (!s.isPlaying) continue;
      var sym = doc.symbols[s.symbolId];
      if (!sym) continue;
      var total = Math.max(1, sym.totalFrames);
      var p = s.playhead + dtFrames;
      // Wrap in both directions — parent loop sends a large negative
      // dtFrames and without the lower-bound wrap the instance falls
      // below frame 1 and disappears for a cycle. Fixes testing.md
      // bug "animated symbol disappears after main timeline loops".
      p = 1 + (((p - 1) % total) + total) % total;
      s.playhead = p;
      var fi = Math.floor(p);
      if (fi !== s.lastFiredFrame) {
        fireNestedScriptsAt(iid, sym, fi);
        s.lastFiredFrame = fi;
      }
    }
  }

  function fireScriptsAt(f) {
    var sym = doc.symbols[doc.rootSymbolId];
    if (!sym) return;
    var fired = 0;
    for (var i = 0; i < sym.layers.length; i++) {
      var spans = sym.layers[i].spans;
      for (var j = 0; j < spans.length; j++) {
        var sp = spans[j];
        if (sp.start !== f) continue;
        if (sp.type === 'script') { runScript(sp); fired++; }
        else if (sp.type === 'audio') {
          // Fire-on-crossing audio span — same semantics as a script
          // calling audio.play(assetId).
          audio.play(sp.assetId, { loop: Boolean(sp.loop), volume: sp.volume != null ? sp.volume : 1 });
        }
      }
    }
    if (fired > 0) console.log('[flash2026] fired', fired, 'script(s) at frame', f);
    lastFiredFrame = f;
  }

  // ── Draw ─────────────────────────────────────────────────────────
  // Responsive vs fixed export. In responsive mode the renderer fills
  // the viewport (100vw × 100vh) and anchored nodes re-position on
  // every resize so they stay pinned to their declared edge or centre.
  // Non-anchored nodes stay at their authored coords (implicit
  // top-left anchor). In fixed mode (default) the canvas is sized to
  // the authored stage dims.
  var isResponsive = !!(doc.settings && doc.settings.export && doc.settings.export.responsive);
  var authoredW = doc.stage.width;
  var authoredH = doc.stage.height;
  var currentW  = isResponsive ? Math.max(1, window.innerWidth)  : authoredW;
  var currentH  = isResponsive ? Math.max(1, window.innerHeight) : authoredH;
  var app = new Application();
  await app.init({
    width: currentW,
    height: currentH,
    background: doc.stage.background,
    antialias: true,
    resolution: window.devicePixelRatio || 1,
    autoDensity: true,
    preference: 'webgl',
  });
  var hostEl = document.getElementById('flash2026-stage') || document.body;
  hostEl.appendChild(app.canvas);
  if (isResponsive) {
    // Make the canvas visually fill the viewport. The renderer already
    // matches it in pixel dims; CSS sizing is just belt-and-braces.
    app.canvas.style.display = 'block';
    app.canvas.style.width   = '100vw';
    app.canvas.style.height  = '100vh';
    document.documentElement.style.margin = '0';
    document.body.style.margin = '0';
    document.body.style.overflow = 'hidden';
    window.addEventListener('resize', function () {
      currentW = Math.max(1, window.innerWidth);
      currentH = Math.max(1, window.innerHeight);
      try { app.renderer.resize(currentW, currentH); } catch (e) { /* ignore */ }
      try { draw(); } catch (e) { /* next tick covers it */ }
    });
  }
  /** Shift a node's (x, y) so the anchored edge/centre tracks the
      current viewport relative to authoredW/H. Returns the node
      unchanged when not responsive or when no anchor is set. */
  function resolveAnchor(n) {
    if (!isResponsive) return n;
    var a = n.transform && n.transform.anchor;
    if (!a) return n;
    var dw = currentW - authoredW;
    var dh = currentH - authoredH;
    var sx = a.x === 'right'  ? dw : a.x === 'center' ? dw / 2 : 0;
    var sy = a.y === 'bottom' ? dh : a.y === 'center' ? dh / 2 : 0;
    if (sx === 0 && sy === 0) return n;
    return Object.assign({}, n, {
      transform: Object.assign({}, n.transform, {
        x: n.transform.x + sx,
        y: n.transform.y + sy,
      }),
    });
  }

  var shapeCache = new Map();
  var textCache  = new Map();

  function wireEvents(target, nodeId) {
    target.eventMode = 'static';
    target.cursor = 'pointer';
    target.removeAllListeners();
    ['click','pointerdown','pointerup','pointerover','pointerout'].forEach(function (e) {
      target.on(e, function (data) {
        var l = (nodeListeners[nodeId] || {})[e];
        if (!l) return;
        var snap = l.slice();
        for (var k = 0; k < snap.length; k++) {
          if (typeof snap[k] !== 'function') continue;
          try { snap[k](data); } catch (err) { console.warn(err); }
        }
      });
    });
  }

  function stopsToSvg(stops) {
    var parts = '';
    for (var i = 0; i < stops.length; i++) {
      var c = splitHex(stops[i].color);
      var off = Math.max(0, Math.min(1, stops[i].offset));
      parts += '<stop offset="' + off + '" stop-color="' + c.color + '" stop-opacity="' + c.opacity + '"/>';
    }
    return parts;
  }
  function gradientToDef(id, grad) {
    if (grad.kind === 'linear') {
      var a = ((grad.angle || 0) % 360) * Math.PI / 180;
      var dx = Math.cos(a) * 0.5, dy = Math.sin(a) * 0.5;
      return '<linearGradient id="' + id + '" gradientUnits="objectBoundingBox"' +
        ' x1="' + (0.5 - dx) + '" y1="' + (0.5 - dy) +
        '" x2="' + (0.5 + dx) + '" y2="' + (0.5 + dy) + '">' +
        stopsToSvg(grad.stops) + '</linearGradient>';
    }
    var cx = grad.cx != null ? grad.cx : 0.5;
    var cy = grad.cy != null ? grad.cy : 0.5;
    var r  = grad.r  != null ? grad.r  : 0.5;
    return '<radialGradient id="' + id + '" gradientUnits="objectBoundingBox"' +
      ' cx="' + cx + '" cy="' + cy + '" r="' + r + '" fx="' + cx + '" fy="' + cy + '">' +
      stopsToSvg(grad.stops) + '</radialGradient>';
  }
  function drawShape(g, shape) {
    g.clear();
    if (!shape.d) return;
    try {
      var fillIsGrad   = !!shape.gradientFill;
      var strokeIsGrad = !!shape.gradientStroke;
      var fp = splitHex(shape.fill);
      var sp = splitHex(shape.stroke);
      var defs = '';
      var fAttr, strAttr;
      if (fillIsGrad) {
        var fid = 'g_f_' + shape.id;
        defs += gradientToDef(fid, shape.gradientFill);
        fAttr = 'fill="url(#' + fid + ')"';
      } else {
        fAttr = 'fill="' + fp.color + '" fill-opacity="' + fp.opacity + '"';
      }
      if (strokeIsGrad) {
        var sid = 'g_s_' + shape.id;
        defs += gradientToDef(sid, shape.gradientStroke);
        strAttr = 'stroke="url(#' + sid + ')"';
      } else {
        strAttr = 'stroke="' + sp.color + '" stroke-opacity="' + sp.opacity + '"';
      }
      var svg =
        '<svg xmlns="http://www.w3.org/2000/svg">' +
        (defs ? '<defs>' + defs + '</defs>' : '') +
        '<path d="' + shape.d + '" ' +
          fAttr + ' ' + strAttr + ' ' +
          'stroke-width="' + (shape.strokeWidth || 0) + '"/>' +
        '</svg>';
      g.svg(svg);
    } catch (e) { console.warn('drawShape', e); }
  }
  function applyTransform(target, n) {
    // Rotation / skew pivot around bounds centre so motion matches the
    // authoring stage. At rotation=0 the bbox top-left still lands at
    // (t.x, t.y) — position is shifted by scale*(pivot) to compensate.
    var t = n.transform;
    var b = n.bounds || { x: 0, y: 0, width: 0, height: 0 };
    var px = b.x + b.width / 2;
    var py = b.y + b.height / 2;
    if (target.pivot) target.pivot.set(px, py);
    target.position.set(t.x + t.scaleX * px, t.y + t.scaleY * py);
    target.rotation = t.rotation;
    target.scale.set(t.scaleX, t.scaleY);
    if (target.skew) target.skew.set(t.skewX || 0, t.skewY || 0);
    target.alpha = t.alpha;
    target.visible = t.visible;
  }

  // Per-layer containers so layer order drives z-order on stage.
  // Layers at index 0 (top of the timeline panel) render ON TOP of
  // deeper layers — matches Flash Pro convention. Achieved via Pixi's
  // sortableChildren + a zIndex assigned from the layer's array index.
  var layerContainers = {};  // layerId -> Container
  var PIXI_Container = PIXI_NS.Container;
  function ensureLayerContainer(layerId, layerIndex, layerCount) {
    var c = layerContainers[layerId];
    if (!c) {
      c = new PIXI_Container();
      c.label = layerId;
      app.stage.addChild(c);
      layerContainers[layerId] = c;
    }
    // Top row (index 0) = highest zIndex = renders last = on top.
    c.zIndex = (layerCount - 1) - layerIndex;
    return c;
  }

  // Bitmap + video + instance caches (mirror of authoring pixiStage).
  // Kept at module scope so they persist across draw() calls.
  var bitmapEntries = {};   // key "layerId:nodeId" -> { sprite, mask, container }
  var bitmapTextures = {};  // assetId -> Promise<Texture>
  var videoEntries  = {};   // key "layerId:nodeId" -> { sprite, mask, container, video }
  var instanceEntries = {}; // key "layerId:nodeId" -> { container, innerShape, innerText }
  // Per-instance playhead state for MovieClip Phase 2. instanceId ->
  // { symbolId, playhead, isPlaying, lastFiredFrame }.
  var instanceState = {};
  function loadBitmapTexture(assetId, dataUrl) {
    if (bitmapTextures[assetId]) return bitmapTextures[assetId];
    var p = Assets.load(dataUrl);
    bitmapTextures[assetId] = p;
    return p;
  }

  // Per-masked-layer mask graphics (mirror of authoring pixiStage).
  var maskGfxByLayer = {};

  function applyLayerMasks(layers) {
    for (var i = 0; i < layers.length; i++) {
      var l = layers[i];
      if (l.kind !== 'masked') continue;
      var maskLayer = null;
      for (var j = i - 1; j >= 0; j--) {
        var c = layers[j];
        if (c.kind === 'mask')   { maskLayer = c; break; }
        if (c.kind === 'masked') continue;
        break;
      }
      var container = layerContainers[l.id];
      if (!container) continue;
      if (!maskLayer) { if (container.mask) container.mask = null; continue; }
      var mg = maskGfxByLayer[l.id];
      if (!mg) {
        mg = new Graphics();
        maskGfxByLayer[l.id] = mg;
        app.stage.addChild(mg);
      }
      mg.clear();
      // Re-resolve the mask layer's shapes at the current playhead.
      var nodes = resolveLayer(maskLayer, playhead);
      for (var k = 0; k < nodes.length; k++) {
        var n = nodes[k];
        if (n.kind !== 'shape') continue;
        try {
          mg.svg('<svg xmlns="http://www.w3.org/2000/svg"><path d="' + n.d + '" fill="#ffffff"/></svg>');
        } catch (e) { /* ignore */ }
        var t = n.transform;
        var mpx = (n.bounds.x || 0) + (n.bounds.width  || 0) / 2;
        var mpy = (n.bounds.y || 0) + (n.bounds.height || 0) / 2;
        if (mg.pivot) mg.pivot.set(mpx, mpy);
        mg.position.set(t.x + t.scaleX * mpx, t.y + t.scaleY * mpy);
        mg.rotation = t.rotation;
        mg.scale.set(t.scaleX, t.scaleY);
      }
      if (container.mask !== mg) container.mask = mg;
    }
  }

  function draw() {
    var sym = doc.symbols[doc.rootSymbolId];
    if (!sym) return;
    app.stage.sortableChildren = true;
    var seenS = new Set(), seenT = new Set(), seenB = new Set(), seenV = new Set();
    var seenLayers = {};
    var layerCount = sym.layers.length;
    for (var i = 0; i < layerCount; i++) {
      var layer = sym.layers[i];
      seenLayers[layer.id] = true;
      var container = ensureLayerContainer(layer.id, i, layerCount);
      var nodes = resolveLayer(layer, playhead);
      // Append any transient clones that target this layer.
      for (var tk in transientNodes) {
        if (transientNodes[tk].layerId === layer.id) nodes.push(transientNodes[tk].node);
      }
      nodes = nodes.map(applyOverride).map(resolveAnchor);
      for (var j = 0; j < nodes.length; j++) {
        var n = nodes[j];
        var key = layer.id + ':' + n.id;
        try {
        if (n.kind === 'shape') {
          seenS.add(key);
          var g = shapeCache.get(key);
          var fresh = !g;
          if (!g) {
            g = new Graphics();
            container.addChild(g);
            shapeCache.set(key, g);
          }
          drawShape(g, n);
          applyTransform(g, n);
          g.filters = buildFilters(n.effects);
          if (fresh) wireEvents(g, n.id);
        } else if (n.kind === 'text') {
          seenT.add(key);
          var tt = textCache.get(key);
          var freshT = !tt;
          // Resolve defaults + textTransform inline — runtime template
          // is self-contained (no imports), so we mirror the logic from
          // resolveTextStyle() in the authoring engine. All props are
          // guarded against undefined so old documents (saved before
          // the Phase 1 extras existed) render at sensible defaults.
          var rawText = n.text == null ? '' : String(n.text);
          var xform   = n.textTransform || 'none';
          var resolvedText =
            xform === 'uppercase' ? rawText.toUpperCase() :
            xform === 'lowercase' ? rawText.toLowerCase() : rawText;
          var size    = (typeof n.fontSize === 'number' && n.fontSize > 0) ? n.fontSize : 24;
          var family  = n.fontFamily || 'Inter';
          var fill    = n.fill       || '#000000';
          var weight  = n.fontWeight    != null ? String(n.fontWeight) : '400';
          var style2  = n.fontStyle     || 'normal';
          var align   = n.textAlign     || 'left';
          var lhMult  = n.lineHeight    != null ? Number(n.lineHeight) : 1.2;
          var lsp     = n.letterSpacing != null ? Number(n.letterSpacing) : 0;
          var lhPx    = Math.round(size * lhMult);
          // Variable-font axes -> CSS font-variation-settings string.
          // Applied to the Pixi canvas element; browsers honor it when
          // rendering canvas 2D text (Chromium yes; Safari partially).
          var fvs = n.fontVariationSettings;
          if (fvs && typeof fvs === 'object') {
            var entries = [];
            for (var ax in fvs) {
              if (Object.prototype.hasOwnProperty.call(fvs, ax) && isFinite(fvs[ax])) {
                entries.push('"' + ax + '" ' + fvs[ax]);
              }
            }
            var fvsCss = entries.join(', ');
            if (fvsCss) app.canvas.style.fontVariationSettings = fvsCss;
          }
          if (!tt) {
            tt = new Text({
              text: resolvedText,
              style: new TextStyle({
                fontSize: size,
                fontFamily: family,
                fill: fill,
                fontWeight: weight,
                fontStyle: style2,
                align: align,
                letterSpacing: lsp,
                lineHeight: lhPx,
              }),
            });
            container.addChild(tt);
            textCache.set(key, tt);
          }
          if (tt.text !== resolvedText) tt.text = resolvedText;
          var st = tt.style;
          if (st.fontSize      !== size)   st.fontSize      = size;
          if (st.fontFamily    !== family) st.fontFamily    = family;
          if (st.fill          !== fill)   st.fill          = fill;
          if (st.fontWeight    !== weight) st.fontWeight    = weight;
          if (st.fontStyle     !== style2) st.fontStyle     = style2;
          if (st.align         !== align)  st.align         = align;
          if (st.letterSpacing !== lsp)    st.letterSpacing = lsp;
          if (st.lineHeight    !== lhPx)   st.lineHeight    = lhPx;
          applyTransform(tt, n);
          tt.filters = buildFilters(n.effects);
          if (freshT) wireEvents(tt, n.id);
        } else if (n.kind === 'bitmap') {
          seenB.add(key);
          var entry = bitmapEntries[key];
          if (!entry) {
            var bContainer = new Container();
            var bSprite = new Sprite();
            var bMask = new Graphics();
            bContainer.addChild(bSprite);
            bContainer.addChild(bMask);
            bSprite.mask = bMask;
            container.addChild(bContainer);
            entry = { sprite: bSprite, mask: bMask, container: bContainer, assetId: null };
            bitmapEntries[key] = entry;
            wireEvents(bSprite, n.id);
          }
          // Swap texture when the asset changes.
          var asset = doc.assets && doc.assets[n.assetId];
          if (asset && asset.data && entry.assetId !== n.assetId) {
            (function (capturedKey, capturedAssetId) {
              loadBitmapTexture(capturedAssetId, asset.data).then(function (tex) {
                var e2 = bitmapEntries[capturedKey];
                if (e2 && e2.assetId === capturedAssetId) e2.sprite.texture = tex;
              }).catch(function (err) { console.warn('[flash2026] bitmap decode failed', err); });
            })(key, n.assetId);
            entry.assetId = n.assetId;
          }
          entry.sprite.width  = n.bounds.width;
          entry.sprite.height = n.bounds.height;
          var cp  = n.crop || null;
          var cpX = cp ? cp.x : 0;
          var cpY = cp ? cp.y : 0;
          var cpW = cp ? cp.width  : n.bounds.width;
          var cpH = cp ? cp.height : n.bounds.height;
          var radius = Math.max(0, Math.min(
            Math.min(cpW, cpH) / 2,
            (n.cornerRadius != null ? n.cornerRadius : 0)
          ));
          entry.mask.clear();
          if (radius > 0) {
            entry.mask.roundRect(cpX, cpY, cpW, cpH, radius).fill({ color: 0xffffff });
          } else {
            entry.mask.rect(cpX, cpY, cpW, cpH).fill({ color: 0xffffff });
          }
          var tr = n.transform;
          var bpx = (n.bounds.x || 0) + (n.bounds.width  || 0) / 2;
          var bpy = (n.bounds.y || 0) + (n.bounds.height || 0) / 2;
          if (entry.container.pivot) entry.container.pivot.set(bpx, bpy);
          entry.container.position.set(tr.x + tr.scaleX * bpx, tr.y + tr.scaleY * bpy);
          entry.container.rotation = tr.rotation;
          entry.container.scale.set(tr.scaleX, tr.scaleY);
          entry.container.alpha = tr.alpha;
          entry.container.visible = tr.visible;
          entry.container.filters = buildFilters(n.effects);
        } else if (n.kind === 'instance') {
          // Nested MovieClip: resolve the referenced symbol's layers
          // at a local playhead locked to the parent's (Phase 1).
          var ie = instanceEntries[key];
          if (!ie) {
            var icon = new Container();
            container.addChild(icon);
            ie = { container: icon, innerShape: {}, innerText: {}, innerBitmap: {} };
            instanceEntries[key] = ie;
          }
          var it = n.transform;
          var ib = n.bounds || { x: 0, y: 0, width: 0, height: 0 };
          var ipx = (ib.x || 0) + (ib.width  || 0) / 2;
          var ipy = (ib.y || 0) + (ib.height || 0) / 2;
          if (ie.container.pivot) ie.container.pivot.set(ipx, ipy);
          ie.container.position.set(it.x + it.scaleX * ipx, it.y + it.scaleY * ipy);
          ie.container.rotation = it.rotation;
          ie.container.scale.set(it.scaleX, it.scaleY);
          ie.container.alpha = it.alpha;
          ie.container.visible = it.visible;
          var nestSym = doc.symbols[n.symbolId];
          // ── Button symbols: wire pointer → local frame. Mirrors
          //    authoring pixiStage.ts so exports respond to hover/click.
          //    Also install a hit-area derived from the Hit frame (4)
          //    shapes when present — union of their bounding rects.
          if (nestSym && nestSym.type === 'Button') {
            if (!ie.__buttonWired) {
              ie.__buttonWired = true;
              ie.container.eventMode = 'static';
              ie.container.cursor = 'pointer';
              var nid = n.id;
              var setFrame = function (f) {
                var st = instanceState[nid];
                if (!st) return;
                st.playhead = f;
                st.isPlaying = false;
              };
              ie.container.on('pointerover',      function () { setFrame(2); });
              ie.container.on('pointerout',       function () { setFrame(1); });
              ie.container.on('pointerdown',      function () { setFrame(3); });
              ie.container.on('pointerup',        function () { setFrame(2); });
              ie.container.on('pointerupoutside', function () { setFrame(1); });
            }
            // Re-derive hit-area on frame-4 shape edits. Signature-keyed
            // so the rebuild only runs when the content actually
            // changes. Falls back to the symbol stage rectangle if the
            // Hit frame is empty.
            var hitRects = [];
            var hitSig = '';
            for (var hli = 0; hli < nestSym.layers.length; hli++) {
              var hlay = nestSym.layers[hli];
              if (!hlay.visible) continue;
              var hnodes = resolveLayer(hlay, 4);
              for (var hni = 0; hni < hnodes.length; hni++) {
                var hn = hnodes[hni];
                if (hn.kind !== 'shape' && hn.kind !== 'bitmap' && hn.kind !== 'text') continue;
                var ht = hn.transform;
                var hb = hn.bounds;
                var hsx = Math.abs(ht.scaleX || 1);
                var hsy = Math.abs(ht.scaleY || 1);
                var hrx = ht.x + hb.x * hsx;
                var hry = ht.y + hb.y * hsy;
                var hrw = hb.width  * hsx;
                var hrh = hb.height * hsy;
                hitRects.push(new Rectangle(hrx, hry, hrw, hrh));
                hitSig += hn.id + ':' + hrx.toFixed(1) + ',' + hry.toFixed(1) + ',' + hrw.toFixed(1) + ',' + hrh.toFixed(1) + '|';
              }
            }
            if (hitRects.length === 0 && nestSym.stage) {
              hitRects.push(new Rectangle(0, 0, nestSym.stage.width, nestSym.stage.height));
              hitSig = 'fallback:' + nestSym.stage.width + 'x' + nestSym.stage.height;
            }
            if (ie.__hitSig !== hitSig) {
              ie.__hitSig = hitSig;
              ie.container.hitArea = {
                contains: function (x, y) {
                  for (var ri = 0; ri < hitRects.length; ri++) {
                    if (hitRects[ri].contains(x, y)) return true;
                  }
                  return false;
                },
              };
            }
          }
          if (nestSym) {
            var total = Math.max(1, nestSym.totalFrames);
            // Seed per-instance state on first sight so Phase-2
            // independent playback kicks in immediately.
            if (!instanceState[n.id]) {
              instanceState[n.id] = { symbolId: n.symbolId, playhead: 1, isPlaying: true, lastFiredFrame: -1 };
              // Fire frame-1 scripts in the nested timeline once.
              fireNestedScriptsAt(n.id, nestSym, 1);
              instanceState[n.id].lastFiredFrame = 1;
            }
            // cacheAsBitmap early-exit — skip the inner draw when
            // the clip is already cached and not dirty. Pixi will
            // serve from the cached texture; we avoid re-parsing
            // SVG and re-drawing Graphics for every child.
            var nestCacheState = _getCacheAsBitmap(n.id);
            if (nestCacheState && ie.container.__cacheOn && !nestCacheState.dirty) {
              continue;
            }
            var local = Math.floor(instanceState[n.id].playhead);
            if (local < 1) local = 1;
            if (local > total) local = ((local - 1) % total) + 1;
            var nestedSeenS = {}, nestedSeenT = {}, nestedSeenB = {};
            for (var il = 0; il < nestSym.layers.length; il++) {
              var sublayer = nestSym.layers[il];
              var subnodes = resolveLayer(sublayer, local);
              // Append any transient nodes (from _this.createRect /
              // duplicate) whose layerId points inside the nested
              // symbol. Without this, nav-style scripts that build
              // content via createRect() render fine when you enter
              // the clip but disappear when viewed on the parent
              // timeline — the nested render path ignored transients.
              for (var tkn in transientNodes) {
                if (transientNodes[tkn].layerId === sublayer.id) {
                  subnodes.push(transientNodes[tkn].node);
                }
              }
              for (var im = 0; im < subnodes.length; im++) {
                var sn = subnodes[im];
                if (sn.kind === 'shape') {
                  nestedSeenS[sn.id] = true;
                  var sg = ie.innerShape[sn.id];
                  var freshSg = false;
                  if (!sg) {
                    sg = new Graphics();
                    ie.container.addChild(sg);
                    ie.innerShape[sn.id] = sg;
                    freshSg = true;
                  }
                  drawShape(sg, sn);
                  applyTransform(sg, sn);
                  // Wire events on nested shapes so click handlers
                  // registered in the nested clip's frame script
                  // actually fire.
                  if (freshSg) wireEvents(sg, sn.id);
                } else if (sn.kind === 'text') {
                  nestedSeenT[sn.id] = true;
                  var st = ie.innerText[sn.id];
                  var freshSt = false;
                  if (!st) {
                    st = new Text({ text: sn.text || '', style: new TextStyle({
                      fontSize: sn.fontSize || 24,
                      fontFamily: sn.fontFamily || 'Inter',
                      fill: sn.fill || '#000000',
                    }) });
                    ie.container.addChild(st);
                    ie.innerText[sn.id] = st;
                    freshSt = true;
                  }
                  st.text = sn.text || '';
                  applyTransform(st, sn);
                  if (freshSt) wireEvents(st, sn.id);
                } else if (sn.kind === 'bitmap') {
                  // Nested bitmap — mirrors the root-level bitmap
                  // branch above. Without this, images placed inside
                  // a symbol showed up in isolation (when entering
                  // the clip) but not when the clip was placed as an
                  // instance on the parent stage.
                  nestedSeenB[sn.id] = true;
                  var sbEntry = ie.innerBitmap[sn.id];
                  if (!sbEntry) {
                    var sbContainer = new Container();
                    var sbSprite = new Sprite();
                    var sbMask   = new Graphics();
                    sbContainer.addChild(sbSprite);
                    sbContainer.addChild(sbMask);
                    sbSprite.mask = sbMask;
                    ie.container.addChild(sbContainer);
                    sbEntry = { sprite: sbSprite, mask: sbMask, container: sbContainer, assetId: null };
                    ie.innerBitmap[sn.id] = sbEntry;
                    wireEvents(sbSprite, sn.id);
                  }
                  var sbAsset = doc.assets && doc.assets[sn.assetId];
                  if (sbAsset && sbAsset.data && sbEntry.assetId !== sn.assetId) {
                    (function (capturedId, capturedAssetId) {
                      loadBitmapTexture(capturedAssetId, sbAsset.data).then(function (tex) {
                        var e2 = ie.innerBitmap[capturedId];
                        if (e2 && e2.assetId === capturedAssetId) e2.sprite.texture = tex;
                      }).catch(function (err) { console.warn('[flash2026] nested bitmap decode failed', err); });
                    })(sn.id, sn.assetId);
                    sbEntry.assetId = sn.assetId;
                  }
                  sbEntry.sprite.width  = sn.bounds.width;
                  sbEntry.sprite.height = sn.bounds.height;
                  var sbCp  = sn.crop || null;
                  var sbCpX = sbCp ? sbCp.x : 0;
                  var sbCpY = sbCp ? sbCp.y : 0;
                  var sbCpW = sbCp ? sbCp.width  : sn.bounds.width;
                  var sbCpH = sbCp ? sbCp.height : sn.bounds.height;
                  var sbRadius = Math.max(0, Math.min(
                    Math.min(sbCpW, sbCpH) / 2,
                    (sn.cornerRadius != null ? sn.cornerRadius : 0)
                  ));
                  sbEntry.mask.clear();
                  if (sbRadius > 0) {
                    sbEntry.mask.roundRect(sbCpX, sbCpY, sbCpW, sbCpH, sbRadius).fill({ color: 0xffffff });
                  } else {
                    sbEntry.mask.rect(sbCpX, sbCpY, sbCpW, sbCpH).fill({ color: 0xffffff });
                  }
                  applyTransform(sbEntry.container, sn);
                }
              }
            }
            // Prune nested nodes that dropped out this frame.
            Object.keys(ie.innerShape).forEach(function (kk) {
              if (!nestedSeenS[kk]) { ie.innerShape[kk].destroy(); delete ie.innerShape[kk]; }
            });
            Object.keys(ie.innerText).forEach(function (kk) {
              if (!nestedSeenT[kk]) { ie.innerText[kk].destroy(); delete ie.innerText[kk]; }
            });
            Object.keys(ie.innerBitmap).forEach(function (kk) {
              if (!nestedSeenB[kk]) {
                ie.innerBitmap[kk].container.destroy({ children: true });
                delete ie.innerBitmap[kk];
              }
            });
            // cacheAsBitmap — apply / invalidate / remove on this
            // instance's container based on what scripts requested.
            _applyCacheAsBitmap(ie.container, n.id);
          }
        } else if (n.kind === 'video') {
          seenV.add(key);
          var ve = videoEntries[key];
          var vasset = doc.assets && doc.assets[n.assetId];
          if (!ve) {
            var vcon = new Container();
            var vsp  = new Sprite();
            var vmk  = new Graphics();
            var vel  = document.createElement('video');
            vel.loop = n.loop !== false;
            vel.muted = n.muted !== false;
            vel.autoplay = true;
            vel.playsInline = true;
            vel.crossOrigin = 'anonymous';
            if (vasset && vasset.data) { vel.src = vasset.data; vel.play().catch(function(){}); }
            vcon.addChild(vsp); vcon.addChild(vmk);
            vsp.mask = vmk;
            container.addChild(vcon);
            ve = { sprite: vsp, mask: vmk, container: vcon, video: vel };
            videoEntries[key] = ve;
            wireEvents(vsp, n.id);
            try { vsp.texture = PIXI_NS.Texture.from(vel); }
            catch (e) { console.warn('[flash2026] video texture failed', e); }
          }
          if (vasset && vasset.data && ve.video.src !== vasset.data) {
            ve.video.src = vasset.data; ve.video.play().catch(function(){});
          }
          ve.video.loop = n.loop !== false;
          ve.video.muted = n.muted !== false;
          ve.video.volume = Math.max(0, Math.min(1, n.volume != null ? n.volume : 1));
          ve.sprite.width = n.bounds.width;
          ve.sprite.height = n.bounds.height;
          var vradius = Math.max(0, Math.min(
            Math.min(n.bounds.width, n.bounds.height) / 2,
            (n.cornerRadius != null ? n.cornerRadius : 0)
          ));
          ve.mask.clear();
          if (vradius > 0) ve.mask.roundRect(0, 0, n.bounds.width, n.bounds.height, vradius).fill({ color: 0xffffff });
          else             ve.mask.rect(0, 0, n.bounds.width, n.bounds.height).fill({ color: 0xffffff });
          var vtr = n.transform;
          var vpx = (n.bounds.x || 0) + (n.bounds.width  || 0) / 2;
          var vpy = (n.bounds.y || 0) + (n.bounds.height || 0) / 2;
          if (ve.container.pivot) ve.container.pivot.set(vpx, vpy);
          ve.container.position.set(vtr.x + vtr.scaleX * vpx, vtr.y + vtr.scaleY * vpy);
          ve.container.rotation = vtr.rotation;
          ve.container.scale.set(vtr.scaleX, vtr.scaleY);
          ve.container.alpha = vtr.alpha;
          ve.container.visible = vtr.visible;
          ve.container.filters = buildFilters(n.effects);
        }
        } catch (drawErr) {
          console.warn('[flash2026] draw error for node', n && n.id, drawErr);
        }
      }
    }
    shapeCache.forEach(function (g, k) { if (!seenS.has(k)) { g.destroy(); shapeCache.delete(k); } });
    textCache.forEach(function (t, k)  { if (!seenT.has(k)) { t.destroy(); textCache.delete(k); } });
    Object.keys(bitmapEntries).forEach(function (k) {
      if (!seenB.has(k)) {
        bitmapEntries[k].container.destroy({ children: true });
        delete bitmapEntries[k];
      }
    });
    Object.keys(videoEntries).forEach(function (k) {
      if (!seenV.has(k)) {
        try { videoEntries[k].video.pause(); } catch (e) {}
        videoEntries[k].container.destroy({ children: true });
        delete videoEntries[k];
      }
    });

    // Apply masks after layer containers are populated.
    applyLayerMasks(sym.layers);

    // Root-level cacheAsBitmap — _root.cacheAsBitmap(true) freezes
    // the whole main-timeline render. Apply to app.stage which owns
    // every layer container. Null key = root.
    _applyCacheAsBitmap(app.stage, null);
  }

  // ── Playhead loop ────────────────────────────────────────────────
  var playhead = 1;
  var isPlaying = true;
  var lastMs = performance.now();
  var sym = doc.symbols[doc.rootSymbolId];
  var fps = (sym && sym.fps) || doc.stage.fps || 24;
  var totalFrames = (sym && sym.totalFrames) || 1;

  console.log('[flash2026] runtime starting — frames:', totalFrames, 'fps:', fps);

  // Fire scripts at starting frame immediately (matches authoring's onPlayStart).
  try { fireScriptsAt(Math.floor(playhead)); }
  catch (e) { console.error('[flash2026] frame-1 script error', e); }

  function fireEnterFrame() {
    var list = movieListeners.enterFrame;
    if (!list || list.length === 0) return;
    var snap = list.slice();
    for (var i = 0; i < snap.length; i++) {
      try { snap[i](); }
      catch (e) { console.warn('[flash2026] enterFrame handler error', e); }
    }
  }

  function tick(ms) {
    try {
      var dt = (ms - lastMs) / 1000;
      lastMs = ms;
      if (isPlaying) {
        var prev = playhead;
        var next = prev + dt * fps;
        if (next >= totalFrames + 1) {
          next = 1 + ((next - 1) % totalFrames);
          lastFiredFrame = -1;
        }
        playhead = next;
        var prevI = Math.floor(prev);
        var nextI = Math.floor(next);
        // Fire enterFrame + scripts for every integer frame crossed
        // during this tick. Same semantics as the authoring runtime.
        if (nextI >= prevI) {
          for (var f = prevI + 1; f <= nextI; f++) {
            if (f !== lastFiredFrame) { fireEnterFrame(); fireScriptsAt(f); }
          }
        } else {
          for (var f1 = prevI + 1; f1 <= totalFrames; f1++) {
            if (f1 !== lastFiredFrame) { fireEnterFrame(); fireScriptsAt(f1); }
          }
          for (var f2 = 1; f2 <= nextI; f2++) {
            if (f2 !== lastFiredFrame) { fireEnterFrame(); fireScriptsAt(f2); }
          }
        }
        // Advance every nested SymbolInstance's local playhead with
        // the same dt so instances animate at their own pace, with
        // independent stop/play and their own script-fire state.
        advanceInstancePlayheads(next - prev);
      }
      draw();
    } catch (e) {
      console.error('[flash2026] tick error', e);
      // Intentionally continue — a single bad frame shouldn't stop
      // the rest of the movie from playing.
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
})();
`
