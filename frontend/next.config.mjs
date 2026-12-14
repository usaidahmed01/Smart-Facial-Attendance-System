// The browser normally calls the backend directly (NEXT_PUBLIC_API_URL).
// For a single public link (e.g. Hugging Face Spaces) the app is built with
// NEXT_PUBLIC_API_URL="" so requests go to /api on this same address, and
// the rewrite below forwards them to the backend running next to it.
const BACKEND_URL = process.env.SMARTFACE_BACKEND_URL || "http://127.0.0.1:8000";

/** @type {import('next').NextConfig} */
const nextConfig = {
  devIndicators: false,
  output: "standalone",
  experimental: {
    // Face models can take a while to load on the first request.
    proxyTimeout: 120_000,
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${BACKEND_URL}/api/:path*` }];
  },
};

export default nextConfig;
