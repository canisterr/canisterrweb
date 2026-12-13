import TVShowPageClient from "@/components/TVShowPageClient";
import { getResolvedTvPage } from "@/lib/tv-page-resolver";

export default async function TVShowPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TVShowPageClient initialResolved={await getResolvedTvPage(id)} />;
}
