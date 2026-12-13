import { notFound } from "next/navigation";
import { getDiscoveryCountry } from "@/lib/passport-discovery";
import CountryMovies from "./CountryMovies";

// Only public catalogue data / the client shell is prerendered.
// User activity is fetched separately after authentication.
export const revalidate = 86400;
export function generateStaticParams() { return []; }

export default async function PassportCountryPage({ params }: { params: Promise<{ country: string }> }) {
  const { country: code } = await params;
  const country = getDiscoveryCountry(code);
  if (!country) notFound();
  return <CountryMovies country={country} />;
}
