"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";

export default function RouteQueryObserver({ onChange }: { onChange: (params: URLSearchParams) => void }) {
  const serialized = useSearchParams().toString();
  useEffect(() => { onChange(new URLSearchParams(serialized)); }, [serialized, onChange]);
  return null;
}
