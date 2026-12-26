import path from "node:path";
import type { NextConfig } from "next";

const config: NextConfig = {
  reactStrictMode: true,
  // Pin the root so lockfiles in parent folders are never picked up.
  turbopack: { root: path.resolve(__dirname) },
  devIndicators: false,
  agentRules: false,
};

export default config;
