import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "./ui/button";

interface State {
  error: Error | null;
}

export function ErrorPanel({ error, reset }: { error: unknown; reset?: () => void }) {
  const message = error instanceof Error ? error.message : "Unexpected error";
  return (
    <div role="alert" className="mx-auto flex max-w-lg flex-col gap-3 p-8 text-center">
      <h2 className="text-lg font-semibold">Something went wrong</h2>
      <p className="text-sm text-muted-foreground">{message}</p>
      <div className="flex justify-center gap-2">
        {reset ? <Button onClick={reset}>Try again</Button> : null}
        <Button variant="secondary" onClick={() => window.location.reload()}>
          Reload the page
        </Button>
      </div>
    </div>
  );
}

/** Catches render errors below it so one broken panel never blanks the whole app. */
export class ErrorBoundary extends Component<
  { children: ReactNode; onError?: (e: Error, info: ErrorInfo) => void },
  State
> {
  override state: State = { error: null };
  static getDerivedStateFromError(error: Error): State {
    return { error };
  }
  override componentDidCatch(error: Error, info: ErrorInfo) {
    this.props.onError?.(error, info);
  }
  override render() {
    if (this.state.error) {
      return <ErrorPanel error={this.state.error} reset={() => this.setState({ error: null })} />;
    }
    return this.props.children;
  }
}
