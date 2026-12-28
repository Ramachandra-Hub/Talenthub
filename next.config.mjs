import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

// Next dev blocks its own scripts for any host other than localhost, so pages opened by
// LAN / Tailscale IP never hydrate (dropdowns and sign-in do nothing).
const allowedDevOrigins = [
  '10.*.*.*',
  '172.*.*.*',
  '192.168.*.*',
  '100.*.*.*',
  '59.145.172.213',
  '*.local',
  ...(process.env.DEV_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((h) => h.trim())
    .filter(Boolean),
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  allowedDevOrigins,
  turbopack: {
    root: projectRoot,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  webpack: (config, { nextRuntime, isServer }) => {
    // Edge and browser bundles cannot load Node built-ins used by Prisma schema sync.
    if (nextRuntime === 'edge' || !isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        child_process: false,
        fs: false,
        net: false,
        tls: false,
        dns: false,
      };
    }
    return config;
  },
  async redirects() {
    return [
      { source: '/student', destination: '/auth/login/student', permanent: false },
      { source: '/student/:path*', destination: '/auth/login/student', permanent: false },
    ];
  },
}

export default nextConfig
