"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { apiFetch } from "../lib/api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(pathname !== "/login");

  const refreshUser = useCallback(async () => {
    if (pathname === "/login") {
      setLoading(false);
      return null;
    }

    try {
      setLoading(true);

      const response = await apiFetch("/api/auth/me", {
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        if (response.status === 401) {
          window.location.replace("/login");
          return null;
        }

        throw new Error(
          payload?.detail || "Your account could not be loaded.",
        );
      }

      setUser(payload.user);
      return payload.user;
    } finally {
      setLoading(false);
    }
  }, [pathname]);

  useEffect(() => {
    refreshUser().catch(() => {
      setUser(null);
    });
  }, [refreshUser]);

  const logout = useCallback(async () => {
    try {
      await apiFetch("/api/auth/logout", {
        method: "POST",
      });
    } finally {
      setUser(null);
      router.replace("/login");
      router.refresh();
    }
  }, [router]);

  const value = useMemo(
    () => ({
      user,
      loading,
      isTeacher: user?.role === "teacher",
      isViewer: user?.role === "viewer",
      refreshUser,
      logout,
    }),
    [user, loading, refreshUser, logout],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error(
      "useAuth must be used inside the SmartFace AuthProvider.",
    );
  }

  return context;
}
