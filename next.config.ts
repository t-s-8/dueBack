import type { NextConfig } from "next";

const rawAllowedOrigins = process.env.ALLOWED_ORIGINS ?? "http://localhost:3001";
const allowedOrigins = rawAllowedOrigins
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const frameAncestors = ["'self'", ...allowedOrigins].join(" ");
const corsOrigin = allowedOrigins[0] ?? "http://localhost:3001";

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
    const corsHeaders = [
      {
        key: "Access-Control-Allow-Origin",
        value: corsOrigin,
      },
      {
        key: "Access-Control-Allow-Methods",
        value: "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      },
      {
        key: "Access-Control-Allow-Headers",
        value: "Content-Type, Authorization, x-dueback-key, x-console-password",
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
      {
        source: "/api/v1/:path*",
        headers: corsHeaders,
      },
    ];
  },
};

export default nextConfig;
