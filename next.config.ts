import path from "node:path";
import type { NextConfig } from "next";

const config: NextConfig = {
  reactStrictMode: true,
  // Pin the root so lockfiles in parent folders are never picked up.
  turbopack: { root: path.resolve(__dirname) },
  devIndicators: false,
  agentRules: false,
  // Graphs had addresses of their own before they were part of notebooks. The
  // browser carries over what follows the #, which holds a graph that was shared.
  redirects: async () => [
    { source: "/g/shared", destination: "/", permanent: false },
    { source: "/g/:graph", destination: "/?graph=:graph", permanent: false },
  ],
};

export default config;
