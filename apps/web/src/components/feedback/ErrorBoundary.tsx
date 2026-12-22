import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ErrorState } from './ErrorState';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = { hasError: false, message: '' };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected rendering error occurred.',
    };
  }

  public componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error details are kept in state; avoid dumping stack traces to browser console in production.
  }

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="mx-auto max-w-2xl px-4 py-12">
          <ErrorState
            title={this.props.fallbackTitle ?? 'Display error'}
            description={this.state.message}
            retryLabel="Reload view"
            onRetry={() => {
              this.setState({ hasError: false, message: '' });
            }}
          />
        </div>
      );
    }

    return this.props.children;
  }
}
