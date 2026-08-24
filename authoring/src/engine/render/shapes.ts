// Helpers to create SVG path strings for primitive shapes.
// Shapes are stored in the document as SVG-compatible path `d` strings
// so that publish-time output can emit the same data without translation.

export function rectPath(x: number, y: number, w: number, h: number, r = 0): string {
  if (r <= 0) {
    return `M${x},${y} H${x + w} V${y + h} H${x} Z`
  }
  const rr = Math.min(r, w / 2, h / 2)
  return (
    `M${x + rr},${y} ` +
    `H${x + w - rr} ` +
    `A${rr},${rr} 0 0 1 ${x + w},${y + rr} ` +
    `V${y + h - rr} ` +
    `A${rr},${rr} 0 0 1 ${x + w - rr},${y + h} ` +
    `H${x + rr} ` +
    `A${rr},${rr} 0 0 1 ${x},${y + h - rr} ` +
    `V${y + rr} ` +
    `A${rr},${rr} 0 0 1 ${x + rr},${y} Z`
  )
}

export function ellipsePath(cx: number, cy: number, rx: number, ry: number): string {
  return (
    `M${cx - rx},${cy} ` +
    `a${rx},${ry} 0 1 0 ${rx * 2},0 ` +
    `a${rx},${ry} 0 1 0 ${-rx * 2},0 Z`
  )
}

export function linePath(x1: number, y1: number, x2: number, y2: number): string {
  return `M${x1},${y1} L${x2},${y2}`
}

/** Polyline from a list of points: M x,y L x,y L x,y ... */
export function polylinePath(points: Array<{ x: number; y: number }>, close = false): string {
  if (points.length === 0) return ''
  let d = `M${points[0].x},${points[0].y}`
  for (let i = 1; i < points.length; i++) d += ` L${points[i].x},${points[i].y}`
  if (close) d += ' Z'
  return d
}

/**
 * Cheap bounds estimator for an SVG path string. Walks the M/L/H/V/C/Q/A/Z
 * commands and keeps a min/max. Curves are approximated by their control
 * points — good enough for hit-testing v0.2; we'll switch to Pixi's
 * Graphics.getBounds() once we have a stable graphics→node map.
 */
export function svgPathBounds(d: string): { x: number; y: number; width: number; height: number } {
  if (!d) return { x: 0, y: 0, width: 0, height: 0 }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  let cx = 0, cy = 0
  // Tokenise: keep commands and numbers
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:[eE][-+]?\d+)?/g) ?? []
  let i = 0
  while (i < tokens.length) {
    const cmd = tokens[i]
    if (!/^[a-zA-Z]$/.test(cmd)) { i++; continue }
    const upper = cmd.toUpperCase()
    const rel = cmd !== upper
    i++
    const consume = (n: number) => {
      const arr: number[] = []
      for (let k = 0; k < n && i < tokens.length && !/^[a-zA-Z]$/.test(tokens[i]); k++) {
        arr.push(parseFloat(tokens[i++]))
      }
      return arr
    }
    const visit = (x: number, y: number) => {
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y
      cx = x; cy = y
    }
    while (i < tokens.length && !/^[a-zA-Z]$/.test(tokens[i])) {
      switch (upper) {
        case 'M':
        case 'L': {
          const [x, y] = consume(2)
          visit(rel ? cx + x : x, rel ? cy + y : y); break
        }
        case 'H': {
          const [x] = consume(1)
          visit(rel ? cx + x : x, cy); break
        }
        case 'V': {
          const [y] = consume(1)
          visit(cx, rel ? cy + y : y); break
        }
        case 'C': {
          const p = consume(6)
          for (let j = 0; j < 6; j += 2) {
            const xx = rel ? cx + p[j] : p[j]
            const yy = rel ? cy + p[j + 1] : p[j + 1]
            visit(xx, yy)
          }
          break
        }
        case 'Q': {
          const p = consume(4)
          for (let j = 0; j < 4; j += 2) {
            const xx = rel ? cx + p[j] : p[j]
            const yy = rel ? cy + p[j + 1] : p[j + 1]
            visit(xx, yy)
          }
          break
        }
        case 'A': {
          // rx ry x-axis-rot large-arc sweep x y — only the endpoint matters for AABB approx
          const p = consume(7)
          const xx = rel ? cx + p[5] : p[5]
          const yy = rel ? cy + p[6] : p[6]
          visit(xx, yy); break
        }
        case 'Z': {
          // no params
          break
        }
        default:
          // Skip unknown commands' numbers
          consume(1)
      }
      if (upper === 'Z') break
    }
  }
  if (!isFinite(minX)) return { x: 0, y: 0, width: 0, height: 0 }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}
