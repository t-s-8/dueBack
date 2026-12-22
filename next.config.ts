import type { NextConfig } from "next";

const rawAllowedOrigins = process.env.ALLOWED_ORIGINS ?? "http://localhost:3001";
const allowedOrigins = rawAllowedOrigins
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const frameAncestors = ["'self'", ...allowedOrigins].join(" ");

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    const embedHeaders = [
      {
        key: "Content-Security-Policy",
        value: `frame-ancestors ${frameAncestors}`,
      },
    ];
    return [
      {
        source: "/embed",
        headers: embedHeaders,
      },
      {
        source: "/embed/:path*",
        headers: embedHeaders,
      },
    ];
  },
};

export default nextConfig;
