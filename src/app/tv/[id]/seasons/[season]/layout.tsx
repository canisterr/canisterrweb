import { Suspense } from "react";
import type { ReactNode } from "react";

export const revalidate = 21600;
export function generateStaticParams() { return []; }

export default function SeasonLayout({ children }: { children: ReactNode }) {
  return children;
}
