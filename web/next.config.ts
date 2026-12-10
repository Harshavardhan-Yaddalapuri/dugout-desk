import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@dugout-desk/api"],
  serverExternalPackages: ["pg", "pg-connection-string", "pgpass"],
  webpack: (config, { nextRuntime }) => {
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

export default nextConfig;
