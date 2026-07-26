"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useAuth } from "./AuthProvider";

const MENU_WIDTH = 256;
const ESTIMATED_MENU_HEIGHT = 310;
const SCREEN_GAP = 12;

export default function UserMenu({ compact = false }) {
  const { user, isTeacher, logout } = useAuth();
  const buttonRef = useRef(null);

  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [position, setPosition] = useState({
    left: SCREEN_GAP,
    top: SCREEN_GAP,
  });

  useEffect(() => {
    setMounted(true);
  }, []);

  const updatePosition = useCallback(() => {
    const button = buttonRef.current;

    if (!button) {
      return;
    }

    const rect = button.getBoundingClientRect();

    const left = Math.max(
      SCREEN_GAP,
      Math.min(
        rect.right - MENU_WIDTH,
        window.innerWidth - MENU_WIDTH - SCREEN_GAP,
      ),
    );

    let top = rect.bottom + 8;

    if (
      top + ESTIMATED_MENU_HEIGHT >
      window.innerHeight - SCREEN_GAP
    ) {
      top = Math.max(
        SCREEN_GAP,
        rect.top - ESTIMATED_MENU_HEIGHT - 8,
      );
    }

    setPosition({ left, top });
  }, []);

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    updatePosition();

    function handleViewportChange() {
      updatePosition();
    }

    window.addEventListener("resize", handleViewportChange);
    window.addEventListener(
      "scroll",
      handleViewportChange,
      true,
    );

    return () => {
      window.removeEventListener(
        "resize",
        handleViewportChange,
      );
      window.removeEventListener(
        "scroll",
        handleViewportChange,
        true,
      );
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener(
        "keydown",
        handleKeyDown,
      );
    };
  }, [open]);

  if (!user) {
    return (
      <div className="h-10 w-28 animate-pulse rounded-xl bg-slate-100" />
    );
  }

  const initials = user.full_name
    .split(" ")
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

  const menu =
    mounted && open
      ? createPortal(
          <>
            <button
              type="button"
              aria-label="Close user menu"
              onClick={() => setOpen(false)}
              className="fixed inset-0 z-[9998] cursor-default bg-transparent"
            />

            <div
              role="menu"
              className="fixed z-[9999] w-64 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-900/20"
              style={{
                left: `${position.left}px`,
                top: `${position.top}px`,
              }}
            >
              <div className="border-b border-slate-100 px-4 py-4">
                <p className="font-bold text-slate-900">
                  {user.full_name}
                </p>
                <p className="mt-1 truncate text-xs text-slate-500">
                  {user.email}
                </p>
                <span className="mt-3 inline-flex rounded-full bg-red-50 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-[#9B2C31]">
                  {user.role}
                </span>
              </div>

              <div className="p-2">
                <Link
                  href="/account"
                  onClick={() => setOpen(false)}
                  className="block rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  My Account
                </Link>

                {isTeacher ? (
                  <>
                    <Link
                      href="/users"
                      onClick={() => setOpen(false)}
                      className="block rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Teacher & Viewer Accounts
                    </Link>

                    <Link
                      href="/system"
                      onClick={() => setOpen(false)}
                      className="block rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      System Center
                    </Link>

                    <Link
                      href="/diagnostics"
                      onClick={() => setOpen(false)}
                      className="block rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      QA Diagnostics
                    </Link>
                  </>
                ) : null}

                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    logout();
                  }}
                  className="mt-1 block w-full rounded-xl px-3 py-2.5 text-left text-sm font-bold text-red-600 hover:bg-red-50"
                >
                  Sign Out
                </button>
              </div>
            </div>
          </>,
          document.body,
        )
      : null;

  return (
    <div>
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => {
          updatePosition();
          setOpen((current) => !current);
        }}
        className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left shadow-sm transition hover:border-red-200"
      >
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#80161B] text-xs font-black text-white">
          {initials}
        </span>

        {!compact ? (
          <span className="hidden sm:block">
            <span className="block max-w-40 truncate text-sm font-bold text-slate-800">
              {user.full_name}
            </span>
            <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-[#9B2C31]">
              {user.role}
            </span>
          </span>
        ) : null}

        <span className="text-xs text-slate-400">
          {open ? "⌃" : "⌄"}
        </span>
      </button>

      {menu}
    </div>
  );
}
