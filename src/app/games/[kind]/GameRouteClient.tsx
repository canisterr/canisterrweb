"use client";

import { useSearchParams } from "next/navigation";
import { GAME_CATEGORIES, type GameCategoryId } from "@/lib/games/types";
import GamesPage from "../page";

export default function GameRouteClient({ kind }: { kind: "reveal" | "connection" | "grid" }) {
  const query = useSearchParams().get("category");
  const category = GAME_CATEGORIES.some((item) => item.id === query) ? query as GameCategoryId : "english";
  return <GamesPage routeKind={kind} initialCategory={category} />;
}
