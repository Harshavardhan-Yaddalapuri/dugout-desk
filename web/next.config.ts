import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@dugout-desk/api"],
  serverExternalPackages: ["pg", "pg-connection-string", "pgpass"],
  webpack: (config, { nextRuntime }) => {
    config.module.rules.unshift({
      resourceQuery: /raw/,
      type: "asset/source",
    });
    config.resolve.extensionAlias = {
      ...config.resolve.extensionAlias,
      ".js": [".ts", ".tsx", ".js"],
    };
    if (nextRuntime === "edge") {
      config.resolve.alias["./ops-boot"] = path.join(__dirname, "ops-boot-stub.ts");
    }
    return config;
  },
};

if (process.env.DUGOUT_STANDALONE === "1") {
  nextConfig.output = "standalone";
  nextConfig.distDir = ".next-standalone";
}

export default nextConfig;
