"use client";

import Link from "next/link";
import { useState } from "react";
import { useAuth } from "./AuthProvider";

export default function UserMenu({ compact = false }) {
  const { user, isTeacher, logout } = useAuth();
  const [open, setOpen] = useState(false);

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

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left shadow-sm transition hover:border-cyan-200"
      >
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#173f5f] text-xs font-black text-white">
          {initials}
        </span>

        {!compact ? (
          <span className="hidden sm:block">
            <span className="block max-w-40 truncate text-sm font-bold text-slate-800">
              {user.full_name}
            </span>
            <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-[#168aad]">
              {user.role}
            </span>
          </span>
        ) : null}

        <span className="text-xs text-slate-400">⌄</span>
      </button>

      {open ? (
        <>
          <button
            type="button"
            aria-label="Close user menu"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-[80] cursor-default"
          />

          <div className="absolute right-0 z-[90] mt-2 w-64 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl shadow-slate-300/40">
            <div className="border-b border-slate-100 px-4 py-4">
              <p className="font-bold text-slate-900">{user.full_name}</p>
              <p className="mt-1 truncate text-xs text-slate-500">
                {user.email}
              </p>
              <span className="mt-3 inline-flex rounded-full bg-cyan-50 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-[#168aad]">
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
                <Link
                  href="/users"
                  onClick={() => setOpen(false)}
                  className="block rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Teacher & Viewer Accounts
                </Link>
              ) : null}

              <button
                type="button"
                onClick={logout}
                className="mt-1 block w-full rounded-xl px-3 py-2.5 text-left text-sm font-bold text-red-600 hover:bg-red-50"
              >
                Sign Out
              </button>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
