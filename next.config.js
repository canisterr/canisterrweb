/** @type {import('next').NextConfig} */
const nextConfig = {
  async headers() {
    const stablePublicImages = ["cinema card.png", "review.png", "list.png", "STATS.png", "logo.png", "logo-ui.webp", "share.png", "log.png"];
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      ],
    }, ...stablePublicImages.map((asset) => ({
      source: `/${asset}`,
      headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
    }))];
  },
  images: {
    // Dev-only workaround for Turbopack image cache issues with user avatars/data URLs.
    unoptimized: process.env.NODE_ENV === "development" || process.env.CANISTERR_DIRECT_IMAGES === "true",
    formats: ["image/webp"],
    qualities: [75],
    minimumCacheTTL: 60 * 60 * 24,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'image.tmdb.org',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'upload.wikimedia.org',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'static.tvmaze.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'flagcdn.com',
        pathname: '/w160/**',
      },
    ],
  },
};

module.exports = nextConfig;
