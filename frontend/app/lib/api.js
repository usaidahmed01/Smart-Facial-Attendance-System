const CONFIGURED_API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

function isLocalHostname(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1";
}

/**
 * During local development, force the API to use the same hostname as
 * the frontend page. Cookies are shared across ports, but not between
 * the separate hostnames `localhost` and `127.0.0.1`.
 */
export function getApiUrl() {
  try {
    const apiUrl = new URL(CONFIGURED_API_URL);

    if (
      typeof window !== "undefined" &&
      isLocalHostname(window.location.hostname) &&
      isLocalHostname(apiUrl.hostname)
    ) {
      apiUrl.hostname = window.location.hostname;
    }

    return apiUrl.origin;
  } catch {
    return CONFIGURED_API_URL.replace(/\/+$/, "");
  }
}

export async function apiFetch(path, options = {}) {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;

  return fetch(`${getApiUrl()}${normalizedPath}`, {
    ...options,
    credentials: "include",
  });
}
