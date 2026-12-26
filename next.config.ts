import path from "node:path";
import type { NextConfig } from "next";

const config: NextConfig = {
  reactStrictMode: true,
  // Pin the root so lockfiles in parent folders are never picked up.
  turbopack: { root: path.resolve(__dirname) },
  devIndicators: false,
  // Isolation lets the speech model use several threads. Everything the app loads is its own.
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
      ],
    },
  ],
  agentRules: false,
};

export default config;
