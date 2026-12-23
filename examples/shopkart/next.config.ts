import type { NextConfig } from 'next';

const duebackUrl = (
  process.env.DUEBACK_URL?.trim() ||
  process.env.NEXT_PUBLIC_DUEBACK_URL?.trim() ||
  (process.env.NODE_ENV === 'development' ? 'http://localhost:3000' : '')
).replace(/\/+$/, '');

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_DUEBACK_URL: duebackUrl,
  },
};

export default nextConfig;
