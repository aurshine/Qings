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
    console.error('[ErrorBoundary] Uncaught render error:', error, errorInfo)
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="h-screen w-screen flex items-center justify-center bg-[var(--aw-bg)] text-muted">
          <div className="text-center max-w-md p-8">
            <div className="text-danger text-lg font-medium mb-4">界面渲染异常</div>
            <div className="text-sm text-muted mb-6 font-mono break-all">
              {this.state.error?.message || '未知错误'}
            </div>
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
