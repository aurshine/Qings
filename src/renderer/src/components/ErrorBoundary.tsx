import { showError } from '../utils/toastManager'
import { Button } from './ui/controls'
import React from 'react'

interface Props {
  children: React.ReactNode
}

interface State {
  hasError: boolean
  error: Error | null
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    queueMicrotask(() => showError('界面加载失败，请重新加载', error))
    console.error('[ErrorBoundary] Uncaught render error:', error, errorInfo)
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="h-screen w-screen flex items-center justify-center bg-[var(--aw-bg)] text-muted">
          <div className="text-center max-w-md p-8">
            <Button variant="primary"
              onClick={() => {
                this.setState({ hasError: false, error: null })
                window.location.reload()
              }}
              className="px-4 py-2 bg-accent hover:bg-accent text-on-accent rounded-sm text-sm transition-colors"
            >
              重新加载
            </Button>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}
