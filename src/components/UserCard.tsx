"use client";

import { User } from "@/types";
import Image from "@/components/AppImage";

interface UserCardProps {
  user: User;
  badge?: "following" | "pending" | "friend";
  onAction?: () => void;
  actionLabel?: string;
  showSubtitle?: boolean;
}

export default function UserCard({
  user,
  badge,
  onAction,
  actionLabel = "Follow",
  showSubtitle = false,
}: UserCardProps) {
  const badges = {
    following: { bg: "bg-white/[0.06]", text: "text-[#f5f0de]/65", label: "Following" },
    pending: { bg: "bg-[#ff7a1a]/10", text: "text-[#ffb36b]", label: "Pending" },
    friend: { bg: "bg-white/[0.06]", text: "text-[#f5f0de]/65", label: "Follower" },
  };

  const badgeStyle = badge ? badges[badge] : null;

  return (
    <div className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.025] p-3 transition-colors hover:bg-white/[0.05] sm:p-4">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {user.avatar_url ? (
          <Image
            src={user.avatar_url}
            alt={user.username}
            width={40}
            height={40}
            className="h-11 w-11 shrink-0 rounded-full object-cover ring-1 ring-white/10"
          />
        ) : (
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#ff7a1a]/25 bg-[#ff7a1a]/10 text-sm font-bold text-[#ff9b52]">
            {user.username[0].toUpperCase()}
          </div>
        )}

        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-[#f5f0de]">{user.name}</p>
          <p className="truncate text-xs text-[#f5f0de]/45">@{user.username}</p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {badgeStyle && (
          <span
            className={`rounded-full px-3 py-1.5 text-[11px] font-semibold ${badgeStyle.bg} ${badgeStyle.text}`}
          >
            {badgeStyle.label}
          </span>
        )}

        {onAction && !badge && (
          <button
            onClick={(event) => { event.stopPropagation(); onAction(); }}
            className="rounded-full border border-white/15 px-3 py-1.5 text-xs font-semibold text-[#f5f0de]/75 transition hover:bg-white/[0.06] hover:text-[#f5f0de]"
          >
            {actionLabel}
          </button>
        )}

        {onAction && badge === "pending" && (
          <button
            onClick={(event) => { event.stopPropagation(); onAction(); }}
            className="rounded-full bg-[#ff7a1a] px-3 py-1.5 text-xs font-bold text-black transition hover:bg-[#ff8d3b]"
          >
            Accept
          </button>
        )}
      </div>
    </div>
  );
}
