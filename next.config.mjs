/** @type {import('next').NextConfig} */
const nextConfig = {
  async headers() {
    // Les liens famille donnent accès au dossier et ne doivent pas être transmis aux scripts tiers.
    const scripts = process.env.NODE_ENV === 'development'
      ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
      : "script-src 'self' 'unsafe-inline'";
    return [{
      source: "/reservation/:token([A-Za-z0-9_-]{20,128})",
      headers: [
        { key: "Cache-Control", value: "private, no-store" },
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
        { key: "Content-Security-Policy", value: scripts + "; frame-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'" },
      ],
    }];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "firebasestorage.googleapis.com",
      },
    ],
    // Tailles générées par le serveur Next.js pour les thumbnails de la médiathèque
    deviceSizes: [640, 828, 1080, 1200, 1920],
    imageSizes: [128, 256, 400],
    minimumCacheTTL: 60 * 60 * 24 * 30, // 30 jours
  },
};

export default nextConfig;
  
