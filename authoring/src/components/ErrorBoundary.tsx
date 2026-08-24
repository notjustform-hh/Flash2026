import { Component, type ReactNode } from 'react'

interface Props { children: ReactNode }
interface State { error: Error | null }

/**
 * Minimal error boundary — catches render errors and shows the
 * message + stack instead of leaving a blank app. Useful during
 * v0.x development; replace with a proper reporter later.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    // eslint-disable-next-line no-console
    console.error('[Flash2026] render error', error, info?.componentStack)
  }

  reset = () => this.setState({ error: null })

  render() {
    const { error } = this.state
    if (!error) return this.props.children

    return (
      <div
        style={{
          position: 'fixed', inset: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: '#0e0e0e', color: '#e4e7ea',
          fontFamily: 'Inter, sans-serif', padding: 32,
          zIndex: 10000,
        }}
      >
        <div style={{ maxWidth: 720, width: '100%' }}>
          <div style={{ color: '#ff5f58', fontSize: 12, letterSpacing: 2, textTransform: 'uppercase', marginBottom: 8 }}>
            Render error
          </div>
          <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 16 }}>
            {error.name}: {error.message}
          </div>
          <pre
            style={{
              fontFamily: 'JetBrains Mono, monospace',
              fontSize: 11,
              color: '#979b9d',
              background: '#161616',
              padding: 16,
              borderRadius: 6,
              overflow: 'auto',
              maxHeight: 320,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
{error.stack}
          </pre>
          <button
            onClick={this.reset}
            style={{
              marginTop: 16,
              padding: '8px 16px',
              borderRadius: 9999,
              background: '#2E9BFA',
              color: '#0e0e0e',
              border: 'none',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Try again
          </button>
        </div>
      </div>
    )
  }
}
