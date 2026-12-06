import type { NextConfig } from "next";

const config: NextConfig = {
  // The project lives inside a scratch folder; pin the root so Next does not
  // pick up an unrelated lockfile higher in the tree.
  turbopack: { root: process.cwd() },
};

export default config;
