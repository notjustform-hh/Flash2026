import { X } from 'react-feather'

/**
 * Clickable color swatch backed by a native <input type="color">.
 *
 * Clicking the square opens the OS-native color picker (same one Monaco
 * uses for color decorations — consistent UX between the code editor
 * and the stage tools).
 *
 * `value` of null or empty string represents "no paint" and renders a
 * diagonal slash through an otherwise-transparent swatch. When the
 * swatch is clicked and value is null, it initialises the picker with
 * `initialWhenNull` (default black).
 */
interface Props {
  value: string | null
  onChange: (hex: string) => void
  /** If provided, shows a small ✕ button to clear the value to null. */
  onClear?: () => void
  label?: string
  size?: number
  title?: string
  disabled?: boolean
  initialWhenNull?: string
}

export function ColorSwatch({
  value,
  onChange,
  onClear,
  label,
  size = 28,
  title,
  disabled,
  initialWhenNull = '#000000',
}: Props) {
  const display = value ?? initialWhenNull
  const isNone = !value

  return (
    <div className="flex items-center gap-2">
      {label && (
        <span className="caps" style={{ color: 'var(--text-lo)', fontSize: 9, letterSpacing: '0.15em' }}>
          {label}
        </span>
      )}
      <label
        className="relative inline-flex items-center justify-center no-drag"
        style={{
          width: size,
          height: size,
          borderRadius: 6,
          border: '1px solid var(--border)',
          background: isNone ? 'transparent' : display,
          cursor: disabled ? 'not-allowed' : 'pointer',
          overflow: 'hidden',
          boxShadow: isNone
            ? 'inset 0 0 0 1px var(--border)'
            : 'inset 0 0 0 1px rgba(0,0,0,0.2)',
        }}
        title={title ?? (isNone ? 'No paint — click to pick' : display)}
      >
        {/* Native color input — invisible but covers the whole swatch. */}
        <input
          type="color"
          value={display}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          style={{
            position: 'absolute', inset: 0,
            width: '100%', height: '100%',
            opacity: 0, cursor: disabled ? 'not-allowed' : 'pointer',
            border: 'none', padding: 0,
          }}
        />
        {/* Diagonal slash for "no paint" state */}
        {isNone && (
          <svg
            width={size} height={size} viewBox={`0 0 ${size} ${size}`}
            style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
          >
            <line
              x1={3} y1={size - 3} x2={size - 3} y2={3}
              stroke="#f44747" strokeWidth={1.5}
            />
          </svg>
        )}
      </label>

      {/* Hex readout — clickable to focus the input (so user can type a hex) */}
      <span
        className="mono"
        style={{
          fontSize: 10,
          color: 'var(--text-mid)',
          letterSpacing: '0.02em',
          minWidth: 58,
        }}
      >
        {isNone ? 'none' : display.toUpperCase()}
      </span>

      {/* Clear to none */}
      {onClear && !isNone && (
        <button
          className="no-drag"
          onClick={onClear}
          style={{
            width: 18, height: 18,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            borderRadius: 4, border: '1px solid transparent',
            background: 'transparent', color: 'var(--text-lo)', cursor: 'pointer',
          }}
          title="Clear to none"
          onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--error)')}
          onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-lo)')}
        >
          <X size={12} />
        </button>
      )}
    </div>
  )
}
