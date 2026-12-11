import type { NextConfig } from "next";

// The browser only ever talks to this origin. /api/* is proxied to the Express API, so the
// session cookie is first-party and no CORS is needed. API_URL is read at build time.
const apiUrl = process.env.API_URL ?? "http://localhost:4000";

const nextConfig: NextConfig = {
  transpilePackages: ["@app/shared"],
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${apiUrl}/api/:path*` }];
  },
};

export default nextConfig;
