import { Component, Fragment, type ErrorInfo, type ReactNode } from 'react';

export function nextErrorBoundaryRetryKey(key: number): number {
  return key + 1;
}

interface Props {
  children: ReactNode;
  name?: string;
}

interface State {
  hasError: boolean;
  retryKey: number;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null, retryKey: 0 };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error(`[ErrorBoundary:${this.props.name || 'App'}]`, error);
    console.error('Component stack:', errorInfo.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            height: '100vh',
            width: '100vw',
            background: 'var(--fs-bg, #1a1a2e)',
            color: 'var(--fs-text, #e0e0e0)',
            fontFamily: 'system-ui, -apple-system, sans-serif',
          }}
        >
          <div style={{ textAlign: 'center', maxWidth: 420, padding: 24 }}>
            <div style={{ fontSize: 20, fontWeight: 600, marginBottom: 8, color: '#ef4444' }}>
              {this.props.name ? `${this.props.name} crashed` : 'Something went wrong'}
            </div>
            <pre
              style={{
                fontSize: 12,
                textAlign: 'left',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                padding: 12,
                borderRadius: 8,
                background: 'rgba(0,0,0,0.3)',
                color: '#a0a0a0',
                marginBottom: 16,
                maxHeight: 200,
                overflow: 'auto',
              }}
            >
              {this.state.error?.message}
            </pre>
            <button
              onClick={() => this.setState((state) => ({ hasError: false, error: null, retryKey: nextErrorBoundaryRetryKey(state.retryKey) }))}
              style={{
                padding: '8px 20px',
                borderRadius: 8,
                border: 'none',
                background: 'var(--fs-accent, #16a06d)',
                color: 'var(--fs-accent-foreground, #000)',
                cursor: 'pointer',
                fontSize: 14,
                fontWeight: 500,
              }}
            >
              Try Again
            </button>
            <button
              onClick={() => window.location.reload()}
              style={{
                padding: '8px 20px',
                borderRadius: 8,
                border: '1px solid rgba(255,255,255,0.15)',
                background: 'transparent',
                color: '#a0a0a0',
                cursor: 'pointer',
                fontSize: 14,
                marginLeft: 8,
              }}
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return <Fragment key={this.state.retryKey}>{this.props.children}</Fragment>;
  }
}


