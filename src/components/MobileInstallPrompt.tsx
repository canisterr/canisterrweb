"use client";

import { useEffect } from "react";

/** Keeps the browser's install event available for the user's explicit install action. */
export default function MobileInstallPrompt() {
  useEffect(() => {
    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      window.dispatchEvent(new CustomEvent("canisterr:install-available", { detail: event }));
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    return () => window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
  }, []);

  return null;
}
