import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Vercel has no Cloudflare bindings. Server bundles use a small D1 client
  // that calls the authenticated endpoint in worker/index.ts instead.
  webpack(config, { isServer }) {
    if (isServer) {
      config.resolve.alias = {
        ...config.resolve.alias,
        "./cloudflare-env$": `${process.cwd()}/db/vercel-cloudflare.ts`,
      };
    }
    return config;
  },
};

export default nextConfig;
