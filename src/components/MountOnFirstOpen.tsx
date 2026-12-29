"use client";

import { useState, type ReactNode } from "react";

/** Defer an interaction-only module, but keep its existing state on subsequent closes. */
export default function MountOnFirstOpen({ open, children }: { open: boolean; children: ReactNode }) {
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  return open || opened ? children : null;
}
