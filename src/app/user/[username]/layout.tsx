import { Suspense } from "react";
import type { ReactNode } from "react";

// Authenticated diary data stays in the browser's RLS-protected queries.
export const revalidate = 3600;
export function generateStaticParams() { return []; }

export default function UserLayout({ children }: { children: ReactNode }) {
  return children;
}
