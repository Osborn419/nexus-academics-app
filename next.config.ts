import type { NextConfig } from "next";

const blobHost = process.env.BLOB_PUBLIC_HOST ?? "*.blob.vercel-storage.com";

/**
 * Baseline response headers. Deliberately conservative: these cannot break
 * Next.js's inline bootstrap scripts (which a strict CSP without nonces would),
 * so a full Content-Security-Policy remains a tracked follow-up rather than
 * something that could white-screen the site on deploy.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // Vercel and managed PostgreSQL providers supply their connection settings
  // at runtime; no provider-specific Next configuration is required here.
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [{ protocol: "https", hostname: blobHost }],
  },
};

export default nextConfig;
