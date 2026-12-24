"use client";

import { Component, Suspense, type ReactNode } from "react";

interface Props {
  /** What the page is drawn from: once one of these is another, a page that failed is tried again. */
  from: readonly unknown[];
  /** What stands in the phone instead of a page that failed. */
  unloaded: ReactNode;
  children: ReactNode;
}

/**
 * Around the page in a phone (./preview-renderer.tsx, ./media-kit/kit-preview-renderer.tsx). A template may bring parts in
 * files of their own (Laufbahn's index, the players), and one that is refused fails the page while it is drawn: without
 * this the next boundary up is the whole view, and with it goes everything that is not saved yet. Here the phone alone
 * says it, and the template chosen next stands there again. The failure is handed to the layout's island
 * (features/errors/client-error), as the screens of a boundary do: it reaches no window event by itself.
 *
 * Part of the renderers' files, so nothing of it is in the first load.
 */
export class PreviewBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    dispatchEvent(new ErrorEvent("linkyo:crash", { error }));
  }

  override componentDidUpdate(before: Props) {
    if (this.state.failed && before.from.some((one, at) => one !== this.props.from[at])) this.setState({ failed: false });
  }

  override render() {
    // The parts that come later wait in here, too: up to the next `Suspense` that would be the whole dashboard.
    return this.state.failed ? this.props.unloaded : <Suspense fallback={null}>{this.props.children}</Suspense>;
  }
}
