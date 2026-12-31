import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from '@monority/ui/button';
import { Card } from '@monority/ui/card';
import { CopyButton } from '@monority/ui/copy-button';

interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string | number | null;
  sectionLabel?: string;
  compact?: boolean;
}

interface ErrorBoundaryState {
  error: Error | null;
  componentStack: string | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    error: null,
    componentStack: null,
  };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[Monority Hub ErrorBoundary]', error, info.componentStack);
    this.setState({ componentStack: info.componentStack ?? null });
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null, componentStack: null });
    }
  }

  private handleReset = () => {
    this.setState({ error: null, componentStack: null });
  };

  render() {
    const { error, componentStack } = this.state;
    if (!error) return this.props.children;

    const details = [
      error.name ? `${error.name}: ${error.message}` : error.message,
      error.stack ?? '',
      componentStack ? `\nComponent stack:${componentStack}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    return (
      <div
        className={
          this.props.compact
            ? 'flex min-h-[40vh] items-center justify-center p-4'
            : 'flex min-h-screen items-center justify-center bg-[var(--mr-bg-canvas)] p-6'
        }
      >
        <Card padding="lg" className="w-full max-w-lg space-y-4">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rose-500/10 text-rose-500">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <div className="min-w-0 space-y-1">
              <h2 className="text-sm font-semibold text-[var(--mr-text-primary)]">
                {this.props.sectionLabel
                  ? `Une erreur est survenue dans ${this.props.sectionLabel}`
                  : 'Une erreur inattendue est survenue'}
              </h2>
              <p className="text-xs text-[var(--mr-text-secondary)]">
                L’interface a été protégée pour éviter un écran vide. Tu peux réessayer ou recharger la page.
              </p>
            </div>
          </div>

          <pre className="max-h-36 overflow-auto whitespace-pre-wrap break-words rounded-md border border-[var(--mr-border-subtle)] bg-[var(--mr-bg-sunken)] px-3 py-2 font-mono text-[11px] text-[var(--mr-text-secondary)]">
            {error.message || 'Erreur runtime inconnue'}
          </pre>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <CopyButton
              value={details}
              label="Copier le détail"
              copiedLabel="Copié"
              size="sm"
              variant="ghost"
            />
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                iconLeading={<RotateCcw className="h-3.5 w-3.5" />}
                onClick={this.handleReset}
              >
                Réessayer
              </Button>
              <Button
                size="sm"
                variant="primary"
                onClick={() => window.location.reload()}
              >
                Recharger
              </Button>
            </div>
          </div>
        </Card>
      </div>
    );
  }
}
