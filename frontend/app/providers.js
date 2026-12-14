"use client";

import AppShell from "./components/AppShell";
import { AuthProvider } from "./components/AuthProvider";
import { getApiUrl } from "./lib/api";

if (
  typeof window !== "undefined" &&
  !window.__smartFaceFetchPatched
) {
  const originalFetch = window.fetch.bind(window);

  window.fetch = (input, init = {}) => {
    let nextInput = input;
    const originalUrl =
      typeof input === "string"
        ? input
        : input instanceof Request
          ? input.url
          : String(input);

    const apiUrl = getApiUrl();
    let rewrittenUrl = originalUrl;

    if (
      originalUrl.startsWith("http://127.0.0.1:8000") ||
      originalUrl.startsWith("http://localhost:8000")
    ) {
      const parsedUrl = new URL(originalUrl);
      rewrittenUrl = `${apiUrl}${parsedUrl.pathname}${parsedUrl.search}`;

      nextInput =
        input instanceof Request
          ? new Request(rewrittenUrl, input)
          : rewrittenUrl;
    }

    const isBackendRequest = rewrittenUrl.startsWith(apiUrl);

    return originalFetch(nextInput, {
      ...init,
      credentials:
        init.credentials ||
        (isBackendRequest ? "include" : undefined),
    });
  };

  window.__smartFaceFetchPatched = true;
}

export default function Providers({ children }) {
  return (
    <AuthProvider>
      <AppShell>{children}</AppShell>
    </AuthProvider>
  );
}
