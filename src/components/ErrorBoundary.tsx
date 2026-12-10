import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error?.message || '알 수 없는 오류가 발생했습니다.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('ErrorBoundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      let displayMsg = this.state.errorMessage;
      try {
        const parsed = JSON.parse(this.state.errorMessage);
        if (parsed?.error) {
          displayMsg = `${parsed.error} (${parsed.operationType || 'unknown'} · ${parsed.path || '-'})`;
        }
      } catch {
        // Not a JSON Firestore error
      }

      return (
        <div className="min-h-screen flex items-center justify-center bg-[var(--color-bg-canvas)] p-6">
          <div className="max-w-md w-full bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl p-6 shadow-[0_20px_48px_-12px_rgba(0,0,0,0.12)]">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/12 flex items-center justify-center text-red-600 dark:text-red-400 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[var(--color-text-primary)]">
                  작업 중 문제가 발생했습니다
                </h2>
                <p className="text-xs text-[var(--color-text-muted)]">
                  학급편성 자동화
                </p>
              </div>
            </div>
            <p className="text-xs text-[var(--color-text-secondary)] bg-[var(--color-surface-subtle)] border border-[var(--color-border-subtle)] rounded-lg p-3 mb-5 break-words font-code">
              {displayMsg}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)] text-white text-sm font-semibold transition-colors duration-150 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              화면 새로고침
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
