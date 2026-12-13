import { Suspense, type ReactNode } from "react";
export default function QueryShell({ children }: { children: ReactNode }) {
  return <Suspense>{children}</Suspense>;
}
