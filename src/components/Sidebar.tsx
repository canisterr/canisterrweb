"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "@/components/AppImage";
import { usePathname } from "next/navigation";
import type { User } from "@/types";
import { ArrowDownToLine, ChevronRight, Clapperboard, Gamepad2, House, LibraryBig, Monitor, Send, Share, ShieldCheck, Smartphone, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

interface SidebarProps {
  user: User | null;
  onSignOut?: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  sidebarStartsAtXl?: boolean;
  theme?: "default" | "brutalist";
}

type InstallPlatform = "android" | "ios" | "desktop";

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

function preferredInstallPlatform(): InstallPlatform {
  if (typeof navigator === "undefined") return "android";
  const agent = navigator.userAgent;
  if (/iPad|iPhone|iPod/i.test(agent)) return "ios";
  if (/Android/i.test(agent)) return "android";
  return "desktop";
}

export default function Sidebar({
  user,
  onSignOut,
  mobileOpen = false,
  onCloseMobile,
  sidebarStartsAtXl = false,
  theme = "default",
}: SidebarProps) {
  const pathname = usePathname();
  const isBrutalist = theme === "brutalist";
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const [installPlatform, setInstallPlatform] = useState<InstallPlatform>("android");
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installMessage, setInstallMessage] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const userId = user?.id;

  useEffect(() => {
    const handleInstallAvailable = (event: Event) => {
      setInstallPrompt((event as CustomEvent<InstallPromptEvent>).detail);
    };
    const handleInstalled = () => {
      setInstallPrompt(null);
      setInstallMessage("Canisterr is installed. Open it from your home screen or apps.");
    };
    window.addEventListener("canisterr:install-available", handleInstallAvailable);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      window.removeEventListener("canisterr:install-available", handleInstallAvailable);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setIsAdmin(false);
    if (!userId) return;
    void createClient().auth.getSession().then(({ data: { session } }) => {
      if (!session || session.user.id !== userId) return null;
      return fetch("/api/admin/access", {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: "no-store",
    });
    }).then((response) => response?.ok ? response.json() as Promise<{ isAdmin?: boolean }> : { isAdmin: false })
      .then((result) => { if (!cancelled) setIsAdmin(result.isAdmin === true); })
      .catch(() => { if (!cancelled) setIsAdmin(false); });

    return () => { cancelled = true; };
  }, [userId]);

  const isActive = (path: string) => pathname.startsWith(path);

  const handleInstallClick = () => {
    setInstallPlatform(preferredInstallPlatform());
    setInstallMessage("");
    setShowInstallHelp(true);
  };

  const startInstall = async () => {
    if (!installPrompt) return;
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      setInstallMessage(choice.outcome === "accepted" ? "Installing Canisterr…" : "Install was dismissed. You can try again from this screen.");
      setInstallPrompt(null);
    } catch {
      setInstallMessage("Use your browser menu to install Canisterr.");
      setInstallPrompt(null);
    }
  };

  const handleSignOutClick = () => {
    void onSignOut?.();
    if (typeof window !== "undefined") {
      window.location.assign("/auth/login");
    }
  };

  const navItems = [
    { href: "/dashboard", label: "Home", icon: House },
    { href: "/games", label: "Games", icon: Gamepad2 },
    { href: "/lists", label: "Lists", icon: LibraryBig },
    { href: "/share?panel=share", label: "Recommend", icon: Send },
    { href: "/logs", label: "Log", icon: Clapperboard },
  ];
  if (isAdmin) navItems.push({ href: "/admin", label: "Studio", icon: ShieldCheck });

  // Sidebar classes for mobile/desktop
  const sidebarBase = isBrutalist
    ? `flex h-dvh w-[min(18rem,85vw)] flex-col border-r border-white/10 bg-[#0a0a0a]/95 text-[#f5f0de] backdrop-blur z-50 transition-transform duration-300 ${sidebarStartsAtXl ? "xl:fixed xl:left-0 xl:top-0 xl:h-dvh xl:w-72" : "lg:fixed lg:left-0 lg:top-0 lg:h-dvh lg:w-72"}`
    : `flex h-dvh w-[min(18rem,85vw)] flex-col border-r border-slate-200/80 bg-white/95 backdrop-blur z-50 transition-transform duration-300 ${sidebarStartsAtXl ? "xl:fixed xl:left-0 xl:top-0 xl:h-dvh xl:w-72" : "lg:fixed lg:left-0 lg:top-0 lg:h-dvh lg:w-72"}`;
  const sidebarMobile = mobileOpen
    ? `fixed left-0 top-0 translate-x-0 ${sidebarStartsAtXl ? "xl:translate-x-0 xl:pointer-events-auto" : "lg:translate-x-0 lg:pointer-events-auto"}`
    : `fixed left-0 top-0 -translate-x-full pointer-events-none ${sidebarStartsAtXl ? "xl:translate-x-0 xl:pointer-events-auto" : "lg:translate-x-0 lg:pointer-events-auto"}`;

  return (
    <div className={`${sidebarBase} ${sidebarMobile} min-w-0`}>
      <div className="flex min-h-20 items-center gap-2 px-4 py-3">
        {user ? (
          <Link
            href={user.username ? `/profile/${encodeURIComponent(user.username)}` : "/profile"}
            onClick={onCloseMobile}
            className="group flex min-w-0 flex-1 items-center gap-3"
            aria-label={`Open ${user.name}'s profile`}
          >
            <span className={`relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border text-sm font-bold ${isBrutalist ? "border-white/15 bg-[#1a1a1a] text-[#f5f0de]" : "border-slate-200 bg-slate-100 text-slate-900"}`}>
              {user.avatar_url ? <Image src={user.avatar_url} alt="" fill sizes="44px" className="object-cover" unoptimized /> : user.name?.charAt(0)?.toUpperCase() || "U"}
            </span>
            <span className="min-w-0 flex-1">
              <span className={`block truncate text-base font-semibold leading-tight ${isBrutalist ? "text-[#f5f0de]" : "text-slate-900"}`}>{user.name}</span>
              <span className={`mt-0.5 block truncate text-xs ${isBrutalist ? "text-white/45" : "text-slate-500"}`}><span className="lg:hidden">@{user.username}</span><span className="hidden lg:inline">View profile</span></span>
            </span>
            <ChevronRight className={`h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5 ${isBrutalist ? "text-white/35" : "text-slate-400"}`} />
          </Link>
        ) : <span className={`flex-1 text-sm font-semibold ${isBrutalist ? "text-[#f5f0de]" : "text-slate-900"}`}>Menu</span>}
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-2 p-5 lg:pt-5">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onCloseMobile}
              className={`flex items-center gap-3 rounded-full px-4 py-2.5 text-sm font-medium transition-colors ${
                isActive(item.href)
                  ? isBrutalist
                    ? "bg-[#f5f0de] text-[#0a0a0a] shadow-sm"
                    : "bg-slate-900 text-white shadow-sm"
                  : isBrutalist
                    ? "text-[#f5f0de] hover:bg-white/5"
                    : "text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Icon className="h-4 w-4 flex-shrink-0" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {user && (
        <div className="border-t border-slate-200/80 p-5">
          <button
            type="button"
            onClick={handleInstallClick}
            className={`mb-3 w-full rounded-full border px-4 py-2.5 text-sm font-medium shadow-sm transition ${
              isBrutalist
                ? "border-[#ff7a1a]/30 bg-[#ff7a1a] text-[#0a0a0a] hover:bg-[#ff8d3b]"
                : "border-[#ff7a1a]/30 bg-[#ff7a1a] text-black hover:bg-[#ff8d3b]"
            }`}
          >
            Download app
          </button>
          <button
            onClick={handleSignOutClick}
            className={`w-full rounded-full border px-4 py-2.5 text-sm font-medium shadow-sm transition ${
              isBrutalist
                ? "border-white/10 bg-[#161616] text-[#f5f0de] hover:bg-white/5"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            Sign Out
          </button>
        </div>
      )}

      {showInstallHelp && (
        <div className="fixed inset-0 z-[100] flex min-h-dvh flex-col overflow-y-auto bg-black text-[#f5f0de]" role="dialog" aria-modal="true" aria-labelledby="install-title">
          <header className="flex min-h-16 items-center justify-between border-b border-white/10 px-4 pt-[env(safe-area-inset-top)] sm:px-8">
            <div className="flex items-center gap-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-full border border-[#ff7a1a]/40 text-[#ff7a1a]"><ArrowDownToLine className="h-4 w-4" /></span>
              <span className="text-sm font-bold">Canisterr app</span>
            </div>
            <button type="button" onClick={() => setShowInstallHelp(false)} aria-label="Close install guide" className="grid h-10 w-10 place-items-center rounded-full border border-white/10 text-white/65 transition hover:bg-white/5 hover:text-white"><X className="h-5 w-5" /></button>
          </header>

          <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-8 sm:px-8 sm:pt-12">
            <div className="mx-auto w-full max-w-xl text-center">
              <p className="text-[10px] font-black uppercase tracking-[.24em] text-[#ff9b52]">Install Canisterr</p>
              <h2 id="install-title" className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">Take your film diary with you.</h2>
              <p className="mt-3 text-sm leading-6 text-white/55">Choose your device for quick setup steps.</p>
            </div>

            <nav className="mx-auto mt-8 grid w-full max-w-xl grid-cols-3 border-b border-white/10" aria-label="Choose your device">
              {([
                ["android", "Android", Smartphone],
                ["ios", "iPhone / iPad", Share],
                ["desktop", "Desktop", Monitor],
              ] as const).map(([platform, label, Icon]) => (
                <button key={platform} type="button" onClick={() => { setInstallPlatform(platform); setInstallMessage(""); }} aria-current={installPlatform === platform ? "page" : undefined} className={`flex min-h-14 flex-col items-center justify-center gap-1 border-b-2 px-1 text-[11px] font-semibold transition sm:flex-row sm:gap-2 sm:text-sm ${installPlatform === platform ? "border-[#ff7a1a] text-[#ff9b52]" : "border-transparent text-white/45 hover:text-white/75"}`}>
                  <Icon className="h-4 w-4" />{label}
                </button>
              ))}
            </nav>

            <section className="mx-auto mt-6 w-full max-w-xl" aria-live="polite">
              <h3 className="text-lg font-bold">{installPlatform === "android" ? "Install on Android" : installPlatform === "ios" ? "Add to your iPhone or iPad" : "Install on desktop"}</h3>
              {installPlatform === "android" ? (
                <ol className="mt-4 space-y-3 text-sm leading-6 text-white/70">
                  <li className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/10 text-xs font-bold text-[#ff9b52]">1</span><span>Open this page in Chrome.</span></li>
                  <li className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/10 text-xs font-bold text-[#ff9b52]">2</span><span>Tap the browser menu <strong className="text-[#f5f0de]">⋮</strong>, then choose <strong className="text-[#f5f0de]">Install app</strong> or <strong className="text-[#f5f0de]">Add to Home screen</strong>.</span></li>
                  <li className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/10 text-xs font-bold text-[#ff9b52]">3</span><span>Confirm. Canisterr will appear with your apps.</span></li>
                </ol>
              ) : installPlatform === "ios" ? (
                <ol className="mt-4 space-y-3 text-sm leading-6 text-white/70">
                  <li className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/10 text-xs font-bold text-[#ff9b52]">1</span><span>Open this page in Safari.</span></li>
                  <li className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/10 text-xs font-bold text-[#ff9b52]">2</span><span>Tap <strong className="text-[#f5f0de]">Share</strong> <Share className="inline h-4 w-4 align-[-2px] text-[#ff9b52]" /> and choose <strong className="text-[#f5f0de]">Add to Home Screen</strong>.</span></li>
                  <li className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/10 text-xs font-bold text-[#ff9b52]">3</span><span>Tap <strong className="text-[#f5f0de]">Add</strong> to finish.</span></li>
                </ol>
              ) : (
                <ol className="mt-4 space-y-3 text-sm leading-6 text-white/70">
                  <li className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/10 text-xs font-bold text-[#ff9b52]">1</span><span>Open Canisterr in Chrome or Edge.</span></li>
                  <li className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/10 text-xs font-bold text-[#ff9b52]">2</span><span>Use the install icon in the address bar, or open the browser menu and choose <strong className="text-[#f5f0de]">Install Canisterr</strong>.</span></li>
                  <li className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/10 text-xs font-bold text-[#ff9b52]">3</span><span>Confirm to open Canisterr in its own window.</span></li>
                </ol>
              )}
              {installMessage ? <p className="mt-4 text-sm text-[#ffb36b]">{installMessage}</p> : null}
              {installPrompt && installPlatform !== "ios" ? <button type="button" onClick={() => void startInstall()} className="mt-6 inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#ff7a1a] px-5 text-sm font-bold text-black transition hover:bg-[#ff9b52]"><ArrowDownToLine className="h-4 w-4" />Install Canisterr</button> : null}
            </section>
          </main>
        </div>
      )}
    </div>
  );
}
