import { ViewTransition, type ReactNode } from "react";

export function Page({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter="page-in" exit="page-out" default="none">
      <main id="main">{children}</main>
    </ViewTransition>
  );
}
