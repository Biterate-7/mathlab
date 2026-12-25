"use client";

import { Component, type ReactNode } from "react";

/** Contains a failure to one part of the page. `children` render again on retry. */
export class ErrorBoundary extends Component<
  { children: ReactNode; fallback(retry: () => void): ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("Part of the page failed", error);
  }
  render() {
    if (this.state.failed) return this.props.fallback(() => this.setState({ failed: false }));
    return this.props.children;
  }
}
