import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page in this app is per-tenant and per-user, so we use plain dynamic
  // rendering instead of Cache Components' static-shell prerendering.
  cacheComponents: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
