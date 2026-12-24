"use client";

import { Component, PropsWithChildren } from "react";

/**
 * React error boundary that wraps a single block so one malformed block can never
 * break the whole page. A plain try/catch around JSX does NOT catch errors thrown
 * during React's render phase of child components — only an error boundary (static
 * getDerivedStateFromError / componentDidCatch) can.
 */
export class BlockErrorBoundary extends Component<PropsWithChildren, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError(_error: Error): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-center text-xs text-zinc-500">
          [Block could not be rendered]
        </div>
      );
    }
    return this.props.children;
  }
}
