import { Suspense } from "react";
import { notFound } from "next/navigation";
import GameRouteClient from "./GameRouteClient";

export function generateStaticParams() {
  return ["reveal", "connection", "grid"].map((kind) => ({ kind }));
}

export default async function GameRoute({ params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  if (kind !== "reveal" && kind !== "connection" && kind !== "grid") notFound();
  return <Suspense><GameRouteClient kind={kind} /></Suspense>;
}
