import { Component, type ReactNode } from "react";
import { reportFault } from "./faults.ts";

// Without one of these, React takes the whole page down when a single part
// throws as it draws. Each tile has its own, and the page has one that
// loads it again, since nobody is at the wall to press reload.

type Props = {
  children: ReactNode;
  // What stands in for the part that failed.
  fallback: ReactNode;
  // What the part draws. Once it changes, the part gets another try.
  of?: unknown;
  onError?: (error: unknown) => void;
};
type State = { failed: boolean; of: unknown };

export class Boundary extends Component<Props, State> {
  override state: State = { failed: false, of: this.props.of };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  static getDerivedStateFromProps({ of }: Props, state: State): State | null {
    return Object.is(of, state.of) ? null : { failed: false, of };
  }

  override componentDidCatch(error: unknown): void {
    this.props.onError?.(error);
  }

  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

const RELOAD_MS = 15_000;

export function PageBoundary({ children }: { children: ReactNode }) {
  return (
    <Boundary
      onError={(error) => {
        reportFault("page", "wall", error);
        setTimeout(() => window.location.reload(), RELOAD_MS);
      }}
      fallback={
        <p className="notice notice-error" role="alert">
          Marquee hit a problem drawing this page. It loads again in a few seconds.
        </p>
      }
    >
      {children}
    </Boundary>
  );
}
